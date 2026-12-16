import { createContext } from 'react';
import storage from '@react-native-async-storage/async-storage';
import * as SQLite from 'expo-sqlite';
import * as files from 'expo-file-system/legacy';
import { reloadAppAsync } from 'expo';
import { supabase, authKey } from './supabase';
import { sessionVault } from './sessionVault';
import { activeAccount, lockAccount, clearAccountStorage } from './accountStorage';
import { closeDatabase } from './database';
import useSubscriptionStore from '../store/useSubscriptionStore';
import useWorkoutStore from '../store/useWorkoutStore';
import usePerformanceStore from '../store/usePerformanceStore';
import { LOCATION_TASK, resetLocationState } from '../utils/locationTask';
import * as Location from 'expo-location';

export const DeleteContext=createContext(null);
const pendingKey='gritos.deleting.v1';
export async function stopTracking() {
  try {
    if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK))
      await Location.stopLocationUpdatesAsync(LOCATION_TASK);
  } finally {
    const {locationState}=require('../utils/locationTask');
    locationState.isTracking=false;
    locationState.onUpdate=null;
    resetLocationState();
  }
}

export async function forgetSession() {
  await Promise.all([authKey,authKey+'-code-verifier',authKey+'-user'].map(k=>sessionVault.removeItem(k)));
}

export async function signOut() {
  try {
    const {error}=await supabase.auth.signOut({scope:'local'});
    if (!error) return; // SIGNED_OUT seals storage and resets the application.
  } catch {}
  await forgetSession();
  await reloadAppAsync('Local sign out');
}

export async function sealAccount() {
  lockAccount();
  for (const store of [useWorkoutStore,usePerformanceStore]) store.setState(store.getInitialState(),true);
  await Promise.all([stopTracking(),closeDatabase(),useSubscriptionStore.getState().reset()]);
}

// Complete interrupted local cleanup before Supabase can restore a session.
export async function finishDeletion() {
  const raw=await storage.getItem(pendingKey);
  if (!raw) return false;
  const {id,legacy}=JSON.parse(raw);
  if (!/^[a-z0-9-]{1,90}$/i.test(id)) throw Error('Invalid cleanup record');
  const filename=legacy?'spartan_fitness.db':'gritos-'+id+'.db';
  await forgetSession();
  const path=SQLite.defaultDatabaseDirectory+'/'+filename;
  const uri=path.startsWith('file:')?path:'file://'+path;
  if ((await files.getInfoAsync(uri)).exists) await SQLite.deleteDatabaseAsync(filename);
  for (const suffix of ['-wal','-shm','-journal']) await files.deleteAsync(uri+suffix,{idempotent:true});
  await clearAccountStorage({prefix:'account.'+id+'.',legacy});
  await files.deleteAsync(files.cacheDirectory+'workout-plan.txt',{idempotent:true});
  await storage.removeItem(pendingKey);
  return true;
}

export async function deleteAccount(onConfirmed) {
  const account=activeAccount();
  const {data,error}=await supabase.rpc('delete_gritos_account',{expected_user:account.id});
  if (error || data!==true) throw Error('Deletion could not be confirmed');
  onConfirmed();
  await storage.setItem(pendingKey,JSON.stringify({id:account.id,legacy:account.legacy}));
  await sealAccount();
  await finishDeletion();
  await reloadAppAsync('Account deleted');
}
