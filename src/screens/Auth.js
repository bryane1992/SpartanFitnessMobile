import React, { useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  ActivityIndicator, KeyboardAvoidingView, Platform, Alert, Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '../data/supabase';

import { signOut } from '../data/accountLifecycle';

export default function Auth({ recovery=false }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSignUp, setIsSignUp] = useState(false);
  const [confirmation,setConfirmation]=useState(false);
  const [loading, setLoading] = useState(false);

  const resend=async()=>{
    setLoading(true);
    try {
      const {error}=await supabase.auth.resend({type:'signup',email:email.trim(),options:{emailRedirectTo:'gritos://auth/confirm'}});
      if (error) throw error;
      Alert.alert('Check your inbox','Open the latest link on this phone.');
    } catch {Alert.alert('Please try again later');}
    finally {setLoading(false);}
  };

  const requestReset=async()=>{
    if (!email.trim()) return Alert.alert('Enter your email first');
    setLoading(true);
    try {
      const {error}=await supabase.auth.resetPasswordForEmail(email.trim(),{redirectTo:'gritos://auth/reset'});
      if (error) throw error;
      Alert.alert('Check your inbox','If the address is registered, open the latest reset link on this phone.');
    } catch { Alert.alert('Could not request a reset','Check your connection and try again later.'); }
    finally {setLoading(false);}
  };

  const handleAuth = async () => {
    if ((!recovery && !email.trim()) || !password.trim()) {
      Alert.alert('Missing fields', 'Enter both email and password.');
      return;
    }
    if (password.length < 6) {
      Alert.alert('Weak password', 'Password must be at least 6 characters.');
      return;
    }

    setLoading(true);
    try {
      if (recovery) {
        const {error}=await supabase.auth.updateUser({password});
        if (error) throw error;
        await signOut();
      } else if (isSignUp) {
        const { data, error } = await supabase.auth.signUp({email:email.trim(),password,options:{emailRedirectTo:'gritos://auth/confirm'}});
        if (error) throw error;
        if (data.user && !data.session) {
          setConfirmation(true);
          setIsSignUp(false);
          Alert.alert('Check your email', 'Open the latest confirmation link on this phone, then sign in.');
        } else if (data.session) {
          if (!data?.session?.access_token) throw new Error("Sign-in service temporarily unavailable. Please try again.");
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
        if (!data?.session?.access_token) throw new Error("Sign-in service temporarily unavailable. Please try again.");
      }
    } catch (e) {
      if (e.code==='email_not_confirmed') setConfirmation(true);
      const offline = /json|network|unexpected|abort|fetch|timeout/i.test(e.message || '');
      Alert.alert('Authentication failed', offline
        ? 'Could not reach the sign-in service. Check your connection and try again.'
        : e.message || 'Please try again.');
    }
    setLoading(false);
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.inner}>
        <View style={styles.header}>
          <Text style={styles.logo}>GRITOS</Text>
          <Text style={styles.tagline}>Train smarter. Race harder.</Text>
        </View>

        <View style={styles.form}>
          {!recovery && <TextInput
            style={styles.input}
            placeholder="Email"
            placeholderTextColor="#666"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
          />}
          <TextInput
            style={styles.input}
            placeholder={recovery?'New password':'Password'}
            placeholderTextColor="#666"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
          />

          <TouchableOpacity style={styles.button} onPress={handleAuth} disabled={loading}>
            {loading ? (
              <ActivityIndicator color="#0A0A0A" />
            ) : (
              <Text style={styles.buttonText}>{recovery ? 'SAVE PASSWORD' : isSignUp ? 'CREATE ACCOUNT' : 'SIGN IN'}</Text>
            )}
          </TouchableOpacity>

          {confirmation && !recovery && <TouchableOpacity disabled={loading || !email.trim()} onPress={resend}>
            <Text style={[styles.toggleText,{color:'#ddd',textAlign:'center'}]}>Resend confirmation</Text>
          </TouchableOpacity>}
          {isSignUp && <TouchableOpacity onPress={()=>Linking.openURL('https://bryane1992.github.io/SpartanFitnessMobile/privacy.html')}>
            <Text style={[styles.toggleText,{color:'#ddd',textAlign:'center'}]}>Privacy policy</Text>
          </TouchableOpacity>}
          {!isSignUp && <TouchableOpacity disabled={loading} onPress={recovery?signOut:requestReset} style={styles.toggle}>
            <Text style={[styles.toggleText,{color:'#ddd'}]}>{recovery?'Cancel and sign out':'Forgot password?'}</Text>
          </TouchableOpacity>}
          {!recovery && <TouchableOpacity onPress={() => setIsSignUp(!isSignUp)} style={styles.toggle}>
            <Text style={styles.toggleText}>
              {isSignUp ? 'Already have an account? Sign in' : "Don't have an account? Sign up"}
            </Text>
          </TouchableOpacity>}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A0A0A' },
  inner: { flex: 1, justifyContent: 'center', paddingHorizontal: 30 },
  header: { alignItems: 'center', marginBottom: 50 },
  logo: { fontSize: 42, fontWeight: '900', color: '#FF4136', letterSpacing: 4 },
  tagline: { fontSize: 14, color: '#888', marginTop: 8, letterSpacing: 1 },
  form: { gap: 16 },
  input: {
    backgroundColor: '#1A1A1A', borderRadius: 12, padding: 16,
    fontSize: 16, color: '#FFF', borderWidth: 1, borderColor: '#333',
  },
  button: {
    backgroundColor: '#FF4136', borderRadius: 12, padding: 16,
    alignItems: 'center', marginTop: 8,
  },
  buttonText: { color: '#0A0A0A', fontSize: 16, fontWeight: '800', letterSpacing: 1 },
  toggle: { alignItems: 'center', marginTop: 16 },
  toggleText: { color: '#666', fontSize: 14 },
});
