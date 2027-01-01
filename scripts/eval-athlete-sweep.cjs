// node scripts/eval-athlete-sweep.cjs (Node 22.13+)
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const runtime=require('./offline-runtime.cjs');
const fixtures=require('./athlete-sweep/fixtures.cjs');
const inspect=require('./athlete-sweep/audit.cjs');
const checkAssessment=require('./athlete-sweep/assessment.cjs');
const root=path.resolve(__dirname,'../.expo/athlete-sweep');
const out=path.join(root,'plans');
const log=console.log;
console.log=()=>{};
let network=0;
global.fetch=async()=>{network++;throw Error('Network disabled for offline evaluation');};
async function build({id,profile}) {
  const {sql,load}=runtime();
  const random=Math.random;
  let seed=1869;
  Math.random=()=>(seed=(seed*16807)%2147483647)/2147483647;
  try {
    const data=load('../src/data/database');
    const {generateAIPlan}=load('../src/core/aiPlanGenerator');
    const {wodMinutes}=load('../src/core/benchmarkPlan');
    await data.initDatabase();
    let plan=await generateAIPlan(profile);
    let prefix=[];
    if (profile.planWeeks===0) {
      assert(plan.ongoing && plan.totalWeeks===12);
      prefix=await read();
      const next=await generateAIPlan(profile,null,plan);
      assert.equal(next.planId,plan.planId);
      assert.equal(next.totalWeeks,24);
      plan=next;
    }
    async function read() {
      const days=[];
      for (const d of await data.getPlanOverview(plan.planId)) {
        const {blocks}=await data.getWorkoutForDate(d.date,plan.planId);
        days.push({date:d.date,week:d.week_number,title:d.title,phase:d.phase,rest:!!d.is_rest_day,
          blocks:blocks.map(b=>({name:b.name,type:b.type,cap:b.time_cap,minutes:wodMinutes(b.time_cap),gps:!!b.has_gps,
            wod:!!b.is_amrap,exercises:b.exercises.map(({exercise_id:id,name,sets,reps,weight,rest,notes})=>
              ({id,name,sets,reps,weight,rest,notes}))}))});
      }
      return days;
    }
    const days=await read();
    assert.deepEqual(days.slice(0,prefix.length),prefix);
    return {id,profile,weeks:plan.totalWeeks,phases:plan.phases,days};
  } finally {sql.close();Math.random=random;}
}
async function main() {
  fs.mkdirSync(out,{recursive:true});
  const rt=runtime(), dates=rt.load('../src/core/planDates');
  const catalog=rt.load('../src/core/trainingCatalog').trainingCatalog;
  const {plannedSegments}=rt.load('../src/core/runPlan');
  const {wodStations,wodRecoveryMinute}=rt.load('../src/core/conditioning');
  try {await checkAssessment(rt);} finally {rt.sql.close();}
  const errors=[],review=[],plans=[];
  const cases=fixtures(dates);
  assert.equal(new Set(cases.map(c=>c.id)).size,cases.length);
  for (const scenario of cases) {
    const {id}=scenario;
    try {
      const plan=await build(scenario);
      const audit=inspect(plan,catalog,dates,{plannedSegments,wodStations,wodRecoveryMinute});
      fs.writeFileSync(path.join(out,id+'.json'),JSON.stringify({...plan,audit}));
      plans.push(audit.stats);
      for (const item of audit.errors) errors.push({id,...item});
      for (const item of audit.review) review.push({id,...item});
    } catch(e) {errors.push({id,key:'buildOrRead',detail:e.message});}
  }
  const total=field=>plans.reduce((n,p)=>n+p[field],0);
  const rollup=items=>Object.fromEntries(Object.entries(Object.groupBy(items,x=>x.key)).map(([key,rows])=>[
    key,{count:rows.length,plans:new Set(rows.map(x=>x.id)).size,example:rows[0]}
  ]));
  const result={attempted:cases.length,generated:plans.length,network,calendarDays:7*total('weeks'),
    trainingDays:total('sessions'),blocks:total('blocks'),exercises:total('exercises'),
    runDays:total('runs'),wodDays:total('wods'),emomBlocks:total('emoms'),liftDays:total('liftDays'),
    practiceDays:total('practiceDays'),
    errors:rollup(errors),review:rollup(review)};
  fs.writeFileSync(path.join(root,'summary.json'),JSON.stringify(result,null,2));
  fs.writeFileSync(path.join(root,'index.json'),JSON.stringify(plans,null,2));
  log(JSON.stringify(result,null,2));
  if (errors.length || network) process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1;});
