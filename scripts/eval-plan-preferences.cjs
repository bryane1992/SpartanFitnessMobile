// npm run eval:preferences -- .expo/preferences.json .expo/preferences.html
// An unmet request or lost history exits 1. Only in-memory app data is mutated.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const runtime=require('./offline-runtime.cjs');
const log=console.log;
console.log=()=>{};
let network=0;
global.fetch=async()=>{network++;throw Error('Unexpected network request');};

const levels=['beginner','intermediate','advanced','elite'];
const horizons=[3,4,8,12,16,0];
const choices=[
  ['Traditional','traditional','','none'],
  ['Hybrid','hybrid','','mix'],
  ['CrossFit selected alone','crossfit','','every'],
  ['CrossFit only, explicitly','crossfit','Only CrossFit-style workouts. I want a WOD every training day.','every'],
  ['Hybrid, no WODs','hybrid','No WODs','none'],
  ['Hybrid, conversational opt-out','hybrid',"I don't want WODs",'none'],
];
const dateHelpers=runtime();
const {localDay,addDays,weekday}=dateHelpers.load('../src/core/planDates');
dateHelpers.sql.close();
const monday=addDays(localDay(),(7-weekday(localDay()))%7);
function profile(level,weeks,[,style,note],overrides={}) {
  return {sex:'male',weight:185,heightInches:70,bmi:26.5,experience:level,goals:['general_fitness'],
    goal:'general_fitness',bodyCompGoal:'maintain',bodyCompGoals:['maintain'],workingWeights:{},
    equipment:['dumbbells','barbell','squat_rack','bench','pull_up_bar','kettlebell','cables','machines','cardio_machines','jump_rope'],
    equipmentDetails:{},trainingDaysPerWeek:4,trainingDays:[0,1,3,4],sessionDuration:45,
    workoutStyle:style,workoutStyles:[style],additionalNotes:note,exclusions:[],runningLevel:'intermediate',
    planStartDate:monday,planWeeks:weeks,hasRaceDate:false,eventDate:null,onboardingVersion:7,...overrides};
}
async function isolated(fn) {
  const rt=runtime();
  let seed=8642;
  Math.random=()=>(seed=seed*16807%2147483647)/2147483647;
  try {
    const data=rt.load('../src/data/database');
    await data.initDatabase();
    const store=rt.load('../src/store/useWorkoutStore').default;
    return await fn({...rt,data,state:store.getState,generate:rt.load('../src/core/aiPlanGenerator').generateAIPlan});
  } finally {rt.sql.close();}
}

async function inspect(rt,plan,p) {
  const {sql,data}=rt;
  const days=await data.getPlanOverview(plan.planId);
  const blocks=sql.prepare("SELECT b.*,COUNT(e.id) moves FROM plan_blocks b JOIN plan_days d ON d.id=b.plan_day_id LEFT JOIN plan_exercises e ON e.plan_block_id=b.id WHERE d.plan_id=? GROUP BY b.id ORDER BY b.plan_day_id,b.sort_order").all(plan.planId);
  const perDay=Object.groupBy(blocks,b=>b.plan_day_id);
  const totals={weeks:plan.totalWeeks,days:0,wods:0,solo:0,finishers:0,benchmarks:0,weekly:[],examples:[]};
  assert.equal(days.length,plan.totalWeeks*7);
  for (let i=0;i<days.length;i++) {
    const d=days[i];
    assert.equal(d.date,addDays(plan.startDate,i));
    assert.equal(!d.is_rest_day,p.trainingDays.includes(weekday(d.date)));
    if (d.is_rest_day) continue;
    const all=perDay[d.id]||[];
    const work=all.filter(b=>b.moves && !/^(WARM-UP|COOLDOWN)$/.test(b.name));
    assert(work.length,'No work on '+d.date);
    const wods=work.filter(b=>b.is_amrap && ['AMRAP','EMOM','FOR TIME'].includes(b.type));
    assert.equal(Boolean(d.wod_type),!!wods.length);
    const solo=wods.length===1 && work.length===1;
    const finisher=work.some(b=>b.name==='FINISHER' && b.type==='CIRCUIT');
    totals.days++;
    totals.wods+=Number(wods.length>0);
    totals.solo+=Number(solo);
    totals.finishers+=Number(finisher);
    totals.benchmarks+=Number(wods.some(b=>/^(BENCHMARK|RETEST) ·/.test(b.name)));
    const week=totals.weekly[d.week_number-1]??={days:0,wods:0,solo:0,finishers:0};
    week.days++;week.wods+=Number(wods.length>0);week.solo+=Number(solo);week.finishers+=Number(finisher);
    if (d.week_number===1) totals.examples.push({date:d.date,title:d.title,blocks:work.map(b=>b.name)});
  }
  assert.equal(totals.days,plan.totalWeeks*p.trainingDaysPerWeek);
  assert(totals.weekly.every(w=>w.days===p.trainingDaysPerWeek));
  return totals;
}
async function trial(level,horizon,choice,overrides={}) {
  const p=profile(level,horizon,choice,overrides);
  return isolated(async rt=>{
    const first=await rt.state().generateNewPlan(p);
    assert.equal(first.totalWeeks,horizon||12);
    assert.equal(Boolean(first.ongoing),horizon===0);
    let plan=first;
    if (!horizon) {
      const prefix=await rt.data.getPlanOverview(first.planId);
      const now=Date.now;
      try {
        Date.now=()=>new Date(addDays(first.eventDate,-14)+'T12:00:00').getTime();
        await rt.state().loadPlanMeta();
      } finally {Date.now=now;}
      plan=JSON.parse(rt.sql.prepare('SELECT metadata FROM plan_activation WHERE id=1').get().metadata);
      assert.equal(plan.totalWeeks,24);
      assert.equal(plan.planId,first.planId);
      assert.deepEqual((await rt.data.getPlanOverview(plan.planId)).slice(0,prefix.length),prefix);
    }
    const result=await inspect(rt,plan,p);
    const [label,,,intent]=choice;
    let issue='';
    if (intent==='none' && result.wods) issue='Opt-out ignored';
    if (intent==='every' && result.solo!==result.days) issue='Training days without a dedicated WOD';
    if (intent==='mix' && !result.weekly.every(w=>w.wods+w.finishers>0 && w.wods<w.days)) issue='Missing weekly mix';
    return {level,horizon,label,intent,issue,...result};
  });
}

async function unsupported() {
  return isolated(async rt=>{
    const p=profile('intermediate',3,choices[0]);
    const result={};
    try {result.fixed=(await rt.generate(p)).totalWeeks;}catch(e){result.fixed=e.message;}
    try {result.race=(await rt.generate({...p,hasRaceDate:true,planWeeks:null,eventDate:addDays(monday,21)})).totalWeeks;}
    catch(e){result.race=e.message;}
    return result;
  });
}

// Exercise the same plan replacement and reset calls used by Settings. All
// destructive operations below act only on the isolated fixture's SQLite DB.
async function switchAtWeekThree(reset,from,to) {
  return isolated(async rt=>{
    const {sql,data,state}=rt;
    const p=profile('intermediate',12,from);
    const old=await state().generateNewPlan(p);
    const schedule=await data.getPlanOverview(old.planId);
    let entered=0;
    for(const d of schedule.filter(d=>!d.is_rest_day&&d.week_number<=3)){
      await state().loadWorkoutForDate(d.date);
      const ex=state().todayWorkout.blocks.filter(b=>b.name==='MAIN LIFTS')
        .flatMap(b=>b.exercises).find(e=>parseFloat(e.weight)>0);
      if (!ex) continue;
      const i=entered++;
      assert(await state().saveSets(ex.id,[{reps:'8',weight:String(parseFloat(ex.weight))}]));
      assert(await state().saveNotes(ex.id,'sample '+i));
      if (i<9) assert(await state().toggleExercise(ex.id,false));
      if (i<8) await data.completeDay(d.id);
      if (entered===10) break;
    }
    assert.equal(entered,10);
    const snapshot=async()=>{
      const saved=sql.prepare('SELECT snapshot FROM workout_history').all().map(r=>r.snapshot).join(' ');
      const live=sql.prepare("SELECT notes FROM plan_exercises WHERE notes LIKE 'sample %'").all().map(r=>r.notes);
      const found=n=>saved.includes('sample '+n)||live.includes('sample '+n);
      const history=await data.getWorkoutLog();
      if (!live.length) assert.equal(history.filter(d=>d.partial).length,2);
      return {history:history.filter(d=>!d.partial).length,completedDays:Array.from({length:8},(_,i)=>i).filter(found).length,
        finishedExercise:found(8),partial:found(9),activeDays:sql.prepare('SELECT count(*) n FROM plan_days WHERE plan_id=?').get(old.planId).n};
    };
    const before=await snapshot();
    assert.deepEqual(before,{history:8,completedDays:8,finishedExercise:true,partial:true,activeDays:84});
    if (reset) await data.deleteAllPlanData();
    else {
      const next=profile('intermediate',8,to,{planStartDate:addDays(monday,21)});
      const plan=await state().generateNewPlan(next);
      const replacement=await inspect(rt,plan,next);
      assert.equal(replacement.weeks,8);
      return {path:from[0]+' → '+to[0],before,after:await snapshot(),replacement};
    }
    return {path:'Legacy plan reset · history retained',before,after:await snapshot()};
  });
}
async function main() {
  const boundary=await unsupported();
  assert.equal(boundary.fixed,3);
  assert.match(boundary.race,/4.*52/);
  const switches=[await switchAtWeekThree(false,choices[1],choices[0]),
    await switchAtWeekThree(false,choices[0],choices[1]),await switchAtWeekThree(true,choices[1])];
  const rows=[],extras=[];
  for (const [setup,patch] of [
    ['3 days · 30 min · bodyweight',{trainingDays:[0,2,4],sessionDuration:30,equipment:['outdoor']}],
    ['5 days · 60 min · home gym',{trainingDays:[0,1,2,3,4],sessionDuration:60,equipment:['barbell','dumbbells','squat_rack','bench','pull_up_bar','kettlebell']}],
    ['6 days · 90 min · full gym',{trainingDays:[0,1,2,3,4,5],sessionDuration:90}],
    ['4 days · 45 min · returning after a break',{trainingDays:[0,1,3,4],assessment:{recent:'break'}}],
  ]) {
    for (const choice of [choices[0],choices[1],choices[3],choices[4]]) {
      const test=await trial('intermediate',12,choice,{...patch,trainingDaysPerWeek:patch.trainingDays.length});
      extras.push({...test,setup});
    }
  }
  for (const level of levels) for (const h of horizons) for (const c of choices)
    rows.push(await trial(level,h,c));
  assert.equal(network,0);
  const total=(set,k)=>set.reduce((n,r)=>n+r[k],0);
  log(rows.length,'plans',total(rows,'days'),'training days');
  for(const [label] of choices) {
    const selected=rows.filter(r=>r.label===label);
    log(label,selected.filter(r=>r.issue).length,'mismatches out of',selected.length,
      total(selected,'wods'),'WODs in',total(selected,'days'),'days');
  }
  for(const r of rows.filter(r=>r.level==='intermediate'&&r.horizon===12)) log(r.label,r.wods,r.solo,r.days);
  log('Three weeks',boundary);
  log('Change after starting',switches.map(s=>[s.path,s.after,s.replacement?.wods]));
  log('Additional intermediate plans',extras.map(r=>[r.label,r.wods,r.days]));
  const report={rows,boundary,switches,extras};
  if(process.argv[2]) fs.writeFileSync(process.argv[2],JSON.stringify(report,null,2));
  if(process.argv[3]) {
    const template=fs.readFileSync(require.resolve('./plan-preferences.html'),'utf8');
    fs.writeFileSync(process.argv[3],template.replace('/*DATA*/null',()=>JSON.stringify(report).replaceAll('<','\\u003c')));
  }
  if([...rows,...extras].some(r=>r.issue) || switches.some(s=>!s.after.partial || !s.after.finishedExercise || s.after.completedDays<8 || s.after.history<8) ||
      typeof boundary.fixed==='number' && boundary.fixed!==3) process.exitCode=1;
}
module.exports={isolated,profile,choices,inspect,trial,monday,addDays,weekday,log,network:()=>network};
if (require.main===module) main().catch(err=>{console.error(err);process.exitCode=1;});
