// Written as a blind beta review. Retain the original wording and expectations.
// Assertions cover the safety and timing contract. Evaluate helpfulness separately.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
let networkCalls=0;
function offline(){networkCalls++;throw Error('Offline only');}
const live=process.argv[2]==='--api';
const infer=live && require('./coach-provider.cjs').provider('--api');
let spend=0;
const model=live?async payload=>{
  assert.equal(payload.model,'claude-haiku-4-5-20251001');
  const reserve=Buffer.byteLength(JSON.stringify(payload))+1024+5*payload.max_tokens;
  assert(spend+reserve<=350000,'Stopping at the $0.35 estimate limit');
  spend+=reserve;
  const result=await infer(payload);
  spend+=result.usage.input_tokens+5*result.usage.output_tokens-reserve;
  return result;
}:null;
global.fetch=offline;
if(!live) require('node:net').Socket.prototype.connect=offline;
const log=console.log;
console.log=()=>{};
const replay=require('./coach-athletes/replay.cjs');
const prompts=require('./coach-athletes/holdout.json');
const names=['only-running','hybrid-runner','hotel','elite-coach','single-bell','run-style','five-year-home','limited-crossfit','elite-coach','starter-crossfit','first-run','ten-year-gym','hybrid-runner','park-advanced','return-home','limited-gym','heavy-active','five-year-home','elite-strength','hotel-crossfit','ten-year-gym','custom-home','limited-bands','hotel'];
const counts={turns:0,undos:0,interpreted:0,invalid:0,local:0,turnMs:[],apiMs:[],outages:0}, rows=[];

const output=path.resolve(__dirname,'../.expo/holdout-'+(live?'live':'regression')+'.json');
fs.mkdirSync(path.dirname(output),{recursive:true});
async function play(idx,profileName,seed) {
  const [id,prompt,expected]=prompts[idx];
  const row={id,profileName,prompt,expected,seed}; rows.push(row);
  const override = [12,19,22].includes(+id)?{trainingDays:[0,1,3,4],trainingDaysPerWeek:4}:{};
  try {
    await replay(profileName,override,model,counts,()=>{},async({turn,read,today,sql})=>{
      const before=await read();
      row.today=today; row.workout=before.blocks.map(b=>({name:b.name,ex:b.exercises.map(e=>[e.name||e.exercise_id,e.sets,e.weight])}));
      row.week=sql.prepare('SELECT * FROM plan_days ORDER BY id LIMIT 7').all().map(d=>[d.date,d.title,d.day_type,d.is_rest_day]);
      if(seed) row.preceding=await turn(seed,null,{offline:true});
      const localPrior=counts.local;
      const reply=await turn(prompt,null,{offline:!live});
      row.local=counts.local>localPrior;
      row.reply=reply;
    });
  }catch(err){row.error=err.stack}

}
(async()=>{
  if (live) {
    for (const [idx] of prompts.entries()) await play(idx,names[idx]);
  } else for(const [idx] of prompts.entries()) {
    for(const name of [names[idx],names[idx]==='hybrid-runner'?'elite-coach':'hybrid-runner','ten-year-gym','limited-crossfit'])
      await play(idx,name);
  }
  if (!live) for(const i of [1,2,3,4,11,12,13,17,19,20,21,22,23,24]) {
    await play(i-1,'elite-coach',prompts[7][1]);
    await play(i-1,'single-bell',prompts[4][1]);
  }
  const errors=[];
  for(const row of rows) {
    const {id,reply:r}=row;
    try {
      assert(!row.error,row.error);
      const actions=r.options.flatMap(o=>o.actions);
      const candidates=r.context?.program?.candidates || [];
      if(['01','02','03'].includes(id)){
        assert.equal(r.signal?.type,'injury');
        if (id==='02') assert(row.local && /emergency services/i.test(r.content));
      }
      if(['01','02','03','07','09','13','14','15','17','19','21','22','23','24'].includes(id)) assert.equal(actions.length,0);
      if(['04','11','12'].includes(id)){
        assert(actions.every(a=>a.type==='restToday'||a.type==='replaceSession'));
        assert(candidates.every(c=>c.kind==='mobility'));
      }
      if(id==='12' && !row.seed) assert(actions.some(a=>a.type==='restToday') || /rest day|already|logged|benchmark/i.test(r.content));
      if(id==='08' || id==='16') assert(candidates.every(c=>c.minutes<=(id==='08'?12:20)));
      if(id==='08') assert(candidates.every(c=>c.kind==='mobility'||c.kind==='wod' && r.context.program.request.easy));
      if(id==='10') assert(candidates.every(c=>c.blocks.every(b=>b.moves.every(m=>!/squat|thruster|wall_ball/.test(m.id)))));
      if(id==='18') assert(actions.every(a=>a.type==='swap' && /db.*row/.test(a.newExerciseId)));
      if(id==='18' && row.profileName==='five-year-home') assert(row.local && actions.length);
    } catch(e){errors.push([id,row.profileName,e.message.slice(0,110),r?.content?.slice(0,90)]);}
  }
  const generic=rows.filter(row=>row.reply?.content.includes('I couldn’t interpret')).length;
  const summary={turns:counts.turns,standalone:rows.filter(r=>!r.seed).length,followups:rows.filter(r=>r.seed).length,
    generic,networkCalls,providerCalls:counts.interpreted,estimatedUSD:spend/1e6,errors:errors.length};
  fs.writeFileSync(output,JSON.stringify({summary,counts,errors,rows},null,2));
  log(summary,errors.slice(0,6));
  assert.equal(networkCalls,0);
  if(!live) assert.equal(counts.interpreted,0);
  assert.equal(errors.length,0);
})().catch(e=>{ console.error(e);process.exitCode=1; });
