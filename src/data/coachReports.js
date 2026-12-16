import {supabase} from './supabase';

// Only the explicitly reviewed assistant report enters this separate session.
// It uses the same owner policy as chat. User turns alone count against quota.
export async function sendCoachReport(preview,includeText) {
  if (typeof preview!=='string' || !preview.startsWith('GritOS · Coach issue\n') || preview.length>12000)
    throw new Error('Invalid report');
  const {data:{session}}=await supabase.auth.getSession();
  if (!session?.user?.id) throw new Error('Not authenticated');
  const {data,error}=await supabase.from('coach_messages').insert({
    user_id:session.user.id,session_id:'coach-issue-v1',role:'assistant',
    content:preview,actions:{kind:'issue',version:1,includeText:!!includeText}
  }).select('id').single();
  if (error || !data?.id) throw new Error('Report unconfirmed');
  return data.id;
}
