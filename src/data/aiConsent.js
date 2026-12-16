import {Alert} from 'react-native';
import prefs,{activeAccount} from './accountStorage';
import {CONSENT_VERSION} from '../../supabase/functions/_shared/aiPolicy';

export async function aiEnabled() {
  return await prefs.getItem('aiConsent')===CONSENT_VERSION;
}

export async function withdrawAI() {
  await prefs.setItem('aiConsent','off');
}

let pending;
export async function requestAI(explicit=false) {
  const account=activeAccount();
  const choice=await prefs.getItem('aiConsent');
  if (account!==activeAccount()) return false;
  if (choice===CONSENT_VERSION) return true;
  if (!explicit && choice==='off') return false;
  if (pending) return pending;
  pending=new Promise(resolve=>{
    Alert.alert('Allow cloud AI?',
      'GritOS sends your activity text or up to 8 recent chat messages, selected workout, nearby training dates, equipment and units through Supabase to Anthropic (Claude). This can include health details you type. We check paid access with RevenueCat and record request counts and token usage. Local tools still work if you decline. Change this in Settings.',
      [{text:'Use local tools',style:'cancel',onPress:()=>resolve(false)},
       {text:'Allow sharing',onPress:()=>resolve(true)}],{cancelable:false});
  }).then(async allowed=>{
    if (account!==activeAccount()) return false;
    await prefs.setItem('aiConsent',allowed?CONSENT_VERSION:'off');
    return allowed;
  }).finally(()=>{pending=null;});
  return pending;
}
