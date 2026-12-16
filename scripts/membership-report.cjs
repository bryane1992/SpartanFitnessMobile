// Operator-only report. Keep the service role out of the phone and build logs.
require('dotenv').config({quiet:true});
const {createClient}=require('@supabase/supabase-js');
const costs=Number(process.argv[2]??0);
const reserve=Number(process.argv[3]??0.01);
async function report(){
  if(!Number.isFinite(costs)||costs<0||!Number.isFinite(reserve)||reserve<0||reserve>1)
    throw Error('Expected non-negative USD costs and a fee reserve from 0 to 1.');
  const {PROJECT_URL,SERVICE_ROLE_KEY}=process.env;
  if(!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(PROJECT_URL)||!SERVICE_ROLE_KEY)
    throw Error('Set PROJECT_URL and SERVICE_ROLE_KEY in your local operator environment.');
  const client=createClient(PROJECT_URL,SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data,error}=await client.rpc('membership_report',{other_costs_usd:costs,rc_reserve:reserve});
  if(error||!data) throw Error('Aggregate report unavailable. Check target environment and membership migration.');
  console.log('Last 30 UTC calendar days. Annual payments are counted at receipt. Add all costs separately.');
  console.table(data);
  if(data.missing_prices||data.unmetered_requests) console.warn('Incomplete price or usage data. Verify before making spending decisions.');
}
report().catch(e=>{console.error(e.message);process.exitCode=1;});
