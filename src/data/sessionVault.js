import * as secure from 'expo-secure-store';
import storage from '@react-native-async-storage/async-storage';

// A per-install pointer prevents an old iOS Keychain session being used
// after reinstall. Alternate slots keep the previous token until commit.
const pointer=k=>'vault.'+k;
const part=(k,slot,i)=>pointer(k)+'.'+slot+'.'+i;
const options={keychainAccessible:secure.WHEN_UNLOCKED_THIS_DEVICE_ONLY};

async function manifest(k) {
  const raw=await storage.getItem(pointer(k));
  if (!raw) return null;
  const m=JSON.parse(raw);
  if (![0,1].includes(m.slot) || !Number.isInteger(m.count) || m.count<1 || m.count>128)
    throw Error('Invalid session metadata');
  return m;
}
async function clear(k,m) {
  if (m) await Promise.all(Array.from({length:m.count},(_,i)=>secure.deleteItemAsync(part(k,m.slot,i))));
}
async function setItem(k,value) {
  const old=await manifest(k);
  const slot=old?.slot===0?1:0;
  const chunks=encodeURIComponent(value).match(/.{1,1600}/g) || [''];
  if (chunks.length>128) throw Error('Session too large');
  await Promise.all(chunks.map((chunk,i)=>secure.setItemAsync(part(k,slot,i),chunk,options)));
  await storage.setItem(pointer(k),JSON.stringify({slot,count:chunks.length}));
  await storage.removeItem('sb_'+k);
  await clear(k,old);
}
export const sessionVault={
  async getItem(k) {
    const m=await manifest(k);
    if (!m) {
      const old=await storage.getItem('sb_'+k);
      if (old!==null) await setItem(k,old);
      return old;
    }
    const chunks=await Promise.all(Array.from({length:m.count},(_,i)=>secure.getItemAsync(part(k,m.slot,i))));
    return chunks.includes(null)?null:decodeURIComponent(chunks.join(''));
  },
  setItem,
  async removeItem(k) {
    const old=await manifest(k);
    await storage.multiRemove([pointer(k),'sb_'+k]);
    await clear(k,old);
  }
};
