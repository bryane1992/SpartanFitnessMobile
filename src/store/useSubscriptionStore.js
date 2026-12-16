import { create } from 'zustand';
import { Linking } from 'react-native';
import Purchases, { LOG_LEVEL } from 'react-native-purchases';
import { billingUser, receiptStore, sdkKey, testStore } from '../data/billingStore';
import { navigate } from '../navigation/navigationRef';
import { activeAccount } from '../data/accountStorage';
import { customerTier } from '../core/subscriptions';

export const ENTITLEMENT_PRO = 'pro';
export const ENTITLEMENT_ELITE = 'elite';

export const TIER_FEATURES = {
  free: {
    planGeneration: false, // The free plan includes a seven-day preview.
    aiCoach: false,
    planReview: false,
    wodLogging: false,
    advancedStats: false,
  },
  pro: {
    planGeneration: true,
    aiCoach: true,         // Shared cloud allowance enforced by the proxy
    planReview: false,
    wodLogging: true,
    advancedStats: true,
  },
  elite: {
    planGeneration: true,
    aiCoach: true,         // bounded by the server
    planReview: false,
    wodLogging: true,
    advancedStats: true,
  },
};

const free={tier:'free',isPro:false,isElite:false,customerInfo:null,isLoading:false,error:null};
let generation=0;
let listener;
let expirationTimer;
let request=0;

const useSubscriptionStore=create((set,get)=>({
  ...free,
  canUse:feature=>TIER_FEATURES[get().tier]?.[feature] ?? false,

  initialize:async id=>{
    if (!id || activeAccount().id!==id) throw Error('Account changed');
    const epoch=++generation;
    clearTimeout(expirationTimer);
    if (listener) Purchases.removeCustomerInfoUpdateListener(listener);
    listener=null;
    set({...free,isLoading:true});
    try {
      const appUserID=billingUser(id);
      if (!sdkKey) throw Error('Purchases unavailable');
      if (__DEV__) Purchases.setLogLevel(LOG_LEVEL.DEBUG);
      if (await Purchases.isConfigured()) {
        if (await Purchases.getAppUserID()!==appUserID) await Purchases.logIn(appUserID);
      } else {
        Purchases.configure({apiKey:sdkKey,appUserID});
      }
      if (epoch!==generation || await Purchases.getAppUserID()!==appUserID) throw Error('Account changed');
      if (epoch!==generation) return;
      listener=info=>{if (epoch===generation) get().refresh(info);};
      Purchases.addCustomerInfoUpdateListener(listener);
      await get().refresh();
    } catch {
      if (epoch===generation) set({...free,error:'Purchases unavailable'});
    }
  },

  refresh:async(update)=>{
    if (!listener) return 'free';
    const epoch=generation;
    const seq=++request;
    try {
      const info=update || await Purchases.getCustomerInfo();
      if (epoch!==generation || (await Purchases.getAppUserID())!==billingUser(activeAccount().id) || epoch!==generation) return 'free';
      if (seq!==request) return get().tier;
      const tier=customerTier(info,receiptStore);
      clearTimeout(expirationTimer);
      if (tier!=='free') {
        const remaining=Date.parse(info.entitlements.active[tier].expirationDate)-Date.now();
        expirationTimer=setTimeout(()=>{
          if (epoch===generation) get().refresh();
        },Math.max(1000,Math.min(remaining,86400000)));
      }
      set({tier,isPro:tier!=='free',isElite:tier==='elite',customerInfo:info,isLoading:false,error:null});
      return tier;
    } catch {
      if (epoch===generation && seq===request) set({...free,error:'Could not verify purchases'});
      return 'free';
    }
  },

  presentPaywall: (featureName) => {
    navigate('Paywall', featureName ? { featureName } : undefined);
  },

  presentCustomerCenter: () => {
    if (testStore) return navigate('Paywall');
    Linking.openURL('https://apps.apple.com/account/subscriptions');
  },

  reset:async()=>{
    generation++;
    clearTimeout(expirationTimer);
    set(free);
    if (listener) Purchases.removeCustomerInfoUpdateListener(listener);
    listener=null;
    try {if (await Purchases.isConfigured()) await Purchases.logOut();} catch {}
  },
}));

export default useSubscriptionStore;
