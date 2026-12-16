import {plans} from './aiPolicy.js';

// RevenueCat is the source of billing events. The client cannot post
// successful purchases. These events never grant entitlements.
const kinds=['INITIAL_PURCHASE','RENEWAL','CANCELLATION','UNCANCELLATION','EXPIRATION','BILLING_ISSUE','REFUND_REVERSED'];
function equalToken(value,expected) {
  if (!value || value.length!==expected.length) return false;
  let difference=0;
  for(let i=0;i<expected.length;i++) difference|=value.charCodeAt(i)^expected.charCodeAt(i);
  return difference===0;
}
const fraction=n=>Number.isFinite(n)&&n>=0&&n<=1?n:null;
const uid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const timestamp=n=>Number.isSafeInteger(n)&&n>0&&n<8640000000000000?new Date(n).toISOString():null;

export function billingRow(e,app) {
  if (!e || e.app_id!==app || e.store!=='APP_STORE' || e.environment!=='PRODUCTION' ||
      !kinds.includes(e.type) || !plans.some(p=>p.product===e.product_id)) return null;
  if (typeof e.id!=='string' || !e.id.length || e.id.length>128 || !uid.test(e.app_user_id) ||
      !timestamp(e.event_timestamp_ms)) throw Error('Invalid event');
  const charged=['INITIAL_PURCHASE','RENEWAL','REFUND_REVERSED'].includes(e.type);
  const refund=e.type==='CANCELLATION' && e.price<0;
  // A normal cancellation can include the previous purchase price.
  // RevenueCat reports actual refunds as negative USD amounts.
  const price=charged||refund?(Number.isFinite(e.price)?e.price:null):0;
  return {
    event_id:e.id,user_id:e.app_user_id,kind:e.type,sku:e.product_id,
    event_at:timestamp(e.event_timestamp_ms),expires_at:timestamp(e.expiration_at_ms),
    trial:e.period_type==='TRIAL',converted:e.type==='RENEWAL'&&e.is_trial_conversion===true,
    gross_usd:price,commission:fraction(e.commission_percentage),tax:fraction(e.tax_percentage)
  };
}

export async function membershipWebhook(req,db,env) {
  const reply=status=>new Response(null,{status});
  if (req.method!=='POST') return reply(405);
  const token=env.get('RC_WEBHOOK_SECRET'),app=env.get('RC_APP_ID');
  if (!app || !token || token.length<32) return reply(503);
  if (!equalToken(req.headers.get('authorization'),'Bearer '+token)) return reply(401);
  let row;
  try {
    const {event}=await req.json();
    if (!event?.type) return reply(400);
    row=billingRow(event,app);
  } catch {return reply(400);}
  // RevenueCat requires HTTP 200 to stop delivery retries, even for TEST.
  if (!row) return reply(200);
  try {
    const {error}=await db.from('membership_billing').upsert(row,{onConflict:'event_id',ignoreDuplicates:true});
    // A user can have deleted their account before a delayed event arrives.
    return reply(!error||error.code==='23503'?200:503);
  } catch {return reply(503);}
}
