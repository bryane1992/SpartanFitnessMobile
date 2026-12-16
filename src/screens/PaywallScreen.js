import React, { useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity,
  ScrollView, ActivityIndicator, Alert, Platform, Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Purchases from 'react-native-purchases';
import { activeAccount } from '../data/accountStorage';
import { billingPackages, billingUser, receiptStore, testStore } from '../data/billingStore';
import { membershipEvent } from '../data/membershipEvents';
import { planFor, offeredPlans, customerPlan, trialAvailable, yearlySavings } from '../core/subscriptions';
import useSubscriptionStore from '../store/useSubscriptionStore';

const PRIVACY_URL = 'https://bryane1992.github.io/SpartanFitnessMobile/privacy.html';
const TERMS_URL = 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';

const FEATURES = [
  { label: 'First 7 plan days and manual logs', free: true },
  { label: 'Exercise Library & GIF Demos', free: true },
  { label: 'GPS Run Tracker', free: true },
  { label: 'Full plan and adaptive progression', pro: true },
  { label: 'Coach Charlie and recovery sessions', pro: true },
  { label: 'WOD Library Score Logging', pro: true },
  { label: 'Full Performance Analytics', pro: true },
  { label: 'Higher weekly AI allowance', elite: true },
];

export default function PaywallScreen({ navigation, route }) {
  const { featureName } = route?.params || {};
  const [packages, setPackages] = useState([]);
  const [selectedPkg, setSelectedPkg] = useState(null);
  const [loading, setLoading] = useState(true);
  const [purchasing, setPurchasing] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const { isLoading,refresh,initialize,error,tier,customerInfo } = useSubscriptionStore();
  const [eligibility,setEligibility]=useState({});
  const current=customerPlan(customerInfo,receiptStore);
  const selected=planFor(selectedPkg);
  const currentProduct=selected && current?.product===selected.product;
  const eligibleCode=Purchases.INTRO_ELIGIBILITY_STATUS?.INTRO_ELIGIBILITY_STATUS_ELIGIBLE;
  const hasTrial=(pkg,status)=>Platform.OS==='ios' && tier==='free' && trialAvailable(pkg,status,eligibleCode);
  const trial=hasTrial(selectedPkg,eligibility);
  const billing=selectedPkg?selectedPkg.product.priceString+'/'+selected.term:'';
  const getEligibility=async pkgs=>{
    if (testStore || Platform.OS!=='ios' || tier!=='free' || !pkgs.some(pkg=>pkg.product.introPrice)) return {};
    try { return await Purchases.checkTrialOrIntroductoryPriceEligibility(pkgs.map(p=>p.product.identifier)) || {}; }
    catch { return {}; }
  };

  useEffect(()=>{membershipEvent('paywall');},[]);

  useEffect(() => {
    if (!isLoading) loadPackages();
    else {setPackages([]);setSelectedPkg(null);setLoading(true);}
  }, [isLoading]);

  const checkIdentity=async()=>{
    if (!await Purchases.isConfigured() || await Purchases.getAppUserID()!==billingUser(activeAccount().id)) throw Error('Sign in again to access subscriptions.');
  };

  const loadPackages = async () => {
    setLoading(true);
    setLoadError(null);
    setSelectedPkg(null);
    setEligibility({});
    try {
      await checkIdentity();
      const offerings = await Purchases.getOfferings();
      const store=await Purchases.getStorefront?.().catch(()=>null);
      const pkgs = offeredPlans(billingPackages(offerings),store?.countryCode);
      const status=await getEligibility(pkgs);
      setEligibility(status);
      setPackages(pkgs);
      // Default to first package
      if (pkgs.length > 0) setSelectedPkg(pkgs.find(p=>planFor(p).product===current?.product) || pkgs[0]);
    } catch (e) {
      setPackages([]);
      setLoadError('Check your connection and retry.');
    } finally {
      setLoading(false);
    }
  };

  const handlePurchase = async () => {
    if (!selectedPkg || purchasing || restoring) return;
    if (currentProduct) return testStore ? navigation?.goBack() : useSubscriptionStore.getState().presentCustomerCenter();
    setPurchasing(true);
    try {
      await checkIdentity();
      if (trial && !hasTrial(selectedPkg,await getEligibility([selectedPkg]))) {
        setEligibility({});
        Alert.alert('Trial could not be verified','No purchase was started. Review the regular price before continuing.');
        return;
      }
      await checkIdentity();
      membershipEvent('checkout',selected.product);
      const result=await Purchases.purchasePackage(selectedPkg);
      const confirmed=await refresh(result?.customerInfo);
      const active=customerPlan(result?.customerInfo || useSubscriptionStore.getState?.().customerInfo,receiptStore);
      if (confirmed===selected.tier && active?.product===selected.product) {
        Alert.alert('Welcome!', 'Your subscription is now active.');
        navigation?.goBack();
      } else if (testStore) {
        Alert.alert('Simulation incomplete','The Test Store did not confirm the selected plan. No real charge was made.');
      } else Alert.alert('Check your subscription','This change may be pending or scheduled for your next renewal. Check Apple Subscriptions before trying again.');
    } catch (e) {
      membershipEvent(e.userCancelled?'cancelled':'failed',selected.product);
      if (!e.userCancelled) {
        Alert.alert('Purchase Failed', e.message || 'Please try again.');
      }
    } finally {
      setPurchasing(false);
    }
  };

  const handleRestore = async () => {
    setRestoring(true);
    try {
      await checkIdentity();
      await Purchases.restorePurchases();
      if (await refresh()!=='free') {
        membershipEvent('restored');
        Alert.alert('Restored!', 'Your subscription has been restored.');
        navigation?.goBack();
      } else if (useSubscriptionStore.getState().error) {
        Alert.alert('Restore unconfirmed','Check your connection and try again.');
      } else {
        Alert.alert('No Subscription Found', testStore?'No active simulated subscription found.':'No active subscription found for this Apple ID.');
      }
    } catch (e) {
      Alert.alert('Restore Failed', e.message || 'Please try again.');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>

        {/* Close button */}
        {navigation && (
          <TouchableOpacity accessibilityLabel="Close membership options" style={styles.closeBtn} onPress={() => navigation.goBack()}>
            <Text style={styles.closeBtnText}>✕</Text>
          </TouchableOpacity>
        )}

        {/* Header */}
        <View style={styles.header}>
          <Text style={styles.badge}>{testStore?'TEST STORE · NO REAL CHARGES':'GRITOS MEMBERSHIP'}</Text>
          <Text style={styles.headline}>Keep your training moving</Text>
          {featureName ? (
            <Text style={styles.subheadline}>{featureName} is included with Pro and Elite.</Text>
          ) : (
            <Text style={styles.subheadline}>Keep your first week free or unlock your full schedule. No purchase is needed to log workouts.</Text>
          )}
        </View>

        {/* Feature list */}
        <View style={styles.featureList}>
          {FEATURES.map((f, i) => {
            const isPro = f.pro || f.elite;
            const tag = f.elite ? 'ELITE' : f.pro ? 'PRO' : 'FREE';
            const tagColor = f.elite ? '#FFD700' : f.pro ? '#FF4136' : '#aaa';
            const tagBg = f.elite ? 'rgba(255,215,0,0.1)' : f.pro ? 'rgba(255,65,54,0.12)' : 'transparent';
            return (
              <View key={i} style={styles.featureRow}>
                <View style={[styles.dot, { backgroundColor: isPro ? (f.elite ? '#FFD700' : '#FF4136') : '#333' }]} />
                <Text style={[styles.featureText, !isPro && styles.featureTextFree]}>{f.label}</Text>
                <Text style={[styles.featureTag, { color: tagColor, backgroundColor: tagBg }]}>{tag}</Text>
              </View>
            );
          })}
        </View>

        {/* Packages */}
        {loading ? (
          <ActivityIndicator color="#FF4136" style={{ marginVertical: 32 }} />
        ) : packages.length === 0 ? (
          <View style={styles.noPackages}>
            <Text style={styles.noPackagesText}>Subscriptions unavailable. Please try again later.</Text>
            <TouchableOpacity onPress={()=>error?initialize(activeAccount().id):loadPackages()}><Text style={styles.legalLink}>Retry</Text></TouchableOpacity>
            {loadError ? <Text style={[styles.noPackagesText, { fontSize: 10, marginTop: 8, color: '#FF4136' }]}>{loadError}</Text> : null}
          </View>
        ) : (
          <View style={styles.packages}>
            {packages.map((pkg, i) => {
              const plan=planFor(pkg);
              const isSelected=selected?.product===plan.product;
              const savings=yearlySavings(pkg,packages);
              const price=pkg.product.priceString;
              const period=plan.term;
              return (
                <TouchableOpacity
                  accessibilityRole="radio"
                  accessibilityState={{checked:isSelected,disabled:purchasing||restoring}}
                  disabled={purchasing||restoring}
                  key={pkg.product.identifier}
                  accessibilityLabel={[plan.label,price+' per '+period,plan.weekly+' AI requests per 7 days',hasTrial(pkg,eligibility)?'7 days free':''].filter(Boolean).join(', ')}
                  style={[styles.packageCard, isSelected && styles.packageCardSelected]}
                  onPress={() => setSelectedPkg(pkg)}
                  activeOpacity={0.8}
                >
                  <View style={styles.packageLeft}>
                    <View style={[styles.radio, isSelected && styles.radioSelected]} />
                    <View style={{flex:1}}>
                      <Text style={styles.packageLabel}>{plan.label} · {period==='year'?'Annual':'Monthly'}</Text>
                      <Text style={styles.packageDesc}>{plan.weekly} AI requests per 7 days</Text>
                      {savings>0 && <Text style={{color:'#59DBC0',fontSize:13}}>Save {savings}% vs monthly</Text>}
                      {hasTrial(pkg,eligibility) && <Text style={{color:'#59DBC0',fontSize:13}}>7 days free</Text>}
                      {current?.product===plan.product && <Text style={styles.packageDesc}>Current plan</Text>}
                    </View>
                  </View>
                  <Text style={styles.packagePrice}>
                    {price}<Text style={styles.packagePer}>/{period}</Text>
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        <Text style={styles.legal}>Cloud AI requires permission to share requests with Anthropic. Coach and activity requests share one rolling allowance. Local actions do not use it.</Text>
        {/* CTA */}
        <TouchableOpacity
          style={[styles.cta, (purchasing || restoring || !selectedPkg || packages.length === 0) && styles.ctaDisabled]}
          onPress={handlePurchase}
          disabled={purchasing || restoring || !selectedPkg || packages.length === 0}
          activeOpacity={0.85}
        >
          {purchasing ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.ctaText}>
              {currentProduct?(testStore?'Done':'Manage current subscription'):testStore?'Simulate purchase':trial?'Start 7-day free trial':selectedPkg
                ? 'Subscribe · '+billing
                : 'Subscribe'}
            </Text>
          )}
        </TouchableOpacity>

        {testStore ? <Text style={styles.legal}>Simulated purchases unlock local features only. Apple billing and cloud AI require a separate sandbox test.</Text> : <Text style={styles.legal}>
          {trial?'Free for 7 days, then '+billing+'. Cancel at least 24 hours before the trial ends to avoid being charged. ':
           selectedPkg && !currentProduct?'Regular price '+billing+'. Check billing terms at confirmation. ':''}
          Subscriptions renew automatically until cancelled. Manage or cancel in {Platform.OS==='ios'?'Apple Subscriptions':'Google Play'}.
        </Text>}

        {tier==='free' && <TouchableOpacity style={{padding:14,alignItems:'center'}} onPress={()=>navigation.goBack()} disabled={purchasing||restoring}>
          <Text style={{color:'#fff',fontSize:16,fontWeight:'600'}}>Continue with Free</Text>
        </TouchableOpacity>}
        {/* Restore */}
        <TouchableOpacity style={styles.restoreBtn} onPress={handleRestore} disabled={restoring || purchasing || isLoading}>
          {restoring
            ? <ActivityIndicator color="#555" size="small" />
            : <Text style={styles.restoreText}>Restore Purchases</Text>}
        </TouchableOpacity>

        {/* Required legal links */}
        <View style={styles.legalLinks}>
          <TouchableOpacity onPress={() => Linking.openURL(PRIVACY_URL)}>
            <Text style={styles.legalLink}>Privacy Policy</Text>
          </TouchableOpacity>
          <Text style={styles.legalLinkSep}>·</Text>
          <TouchableOpacity onPress={() => Linking.openURL(TERMS_URL)}>
            <Text style={styles.legalLink}>Terms of Use</Text>
          </TouchableOpacity>
        </View>

      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A0A0A' },
  scroll: { padding: 24, paddingBottom: 48 },
  closeBtn: { alignSelf: 'flex-end', padding: 8, marginBottom: 8 },
  closeBtnText: { color: '#aaa', fontSize: 18, fontWeight: '700' },
  header: { alignItems: 'center', marginBottom: 28 },
  badge: { color: '#FF4136', fontSize: 11, fontWeight: '800', letterSpacing: 3, marginBottom: 12 },
  headline: { color: '#fff', fontSize: 28, fontWeight: '900', textAlign: 'center', marginBottom: 8 },
  subheadline: { color: '#aaa', fontSize: 14, textAlign: 'center', lineHeight: 20 },
  featureList: { backgroundColor: '#111', borderRadius: 16, padding: 18, marginBottom: 24, gap: 13 },
  featureRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  dot: { width: 7, height: 7, borderRadius: 4, flexShrink: 0 },
  featureText: { flex: 1, color: '#fff', fontSize: 14, fontWeight: '500' },
  featureTextFree: { color: '#aaa' },
  featureTag: { fontSize: 10, fontWeight: '800', letterSpacing: 0.8, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  packages: { gap: 12, marginBottom: 24 },
  noPackages: { padding: 24, alignItems: 'center' },
  noPackagesText: { color: '#aaa', fontSize: 14, textAlign: 'center' },
  packageCard: { gap:8, backgroundColor: '#141414', borderRadius: 14, padding: 18, borderWidth: 1.5, borderColor: '#222' },
  packageCardSelected: { borderColor: '#FF4136', backgroundColor: 'rgba(255,65,54,0.05)' },
  packageLeft: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: '#333', flexShrink: 0 },
  radioSelected: { borderColor: '#FF4136', backgroundColor: '#FF4136' },
  packageLabel: { color: '#fff', fontSize: 16, fontWeight: '700' },
  packageDesc: { color: '#aaa', fontSize: 12, marginTop: 2 },
  packagePrice: { marginLeft:34, color: '#fff', fontSize: 18, fontWeight: '800' },
  packagePer: { color: '#aaa', fontSize: 12, fontWeight: '500' },
  cta: { backgroundColor: '#FF4136', borderRadius: 14, paddingVertical: 18, alignItems: 'center', marginBottom: 12 },
  ctaDisabled: { opacity: 0.4 },
  ctaText: { color: '#fff', fontSize: 17, fontWeight: '800', letterSpacing: 0.5 },
  legal: { color: '#a8a8a8', fontSize: 12, textAlign: 'center', lineHeight: 18, marginBottom: 20 },
  restoreBtn: { alignItems: 'center', paddingVertical: 8 },
  restoreText: { color: '#aaa', fontSize: 14 },
  legalLinks: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: 16, gap: 8 },
  legalLink: { color: '#aaa', fontSize: 13, textDecorationLine: 'underline' },
  legalLinkSep: { color: '#333', fontSize: 13 },
});
