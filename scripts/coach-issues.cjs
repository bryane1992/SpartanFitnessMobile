// Staff-only CLI. This file and service credentials must never be imported by the app.
// Only read explicitly submitted reports. No ordinary coach sessions or user IDs.
const {createClient}=require('@supabase/supabase-js');
const bucket='coach-issue-v1';
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

async function lookup(client,selector) {
  const list=selector==='--list';
  if (!list && !uuid.test(selector)) throw Error('Invalid report reference');
  const fields=list?'id,created_at':'id,created_at,content';
  const query=client.from('coach_messages').select(fields)
    .eq('session_id',bucket).eq('role','assistant').eq('actions->>kind','issue');
  const {data,error}=await (list?query.order('created_at',{ascending:false}).limit(25):query.eq('id',selector).limit(1));
  if (error) throw Error('Unable to load reports');
  return data.map(row=>({id:row.id,created_at:row.created_at,
    ...(list?{}:{report:String(row.content || '').slice(0,12000)})}));
}

if (require.main===module) {
  const selector=process.argv[2];
  if (process.argv.length!==3 || (selector!=='--list' && !uuid.test(selector))) {
    console.error('Usage: node scripts/coach-issues.cjs --list | <report-uuid>');
    process.exitCode=1;
  } else {
    require('dotenv').config({quiet:true});
    const {PROJECT_URL,SERVICE_ROLE_KEY}=process.env;
    if (PROJECT_URL?.replace(/\/$/,'')!=='https://nyvanilszqnjdwmxnybd.supabase.co' || !SERVICE_ROLE_KEY)
      throw Error('Missing GritOS staff credentials');
    const client=createClient(PROJECT_URL,SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
    lookup(client,selector).then(rows=>{
      // Reports contain untrusted text. JSON escaping keeps terminal controls inert.
      console.log(JSON.stringify(rows,null,2));
    }).catch(()=>{console.error('Unable to load reports');process.exitCode=1;});
  }
}
module.exports={lookup};
