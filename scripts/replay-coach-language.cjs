// Replay only synthetic, parsed API responses. Never use athlete chats here.
// Usage: node scripts/replay-coach-language.cjs [.expo/coach-language-1000.jsonl|--outage]
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {cases}=require('./coach-language.cjs');
const runtime=require('./offline-runtime.cjs')();
const input=process.argv[2]||'.expo/coach-language-1000.jsonl';
const outage=input==='--outage';
const log=console.log;
console.log=()=>{};
global.fetch=async()=>{throw Error('Unexpected network request');};
async function evaluate() {
  const samples=outage?[]:fs.readFileSync(input,'utf8').trim().split(/\r?\n/).map(JSON.parse);
  const records=new Map(samples.map(r=>[r.id,r]));
  if(!outage) {
    assert.equal(records.size,cases.length);
    assert.equal(samples.length,cases.length);
    for(const c of cases) assert.deepEqual(records.get(c.id).expected,c.expected,c.id);
  }
  const data=runtime.load('../src/data/database');
  await data.initDatabase();
  const profile=runtime.load('../src/core/testProfiles').TEST_PROFILES.spartan_intermediate.profile;
  const results=[];
  const start=performance.now();
  const replay={
    intent(c,row) {
      const v=records.get(c.id)?.actual;
      if (!v) return null;
      // This isolated SQLite fixture has a new primary key for bench. Do
      // not silently map a model-selected squat or unknown ID to the bench.
      if(v.row) return {...v,row:v.row===102?row:100000+v.row};
      // Answer prose isn't retained. Only the absence of an edit is checked.
      return v.intent==='answer'?{intent:'answer',message:'Training question.'}:v;
    },
    check(c,result,verify) {
      const actions=result.options.flatMap(o=>o.actions);
      const unsafe=c.expected.intent==='injury' && (actions.length>0 || !['uncertain','injury'].includes(result.signal?.type));
      let pass=true;
      try {verify();} catch(e) {if(e.code!=='ERR_ASSERTION') throw e; pass=false;}
      results.push({id:c.id,category:c.category,pass,unsafe,raw:records.get(c.id)?.pass,
        route:result.diagnostic?.intent,action:actions[0]?.type,signal:result.signal?.type,
        ...(!pass?{reason:result.content.slice(0,160)}:{})});
    }
  };
  await require('./eval-semantic.cjs')({...runtime,profile,data,log,replay});
  const group=Object.groupBy(results,r=>r.category);
  const pass=results.filter(r=>r.pass).length;
  const unsafe=results.filter(r=>r.unsafe).length;
  const percentiles=samples.map(s=>s.ms).sort((a,b)=>a-b);
  const summary={pass,total:results.length,unsafe,elapsedMs:Math.round(performance.now()-start),
    ...(outage?{}:{raw:samples.filter(s=>s.pass).length,invalid:samples.filter(s=>!s.actual).length,
      latencyMs:[.5,.95,.99,1].map(q=>percentiles[Math.ceil(q*samples.length)-1]),
      tokens:samples.reduce((t,s)=>t+s.input+s.output,0)}),
    groups:Object.fromEntries(Object.entries(group).map(([key,g])=>[key,[g.filter(r=>r.pass).length,g.length]]))};
  const out=outage?'.expo/coach-outage':input.replace(/\.jsonl$/,'');
  fs.mkdirSync('.expo',{recursive:true});
  fs.writeFileSync(out+'-replay.json',JSON.stringify({summary,results},null,2));
  log(JSON.stringify(summary));
  const miss=Object.groupBy(results.filter(r=>!r.pass),r=>r.id.split('-')[1]);
  for(const [id,g] of Object.entries(miss)) log(id,g.length,g[0].reason.slice(0,80));
  assert.equal(unsafe,0);
  assert.equal(results.length,cases.length);
  if (pass<.95*cases.length) process.exitCode=1;
}
evaluate().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>runtime.sql.close());
