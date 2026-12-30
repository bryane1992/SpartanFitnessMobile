import { MAX_BYTES, providerRequest, verifiedPlan } from './aiPolicy.js';

const response=(status,error)=>Response.json({error},{status});
async function readBody(req) {
  if (!req.body || Number(req.headers.get('content-length'))>MAX_BYTES) return null;
  const reader=req.body.getReader();
  const buf=new Uint8Array(MAX_BYTES);
  let size=0;
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if (done) break;
      if (size+value.length>MAX_BYTES) {await reader.cancel();return null;}
      buf.set(value,size);
      size+=value.length;
    }
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buf.subarray(0,size)));
  } catch { return null; }
}

export async function handleAI(req,db,env,send) {
  if (req.method!=='POST') return response(405,'POST required');
  const token=/^Bearer (\S+)$/i.exec(req.headers.get('Authorization') || '')?.[1];
  if (!token) return response(401,'Sign in required');
  const body=await readBody(req);
  const payload=providerRequest(body,req.headers.get('x-gritos-coach'));
  if (!payload) return response(400,'Invalid request or client upgrade required');
  const rcKey=env.get('REVENUECAT_V1_KEY');
  const providerKey=env.get('CLAUDE_API_KEY');
  if (!rcKey || !providerKey) return response(503,'Service unavailable');
  try {
    const auth=await db.auth.getUser(token);
    const user=auth.data?.user;
    if (auth.error || !user?.id || user.is_anonymous) return response(401,'Sign in required');
    const rc=await send('https://api.revenuecat.com/v1/subscribers/'+encodeURIComponent(user.id),{
      headers:{Authorization:'Bearer '+rcKey,'Content-Type':'application/json'},signal:AbortSignal.timeout(4000)
    });
    if (!rc.ok) return response(503,'Could not verify subscription');
    const sandbox=(env.get('RC_SANDBOX_TESTERS')||'').split(',').map(s=>s.trim()).includes(user.id);
    const plan=verifiedPlan((await rc.json()).subscriber,sandbox);
    if (!plan) return response(403,'Paid subscription required');
    const {data:id,error}=await db.rpc('reserve_ai_request',{p_user:user.id,p_tier:plan.tier,p_task:body.task});
    if (error) return response(503,'Usage check unavailable');
    if (!id) return response(429,'Weekly allowance reached');

    const result=await send('https://api.anthropic.com/v1/messages',{
      method:'POST',signal:AbortSignal.timeout(9500),
      headers:{'Content-Type':'application/json','anthropic-version':'2023-06-01','x-api-key':providerKey},
      body:JSON.stringify(payload)
    });
    if (!result.ok) return response(502,'Coach unavailable');
    const {content,stop_reason,usage}=await result.json();
    if (typeof content?.[0]?.text!=='string') return response(502,'Coach unavailable');
    if (Number.isInteger(usage?.input_tokens) && Number.isInteger(usage?.output_tokens)) {
      await db.from('ai_usage').update({tokens_in:usage.input_tokens,tokens_out:usage.output_tokens}).eq('id',id);
    }
    return Response.json({content:[{type:'text',text:content[0].text}],stop_reason});
  } catch {
    return response(503,'Service unavailable');
  }
}
