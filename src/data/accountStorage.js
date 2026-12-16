import storage from '@react-native-async-storage/async-storage';

const ownerKey='gritos.legacy-owner.v1';
const legacyKeys=['userProfile','planMeta','onboardingComplete','lastExerciseSync','lastSugarWodSync','userUnits'];
const keys=[...legacyKeys,'aiConsent','planPreviewStart'];
let current=null;
let bound=null;

// Called before showing sign-in. An unclaimed installation must never hand
// build 90's shared database to the next person who happens to sign in.
export async function pinLegacyOwner(restoredUserId) {
  if (await storage.getItem(ownerKey)===null) {
    const existing=await storage.getItem('onboardingComplete');
    await storage.setItem(ownerKey,existing==='true' && restoredUserId ? restoredUserId : 'unclaimed');
  }
  await storage.multiRemove(['claudeApiKey','coachApiKey']);
}

export async function activateAccount(id) {
  if (!/^[a-z0-9-]{1,90}$/i.test(id || '') || id==='unclaimed') throw Error('Invalid account');
  if (bound && bound!==id) throw Error('Reload before switching accounts');
  bound=id;
  const legacy=await storage.getItem(ownerKey)===id;
  const prefix='account.'+id+'.';
  if (legacy) {
    const pairs=await storage.multiGet(legacyKeys);
    const originals=pairs.filter(([,value])=>value!==null);
    if (originals.length) {
      await storage.multiSet(originals.map(([k,v])=>[prefix+k,v]));
      await storage.multiRemove(legacyKeys);
    }
  }
  current={id,prefix,legacy,filename:legacy?'spartan_fitness.db':'gritos-'+id+'.db'};
}

export function activeAccount() {
  if (!current) throw Error('Sign in before accessing training data');
  return current;
}

export function lockAccount() { current=null; }

export async function clearAccountStorage(account) {
  await storage.multiRemove(keys.map(k=>account.prefix+k));
  if (account.legacy) {
    await storage.multiRemove(legacyKeys);
    await storage.setItem(ownerKey,'unclaimed');
  }
}

function key(k) {
  if (!keys.includes(k)) throw Error('Unknown account preference');
  return activeAccount().prefix+k;
}

export default {
  getItem:k=>storage.getItem(key(k)),
  setItem:(k,v)=>storage.setItem(key(k),v),
  removeItem:k=>storage.removeItem(key(k)),
  multiSet:pairs=>storage.multiSet(pairs.map(([k,v])=>[key(k),v])),
  multiRemove:list=>storage.multiRemove(list.map(key))
};
