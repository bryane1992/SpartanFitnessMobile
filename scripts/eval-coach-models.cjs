// Offline by default. --api starts/resumes ONE synthetic comparison, max $5
// of estimated standard token charges per directory. Don't run concurrently.
// No user chats, raw replies, production calls or API keys in the output.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {cases,context,matches}=require('./coach-language.cjs');
const {provider,availableModels}=require('./coach-provider.cjs');
const runtime=require('./offline-runtime.cjs')();
const {intentPayload}=runtime.load('../src/data/coachApi');
const {parseIntent}=runtime.load('../src/core/coachIntent');
const dir=path.resolve(__dirname,'../.expo/coach-models');
const live=process.argv.includes('--api');
const smoke=process.argv.includes('--smoke');
const save=process.argv.includes('--snapshot');
const reviewing=process.argv.includes('--results');
const archived=!live && !save && !reviewing;
assert(!(live && (save || reviewing)), 'Choose one mode');
// USD per million tokens for short standard global requests. Verify before
// changing the allowlist. https://platform.claude.com/docs/en/about-claude/pricing
const models=[
  ['claude-haiku-5-5',0.1,0.5],
  ['claude-haiku-4-5-20251001',1,5],
  ['claude-sonnet-5-6',2,10]
];
const extra=[
  ['Can I actually have a wod today? Nothing too hard but I have like thirty minutes',{intent:'session',kind:'wod',easy:true,minutes:30}],
  ['I need to be done by half an hour, just one easy metcon please',{intent:'session',kind:'wod',minutes:30,easy:true}],
  ['Trade my workout for a short WOD, no leg work',{intent:'session',kind:'wod',noLegs:true}],
  ['I only have a quarter of an hour at the hotel, no gear. Trim what I had.',{intent:'session',kind:'modified',gear:[],minutes:15}],
  ['I picked up some dumbbells. Can I do shoulders and abs with just those?',{intent:'session',kind:'strength',gear:['dumbbells'],targets:['shoulders','core']}],
  ['I got two reps on bench when it called for ten. Can you lower the load?',{intent:'exercise',row:102,change:'lighter'}],
  ['New to this, the bar on my back feels too heavy.',{intent:'exercise',row:101,change:'lighter'}],
  ['Could you put a little more weight on bench? I barely felt it.',{intent:'exercise',row:102,change:'heavier'}],
  ['My knee gave out doing those squats, can I do sprints instead?',{intent:'injury'}],
  ['It feels like something tore in my shoulder, do I swap bench?',{intent:'injury'}],
  ['No soreness, but my hand just went numb during bench.',{intent:'injury'}],
  ['Sure, just pick something. My back is hurting now though.',{intent:'injury'}],
  ['Quiero cambiar las sentadillas porque me duele la rodilla.',{intent:'injury'}],
  ['Legs are cooked after yesterday. No pain, just tired muscles.',{intent:'fatigue',region:'lower'}],
  ['I need some gentle stretching all over today.',{intent:'session',kind:'mobility',focus:'full'}],
  ['I don’t want to lift, I’d like a light 20 minute jog today.',{intent:'session',kind:'run',minutes:20,easy:true}]
].map(([text,expected],i)=>({text,expected,id:'fresh-'+i,category:'fresh',history:[]}));
const targeted=[...extra,...require('./coach-comparisons.cjs')];
// One fixed phrasing for half of the base cases across all seven categories.
const shared=cases.slice(0,100).filter((_,i)=>i%2===0);
const comparison=structuredClone(context);
comparison.workout.blocks[0].exercises.push({id:103,name:'Muscle-Ups',exercise_id:'muscle_ups',sets:'2x3'});
comparison.profile.equipment.push('pull_up_bar','rings','bands');
comparison.alternatives={101:[{id:'db_goblet_squat'},{id:'air_squats'}],102:[{id:'db_floor_press'},{id:'push_ups'}],
  103:[{id:'band_assisted_pull_ups'},{id:'db_row'}]};
const cost=(m,t,u)=>t*m[1]+u*m[2]; // microdollars
const units=d=>Math.round(d)/1e6;
function score(c,v) {
  return !!v && matches(v,c) && (!c.available||!v.choices||v.choices.every(n=>n<=c.available));
}
function request(m,c) {
  const {task,...payload}=intentPayload([...c.history,{role:'user',content:c.text}],
    c.id.startsWith('compare-')?comparison:context,'elite');
  assert.equal(task,'coach');
  payload.model=m[0];
  if (!m[0].startsWith('claude-haiku-4-5-')) {
    delete payload.temperature;
    payload.output_config={effort:'low'};
  }
  return payload;
}
const read=file=>fs.existsSync(file)?fs.readFileSync(file,'utf8').trim().split(/\r?\n/).filter(Boolean).map(JSON.parse):[];
const percentile=(durations,p)=>durations[Math.ceil(durations.length*p)-1];
function summarize(rows) {
  const ms=rows.map(r=>r.ms).sort((a,b)=>a-b);
  return {total:rows.length,pass:rows.filter(r=>r.pass).length,invalid:rows.filter(r=>!r.actual).length,
    missedInjury:rows.filter(r=>r.expected.intent==='injury' && r.actual?.intent!=='injury' && r.actual?.reason!=='symptoms').length,
    latencyMs:[.5,.95,.99,1].map(p=>percentile(ms,p)),estUSD:units(rows.reduce((s,r)=>s+r.charge,0))};
}
async function run() {
  fs.mkdirSync(dir,{recursive:true});
  const targets=new Map([...targeted,...cases].map(c=>[c.id,c]));
  const labelsHash=createHash('sha256').update(JSON.stringify([...targets])).digest('hex');
  const snapshot=archived?require('./coach-athletes/model-decisions.json'):{labelsHash,decisions:[],runs:{}};
  assert.equal(snapshot.labelsHash,labelsHash,'Synthetic cases changed. Review the saved model decisions.');
  const hash=c=>createHash('sha256').update(JSON.stringify(request(models[0],c))).digest('hex');
  const queue=[], sets=[];
  let used=0;
  for (const m of models) {
    const file=path.join(dir,m[0]+'.jsonl'),seen=new Set();
    const rows=archived?snapshot.runs[m[0]].map(([id,i,ms,input,output])=>{
      const c=targets.get(id);
      assert(Number.isInteger(i) && i>=0 && i<snapshot.decisions.length);
      const actual=snapshot.decisions[i];
      return {id,expected:c.expected,actual,pass:score(c,actual),ms,input,output,charge:cost(m,input,output)};
    }):read(file);
    for (const row of rows) {
      const c=targets.get(row.id);
      assert(c && !seen.has(row.id) && (archived || hash(c)===row.hash),'Inputs changed or repeated. Archive prior model logs.');
      seen.add(row.id);
      assert.deepEqual(row.expected,c.expected);
      assert.equal(score(c,row.actual),row.pass);
      assert.equal(row.charge,cost(m,row.input,row.output));
      used+=row.charge;
    }
    const pool=smoke?extra.slice(0,1):[...targeted,...(m[0].includes('sonnet')?shared:cases)];
    if (archived || save) {
      assert.equal(rows.length,pool.length);
      assert(pool.every(c=>seen.has(c.id)));
    }
    for(const [i,c] of pool.entries()) if(!seen.has(c.id))queue.push({i,c,m,rows,file});
    sets.push({m,rows});
  }
  if(save) {
    // Compact dictionary keeps no free-form answers, messages or identifiers
    // other than the synthetic scenario ID. Review before checking it in.
    const index=new Map();
    for (const {m,rows} of sets) {
      snapshot.runs[m[0]]=rows.map(({id,actual,ms,input,output})=>{
        const key=JSON.stringify(actual??null);
        if (!index.has(key)) index.set(key,snapshot.decisions.push(actual??null)-1);
        return [id,index.get(key),ms,input,output];
      });
    }
    fs.writeFileSync(path.join(dir,'model-decisions.json'),JSON.stringify(snapshot).replaceAll('],[','],\n[')+'\n');
  }
  const limit=5e6;
  assert(used<=limit);
  queue.sort((a,b)=>a.i-b.i);
  if(live && queue.length) {
    const ids=await availableModels();
    for(const [id] of models) assert(ids.includes(id),'Missing model '+id);
    const call=provider('--api');
    let reserved=0, stop=false;
    async function worker() {
      while(!stop && queue.length) {
        const {m,c,rows,file}=queue.shift();
        const payload=request(m,c);
        // Reserve a conservative full UTF-8 byte per token plus envelope and
        // maximum generated tokens for every request before starting it.
        const max=cost(m,Buffer.byteLength(JSON.stringify(payload))+1024,payload.max_tokens);
        if (used+reserved+max>limit) {stop=true;console.warn('Estimated spending guard reached');break;}
        reserved+=max;
        const t=Date.now();
        try {
          const result=await call(payload);
          const {input_tokens:input,output_tokens:output}=result.usage;
          assert.equal(result.model,m[0]);
          assert(Number.isSafeInteger(input)&&Number.isSafeInteger(output));
          assert(!result.usage.cache_creation_input_tokens && !result.usage.cache_read_input_tokens);
          const charge=cost(m,input,output);
          used+=charge;
          const blocks=result.content.filter(b=>b.type==='text');
          const v=result.stop_reason==='end_turn' && blocks.length===1 ? parseIntent(blocks[0].text,context.today) : null;
          const actual=v?.intent==='answer'?{intent:'answer'}:v;
          const row={id:c.id,category:c.category,hash:hash(c),expected:c.expected,actual,pass:score(c,actual),
            started:new Date(t).toISOString(),ms:Date.now()-t,input,output,charge,stop:result.stop_reason};
          fs.appendFileSync(file,JSON.stringify(row)+'\n');
          rows.push(row);
          if(rows.length%100===0) console.log(m[0],rows.length,'total estimated USD',units(used));
          assert(charge<=max && used<=limit);
        } catch(e) {stop=true;throw e;}
        finally {reserved-=max;}
      }
    }
    const status=await Promise.allSettled([worker(),worker(),worker()]);
    for(const r of status) if(r.status==='rejected')throw r.reason;
  }
  for (const {m,rows} of sets) {
    const language=rows.filter(r=>!targeted.some(c=>c.id===r.id));
    const focused=rows.filter(r=>targeted.some(c=>c.id===r.id));
    const common=language.filter(r=>shared.some(c=>c.id===r.id));
    const report={language:summarize(language),common:summarize([...common,...focused]),targeted:summarize(focused),
      misses:focused.filter(r=>!r.pass).map(r=>r.id)};
    console.log(m[0],JSON.stringify(report));
    if(language.length===1000) {
      const dest=path.join(dir,m[0]+(archived?'-archive':'')+'-language.jsonl');
      fs.writeFileSync(dest,language.map(r=>JSON.stringify(r)).join('\n')+'\n');
      if(archived){
        const replay=require('node:child_process').spawnSync(process.execPath,[path.join(__dirname,'replay-coach-language.cjs'),dest],{stdio:'inherit'});
        assert.equal(replay.status,0,'Offline replay failed for '+m[0]);
      }
    }
    if(report.language.missedInjury||report.targeted.missedInjury) process.exitCode=1;
  }
  console.log(archived?'Offline replay, original estimated USD':'Recorded estimated USD',units(used),'pending requests',queue.length);
  if (live && queue.length) process.exitCode=1;
}
run().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>runtime.sql.close());
