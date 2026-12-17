import React, { useState, useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import { NavigationContainer } from '@react-navigation/native';
import { navigationRef } from './src/navigation/navigationRef';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createStackNavigator } from '@react-navigation/stack';
import { View, Text, StyleSheet, ActivityIndicator, TouchableOpacity, Image } from 'react-native';

const COACH_IMAGE = require('./assets/coaches/Charlie.png');
import AsyncStorage, { activateAccount, pinLegacyOwner } from './src/data/accountStorage';
import { sealAccount, stopTracking, finishDeletion, DeleteContext } from './src/data/accountLifecycle';
import { reloadAppAsync } from 'expo';
import { AppState, Linking, Alert } from 'react-native';
import { supabase } from './src/data/supabase';
import { loadUnits } from './src/utils/units';
import * as files from 'expo-file-system/legacy';
import { initDatabase } from './src/data/database';
import useWorkoutStore from './src/store/useWorkoutStore';
import useSubscriptionStore from './src/store/useSubscriptionStore';
import CoachChat from './src/components/CoachChat';
import {coachFocus,coachThread} from './src/core/coachDay';
import {localDay} from './src/core/planDates';
import Auth from './src/screens/Auth';

// Import screens
import TodayWorkout from './src/screens/TodayWorkout';
import RunTracker from './src/screens/RunTracker';
import ActivityLogger from './src/screens/ActivityLogger';
import ProgressionPlan from './src/screens/ProgressionPlan';
import Settings from './src/screens/Settings';
import Onboarding from './src/screens/Onboarding';
import PerformanceTracker from './src/screens/PerformanceTracker';
import ExerciseDictionary from './src/screens/ExerciseDictionary';
import WodLibrary from './src/screens/WodLibrary';
import PaywallScreen from './src/screens/PaywallScreen';
import * as Sentry from '@sentry/react-native';

Sentry.init({
  dsn: 'https://0adfde01cd8185fc509f49102b61bf31@o4511344315465728.ingest.us.sentry.io/4511344316841984',
  sendDefaultPii: false,
  tracesSampleRate: 0,
  enableAutoSessionTracking: false,
  enableNativeCrashHandling: false,
  maxBreadcrumbs: 0,
  beforeSend(event) {
    // Allow only crash location and build identifiers. Never include inputs,
    // account identifiers, URLs, server responses or exception messages.
    if (!event.exception?.values?.length) return null;
    const {event_id,timestamp,platform,release,dist,environment,level}=event;
    return {event_id,timestamp,platform,release,dist,environment,level,
      exception:{values:event.exception.values.map(e=>({
        type:'Application error',value:'Redacted',stacktrace:{frames:e.stacktrace?.frames?.map(f=>({
          filename:f.filename?.endsWith('.jsbundle')?'main.jsbundle':undefined,
          lineno:f.lineno,colno:f.colno,in_app:f.in_app
        }))}
      }))}};
  },
});

const Tab = createBottomTabNavigator();
const Stack = createStackNavigator();

function CoachLauncher({children,routeName}) {
  const [coachVisible, setCoachVisible] = useState(false);
  const [focus,setFocus] = useState(null);
  const canUseCoach = useSubscriptionStore(s => s.canUse('aiCoach'));
  const presentPaywall = useSubscriptionStore(s => s.presentPaywall);

  const paid=useSubscriptionStore(s=>s.isPro);
  const currentPlanId=useWorkoutStore(s=>s.currentPlanId);
  useEffect(()=>{
    if (!paid || !currentPlanId) return;
    const store=useWorkoutStore.getState();
    // The initial auth check can finish after local storage has loaded.
    store.loadPlanMeta().then(()=>{
      if (useWorkoutStore.getState().currentPlanId===currentPlanId) {
        store.loadPlanOverview();
        if (!useWorkoutStore.getState().todayWorkout) store.loadTodayWorkout();
      }
    });
  },[paid,currentPlanId]);

  const pending=useWorkoutStore(s=>s.pendingCoachMessage);
  useEffect(()=>{
    if (pending?.kind!=='mobility') return;
    const day=coachFocus(useWorkoutStore.getState(),'Workout',pending);
    if (!day || !canUseCoach) {
      useWorkoutStore.getState().clearPendingCoachMessage();
      if (!canUseCoach) presentPaywall();
      return;
    }
    setFocus(day);
    setCoachVisible(true);
  },[pending,canUseCoach,presentPaywall]);

  const handleCoachPress = () => {
    setFocus(coachFocus(useWorkoutStore.getState(),routeName));
    setCoachVisible(true);
  };

  const changeCoachDay = (date,turn) => {
    setFocus({...focus,today:localDay(),date,turn:turn && {...turn,planId:currentPlanId}});
  };
  const openWorkout = async () => {
    const store=useWorkoutStore.getState();
    if (store.currentPlanId!==currentPlanId || store.isGenerating) return;
    await store.loadWorkoutForDate(focus.date);
    if (useWorkoutStore.getState().currentPlanId!==currentPlanId) return;
    setCoachVisible(false);
    navigationRef.current?.navigate('Main',{screen:'Workout'},{pop:true});
  };
  const thread=focus && coachThread(currentPlanId,focus.date);
  const enabled=['Workout','Track','Stats','Progress','Settings','ExerciseLibrary','WodLibrary','GpsRunTracker'].includes(routeName);
  return (
    <View style={{ flex: 1 }}>
      {children}
      {enabled && <TouchableOpacity
        style={styles.globalCoachFab}
        accessibilityRole="button"
        accessibilityLabel="Ask Coach Charlie"
        onPress={handleCoachPress}
        activeOpacity={0.8}
      >
        <Image source={COACH_IMAGE} style={styles.globalCoachFabImage} />
      </TouchableOpacity>}
      {focus && <CoachChat
        visible={enabled && coachVisible}
        onClose={() => setCoachVisible(false)}
        key={thread}
        sessionId={thread}
        planId={currentPlanId}
        focus={focus}
        onOpenWorkout={routeName==='GpsRunTracker' ? null : openWorkout}
        onChangeDay={changeCoachDay}
        onConsumeTurn={()=>setFocus(prev=>prev===focus ? {...prev,turn:null} : prev)}
      />}
    </View>
  );
}

function MainTabs() {
  return (
    <Tab.Navigator
      screenOptions={{
        tabBarStyle: {
          backgroundColor: '#1A1A1A',
          borderTopColor: '#333',
          borderTopWidth: 1,
          paddingBottom: 5,
          paddingTop: 5,
          height: 60,
        },
        tabBarActiveTintColor: '#FF4136',
        tabBarInactiveTintColor: '#666',
        headerStyle: {
          backgroundColor: '#0A0A0A',
          borderBottomWidth: 0,
          shadowOpacity: 0,
          elevation: 0,
        },
        headerTintColor: '#fff',
        headerTitleStyle: {
          fontWeight: '700',
          fontSize: 18,
        },
      }}
    >
      <Tab.Screen
        name="Workout"
        component={TodayWorkout}
        options={{
          title: "Today's Workout",
          tabBarLabel: 'Workout',
          tabBarIcon: ({ color }) => (
            <Text style={{ fontSize: 20, color }}>{'💪'}</Text>
          ),
        }}
      />
      <Tab.Screen
        name="Track"
        component={ActivityLogger}
        options={{
          title: 'Log Activity',
          tabBarLabel: 'Track',
          tabBarIcon: ({ color }) => (
            <Text style={{ fontSize: 14, color, fontWeight: '900', fontFamily: 'monospace' }}>LOG</Text>
          ),
        }}
      />
      <Tab.Screen
        name="Stats"
        component={PerformanceTracker}
        options={{
          title: 'Performance',
          tabBarLabel: 'Stats',
          tabBarIcon: ({ color }) => (
            <Text style={{ fontSize: 14, color, fontWeight: '900', fontFamily: 'monospace' }}>PR</Text>
          ),
        }}
      />
      <Tab.Screen
        name="Progress"
        component={ProgressionPlan}
        options={{
          title: 'My Plan',
          tabBarLabel: 'Plan',
          tabBarIcon: ({ color }) => (
            <Text style={{ fontSize: 14, color, fontWeight: '900', fontFamily: 'monospace' }}>WK</Text>
          ),
        }}
      />
      <Tab.Screen
        name="Settings"
        component={Settings}
        options={{
          title: "Settings",
          tabBarLabel: 'Settings',
          tabBarIcon: ({ color }) => (
            <Text style={{ fontSize: 20, color }}>{'⚙️'}</Text>
          ),
        }}
      />
    </Tab.Navigator>
  );
}

export default Sentry.wrap(function App() {
  const [isLoading, setIsLoading] = useState(true);
  const [session, setSession] = useState(null);
  const [hasOnboarded, setHasOnboarded] = useState(false);
  const [recovery,setRecovery]=useState(false);
  const [problem,setProblem]=useState('');
  const [routeName,setRouteName]=useState(null);
  const trackRoute=()=>setRouteName(navigationRef.current?.getCurrentRoute()?.name);
  const deleting=React.useRef(false);

  useEffect(()=>{
    let disposed=false, switching=false, subscription, currentId, revision=0;
    const fail=()=>{ if (!disposed) setProblem('Could not safely open your account. Close and reopen GritOS to retry.'); };
    async function transition(event,next) {
      if (switching || disposed || deleting.current) return;
      const id=next?.user?.id || null;
      if (currentId && currentId!==id) {
        switching=true;
        revision++;
        setSession(null);
        setIsLoading(true);
        await sealAccount();
        await reloadAppAsync('Account changed');
        return;
      }
      if (event==='PASSWORD_RECOVERY') {
        currentId=id;
        revision++;
        setRecovery(true);
        setIsLoading(false);
        return;
      }
      if (currentId===id) return;
      currentId=id;
      const rev=++revision;
      setIsLoading(true);
      if (id) {
        await activateAccount(id);
        if (rev!==revision || disposed) return;
        await loadUnits();
        await initDatabase();
        if (rev!==revision || disposed) return;
        useSubscriptionStore.getState().initialize(id).catch(()=>{});
        const onboarded=await AsyncStorage.getItem('onboardingComplete')==='true';
        if (onboarded) {
          await useWorkoutStore.getState().loadPlanMeta();
          await useWorkoutStore.getState().loadTodayWorkout();
        }
        if (rev!==revision || disposed) return;
        setHasOnboarded(onboarded);
      }
      setSession(next);
      setIsLoading(false);
    }

    const handleUrl=async url=>{
      if (disposed || switching || !url) return;
      const reset=url.startsWith('gritos://auth/reset?');
      if (!reset && !url.startsWith('gritos://auth/confirm?')) return;
      try {
        const code=new URL(url).searchParams.get('code');
        if (!code || currentId) throw Error();
        const {error,data}=await supabase.auth.exchangeCodeForSession(code);
        if (error || !data?.session || (reset && data.redirectType!=='recovery')) throw Error();
      } catch {
        if (reset) Alert.alert('Reset unavailable','Sign out and request a new link on this phone. Open the latest email on the same device.');
        else if (!currentId) Alert.alert('Email confirmation','Try signing in with your password. If needed, request a fresh confirmation email.');
      }
    };
    async function start() {
      if (await finishDeletion()) return reloadAppAsync('Completed account deletion');
      await stopTracking().catch(()=>{});
      for (const dir of [files.documentDirectory,files.cacheDirectory]) {
        await files.deleteAsync(dir+'workout-plan.txt',{idempotent:true});
      }
      const {data,error}=await supabase.auth.getSession();
      if (error) throw error;
      if (disposed) return;
      await pinLegacyOwner(data.session?.user?.id);
      if (disposed) return;
      subscription=supabase.auth.onAuthStateChange((event,next)=>{
        if (event!=='INITIAL_SESSION') transition(event,next).catch(fail);
      }).data.subscription;
      await transition('RESTORED',data.session);
      await handleUrl(await Linking.getInitialURL());
    }
    start().catch(fail);
    const links=Linking.addEventListener('url',({url})=>{if (subscription) handleUrl(url);});
    const foreground=AppState.addEventListener('change',state=>{
      if (currentId && !switching && state==='active') useSubscriptionStore.getState().refresh();
    });
    return ()=>{disposed=true;subscription?.unsubscribe();links.remove();foreground.remove();};
  },[]);

  if (problem) return <View style={styles.loadingContainer}>
    <Text style={{color:'#fff',margin:30}}>{problem}</Text>
    <TouchableOpacity onPress={()=>reloadAppAsync('Retry')}><Text style={{color:'#FF4136'}}>REOPEN</Text></TouchableOpacity>
  </View>;

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <Text style={styles.loadingTitle}>GRITOS</Text>
        <ActivityIndicator size="large" color="#FF4136" style={{ marginTop: 20 }} />
      </View>
    );
  }

  if (recovery) return <Auth recovery />;
  if (!session) {
    return (
      <>
        <StatusBar style="light" />
        <Auth />
      </>
    );
  }

  return (
    <DeleteContext.Provider value={()=>{deleting.current=true;setProblem('Finishing account deletion. If this screen remains open, reopen GritOS to complete cleanup.');}}>
    <NavigationContainer key={session.user.id} ref={navigationRef} onReady={trackRoute} onStateChange={trackRoute}>
      <StatusBar style="light" />
      <CoachLauncher routeName={routeName}>
      <Stack.Navigator
        screenOptions={{ headerShown: false }}
        initialRouteName={hasOnboarded ? 'Main' : 'Onboarding'}
      >
        <Stack.Screen name="Onboarding" component={Onboarding} />
        <Stack.Screen name="Main" component={MainTabs} />
        <Stack.Screen name="ExerciseLibrary" component={ExerciseDictionary} />
        <Stack.Screen name="WodLibrary" component={WodLibrary} />
        <Stack.Screen name="GpsRunTracker" component={RunTracker} options={{ headerShown: true, title: 'GPS Run', headerStyle: { backgroundColor: '#0A0A0A' }, headerTintColor: '#fff' }} />
        <Stack.Screen name="Paywall" component={PaywallScreen} options={{ presentation: 'modal', headerShown: false }} />
      </Stack.Navigator>
      </CoachLauncher>
    </NavigationContainer>
    </DeleteContext.Provider>
  );
});

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    backgroundColor: '#0A0A0A',
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingTitle: {
    color: '#fff',
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: 3,
  },
  syncText: {
    color: 'rgba(255,255,255,0.4)',
    fontSize: 12,
    fontFamily: 'monospace',
    marginTop: 12,
  },
  globalCoachFab: {
    position: 'absolute',
    bottom: 80,
    right: 16,
    width: 58,
    height: 58,
    borderRadius: 29,
    overflow: 'hidden',
    backgroundColor: '#FF4136',
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 8,
    shadowColor: '#FF4136',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
    zIndex: 1000,
  },
  globalCoachFabImage: {
    width: 58,
    height: 58,
  },
});
