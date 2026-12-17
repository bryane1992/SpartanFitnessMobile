// Run against a fresh in-memory Expo database per scenario. No signed-in account.
const assert=require('node:assert/strict');
const {isolated,profile,choices,trial,monday,addDays,weekday,log,network}=require('./eval-plan-preferences.cjs');
const base=(patch={})=>profile('intermediate',12,choices[0],{workingWeights:{bench:'150'},...patch});
const all=(sql,id)=>sql.prepare('SELECT d.date,d.id day,d.week_number week,d.title,d.focus,b.name block,b.time_cap,b.is_amrap,e.* '+
  'FROM plan_days d JOIN plan_blocks b ON b.plan_day_id=d.id JOIN plan_exercises e ON e.plan_block_id=b.id WHERE d.plan_id=? ORDER BY d.date,b.sort_order,e.sort_order').all(id);
const snapshot=sql=>['plan_activation','plan_days','plan_blocks','plan_exercises','workout_history','user_equipment','session_rpe']
  .map(t=>JSON.stringify(sql.prepare('SELECT * FROM '+t+' ORDER BY id').all()));
const tests=[];
function check(name,fn){tests.push([name,fn]);}

check('Custom 0–4 WOD days, paired and standalone, beginner and intermediate',async()=>{
  for (const level of ['beginner','intermediate']) for (const wodOnly of [false,true])
    for(let count=0;count<=4;count++) {
      const r=await trial(level,4,['Custom','custom','','count'],{wodOnly,wodDaysPerWeek:count,sessionDuration:30});
      assert(r.weekly.every(w=>w.wods===count && w.solo===(wodOnly?count:0)),JSON.stringify([level,wodOnly,count,r.weekly]));
    }
});
check('Conversational exclusions, equipment-free style and limited upright WODs',async()=>{
  await isolated(async ({load,state,sql})=>{
    const {conditioningMode}=load('../src/core/conditioning');
    for (const note of ["I don't want any WODs","I’d like to avoid CrossFit","No extra conditioning","Please skip WODs","I don’t like WODs","I do not want WODs"]) {
      assert.equal(conditioningMode(base({workoutStyles:['hybrid'],additionalNotes:note}),{}),'off',note);
    }
    const bw=await state().generateNewPlan(base({workoutStyles:['bodyweight'],planWeeks:4}));
    const gear=/^(?:barbell|dumbbell|machine|cable|kb_|db_|bench_press|pull_ups|box_|jump_rope|band_|wall_balls)/;
    assert(!all(sql,bw.planId).some(e=>gear.test(e.exercise_id)));
    const p=base({workoutStyles:['crossfit'],equipment:[],experience:'beginner',planWeeks:4,
      assessment:{floor:'avoid',push:'none',squat:'none',walk:'short',recent:'new'},exclusions:['running','jumping','overhead','olympic_lift']});
    const w=await state().generateNewPlan(p);
    const items=all(sql,w.planId);
    assert.equal(new Set(items.filter(e=>e.is_amrap).map(e=>e.day)).size,16);
    assert(items.filter(e=>e.is_amrap).every(e=>['standing_march','calf_raise_bodyweight'].includes(e.exercise_id)));
    assert(!items.some(e=>/floor|push_up|squat|plank|bridge|burpee|jump|run|jog/.test(e.exercise_id)));
    for(const day of Object.values(Object.groupBy(items,e=>e.day))) {
      assert(day.some(e=>e.block==='WARM-UP') && day.some(e=>e.block==='COOLDOWN'));
    }
  });
});
check('Full gym to hotel and back, shorter workouts, logged and partial days stay intact',()=>isolated(async({state,sql,data,load,storage})=>{
  const plan=await state().generateNewPlan(base());
  const id=plan.planId,from=addDays(monday,14);
  const rows=all(sql,id);
  const old=rows.find(e=>e.block==='MAIN LIFTS');
  await data.completeDay(old.day);
  const partial=rows.find(e=>e.date>=from && e.block==='MAIN LIFTS');
  await state().loadWorkoutForDate(partial.date);
  assert(await state().saveSets(partial.id,[{reps:'4',weight:'50'}]));
  await data.saveRpe(partial.id,1,8,'hard');
  const keep=e=>e.date<from || e.day===partial.day;
  const saved=all(sql,id).filter(keep);
  const dates=sql.prepare('SELECT id,date,week_number FROM plan_days ORDER BY date').all();
  const {wodMinutes}=load('../src/core/benchmarkPlan');
  await state().changeUpcoming({equipment:[],sessionDuration:30},from);
  assert.deepEqual(sql.prepare('SELECT id,date,week_number FROM plan_days ORDER BY date').all(),dates);
  assert.deepEqual(all(sql,id).filter(keep),saved);
  const remaining=all(sql,id).filter(e=>!keep(e));
  assert(remaining.length>100);
  assert(!remaining.some(e=>/barbell|dumbbell|machine|cable|kb_|db_|bench_press|pull_ups|box_|jump_rope|band_|wall_balls/.test(e.exercise_id)));
  for (const day of Object.values(Object.groupBy(remaining,e=>e.day))) {
    const minutes=[...new Map(day.map(e=>[e.plan_block_id,wodMinutes(e.time_cap)])).values()].reduce((a,b)=>a+b,0);
    assert(minutes>0 && minutes<=30);
  }
  assert.equal(JSON.parse(storage.get('userProfile')).sessionDuration,30);
  assert.equal((await data.getUserEquipment()).length,0);
  await state().changeUpcoming({equipment:base().equipment,sessionDuration:75},addDays(from,14));
  assert(all(sql,id).some(e=>e.week>5 && /bench_press|barbell|dumbbell/.test(e.exercise_id)));
  assert.deepEqual(all(sql,id).filter(keep),saved);
  assert.equal(state().currentPlanId,id);
  assert.equal(state().planEndDate,plan.eventDate);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM plan_blocks WHERE plan_day_id NOT IN (SELECT id FROM plan_days)').get().n,0);
  await state().generateNewPlan(base({planStartDate:addDays(from,21)}));
  assert(sql.prepare('SELECT snapshot FROM workout_history').all().some(r=>JSON.parse(r.snapshot).effort.some(e=>e.rpe===8)));
}));
check('Missed 1–6 weeks, return loads ease in without repeating the ramp',async()=>{
  for(let missed=1;missed<=6;missed++) await isolated(async({sql,state})=>{
    const plan=await state().generateNewPlan(base({planWeeks:16}));
    const id=plan.planId,from=addDays(monday,(missed+1)*7);
    const filter=e=>e.block==='MAIN LIFTS' && parseFloat(e.weight)>5;
    const original=all(sql,id).filter(filter);
    const first=original.find(e=>e.week===1);
    await state().loadWorkoutForDate(first.date);
    assert(await state().saveSets(first.id,[{weight:String(parseFloat(first.weight)),reps:'2'}]));
    assert(await state().toggleExercise(first.id,false));
    await state().changeUpcoming({returnWeeks:missed},from);
    const updated=all(sql,id).filter(filter);
    const ramp=Math.ceil(missed/2);
    const eased=updated.filter(e=>e.date>=from && e.date<addDays(from,7*ramp));
    assert(eased.length && eased.every(e=>e.focus.startsWith('RETURN') || e.title.includes('DELOAD')));
    assert(eased.every(e=>parseInt(e.sets)<=2));
    assert(eased.some(e=>parseFloat(e.weight)<parseFloat(original.find(o=>o.date===e.date && o.exercise_id===e.exercise_id)?.weight)));
    assert(!updated.some(e=>e.date>=addDays(from,7*ramp) && e.focus.startsWith('RETURN')));
    assert(updated.filter(e=>e.date>=from && e.exercise_id===first.exercise_id).every(e=>parseFloat(e.weight)<=parseFloat(first.weight)));
  });
});
check('Pause an ongoing plan over DST, preserve log, extend without duplicates',()=>isolated(async({state,data,sql,load})=>{
  const date=String(Number(monday.slice(0,4))+1)+'-03-01';
  const start=addDays(date,(7-weekday(date))%7);
  const plan=await state().generateNewPlan(base({planStartDate:start,planWeeks:0}));
  const id=plan.planId;
  const original=await data.getPlanOverview(id);
  await data.completeDay(original[0].id);
  const before=snapshot(sql);
  await assert.rejects(state().changeUpcoming({pauseWeeks:2},start),/logged/);
  assert.deepEqual(snapshot(sql),before);
  const from=addDays(start,7);
  const {meta,resume}=await state().changeUpcoming({pauseWeeks:2},from);
  assert.equal(resume,addDays(from,14));
  assert.equal(meta.eventDate,addDays(plan.eventDate,14));
  await state().changeUpcoming({returnWeeks:2},resume);
  assert(all(sql,id).some(e=>e.date===resume && e.focus.startsWith('RETURN')));
  const dates=await data.getPlanOverview(id);
  dates.forEach((d,i)=>{
    assert.equal(d.id,original[i].id);
    assert.equal(d.date,addDays(original[i].date,i<7?0:14));
    assert.equal(weekday(d.date),weekday(original[i].date));
  });
  const real=Date.now;
  try {
    Date.now=()=>new Date(addDays(meta.eventDate,-12)+'T12:00:00').getTime();
    await state().loadPlanMeta();
  } finally {Date.now=real;}
  assert.equal(state().totalWeeks,24);
  const expanded=await data.getPlanOverview(id);
  assert.equal(new Set(expanded.map(d=>d.date)).size,168);
  assert.equal(expanded[84].date,meta.eventDate);
  await state().changeUpcoming({sessionDuration:30},addDays(meta.eventDate,-7));
  assert.equal((await data.getPlanOverview(id)).length,168);
  const {localDay}=load('../src/core/planDates');
  for (const stamp of ['2027-03-14T00:15:00','2027-11-07T23:45:00']) assert.equal(localDay(new Date(stamp)),stamp.slice(0,10));
}));
check('Travel across midnight changes Today, keeps an open draft and preserves saved dates',()=>isolated(async({state,data,sql,load})=>{
  const {localDay}=load('../src/core/planDates');
  // On Windows removing TZ leaves Node on the last simulated zone.
  const zone=process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone;
  try {
    const instant=new Date('2027-11-07T05:30:00Z');
    for (const [tz,day] of [['America/Los_Angeles','2027-11-06'],['America/New_York','2027-11-07'],['Asia/Tokyo','2027-11-07']]) {
      process.env.TZ=tz;
      assert.equal(localDay(instant),day);
      assert.equal(addDays(day,7),addDays(addDays(day,1),6));
    }
  } finally { process.env.TZ=zone; }
  const start=localDay();
  const plan=await state().generateNewPlan(base({planStartDate:start}));
  const dates=await data.getPlanOverview(plan.planId);
  const tomorrow=addDays(start,1);
  await state().refreshCalendarDay(tomorrow);
  assert.equal(state().selectedDate,tomorrow);
  await state().refreshCalendarDay(start);
  assert.equal(state().selectedDate,start);
  const first=all(sql,plan.planId).find(e=>e.date===start && e.block==='MAIN LIFTS');
  assert(await state().saveNotes(first.id,'continue this session'));
  await state().refreshCalendarDay(tomorrow);
  assert.equal(state().selectedDate,start);
  assert.deepEqual((await data.getPlanOverview(plan.planId)).map(d=>d.date),dates.map(d=>d.date));
}));

check('Active injury, invalid count, race pause, failed write all leave the active plan intact',()=>isolated(async({state,data,sql,storage})=>{
  const p=base({hasRaceDate:true,eventDate:addDays(monday,84),planWeeks:null});
  await state().generateNewPlan(p);
  const before=snapshot(sql),prefs=storage.get('userProfile');
  await assert.rejects(state().changeUpcoming({pauseWeeks:1},monday),/race/);
  const error=console.error;
  const messages=[];
  try {
    console.error=(...args)=>messages.push(args.join(' '));
    await assert.rejects(state().generateNewPlan(base({workoutStyles:['custom'],wodDaysPerWeek:5})),/WOD count/);
    await data.saveInjury('knee','moderate','fixture');
    await assert.rejects(state().generateNewPlan(base()),/injury/);
  } finally {console.error=error;}
  assert(messages.every(m=>/WOD count|active injury/.test(m)));
  await assert.rejects(state().changeUpcoming({equipment:[]},monday),/injury/);
  await data.recoverInjury((await data.getActiveInjuries())[0].id);
  sql.exec("CREATE TRIGGER abort_write BEFORE UPDATE OF plan_day_id ON plan_blocks BEGIN SELECT RAISE(ABORT,'fixture abort'); END");
  await assert.rejects(state().changeUpcoming({sessionDuration:30},monday),/fixture abort/);
  assert.deepEqual(snapshot(sql),before);
  assert.equal(storage.get('userProfile'),prefs);
}));

check('Standalone WOD score, bodyweight work and note-only draft survive plan changes',()=>isolated(async({data,state,sql})=>{
  const p=base({workoutStyles:['crossfit'],planWeeks:3});
  const plan=await state().generateNewPlan(p);
  const first=all(sql,plan.planId).find(e=>e.is_amrap);
  await data.saveAmrapRounds(first.plan_block_id,5,300);
  await data.completeDay(first.day);
  assert.match((await data.getWorkoutLog())[0].scores[0],/5 rounds.*300 s/);
  const second=await state().generateNewPlan(base({planStartDate:addDays(monday,7),workoutStyles:['bodyweight'],planWeeks:3}));
  const work=all(sql,second.planId).filter(e=>e.block==='MAIN LIFTS');
  const lift=work[0],draft=work.find(e=>e.date!==lift.date);
  await state().loadWorkoutForDate(lift.date);
  await state().saveSets(lift.id,[{weight:'',reps:'5'}]);
  await state().toggleExercise(lift.id,false);
  await data.completeDay(lift.day);
  await state().loadWorkoutForDate(draft.date);
  assert(await state().saveNotes(draft.id,'Only a note'));
  for (const archived of [false,true]) {
    if (archived) await state().generateNewPlan(base({planStartDate:addDays(monday,14)}));
    const history=await data.getWorkoutLog();
    assert.equal(history.length,3);
    assert(history[0].partial && history[0].exercises.some(e=>e.notes==='Only a note'));
    assert.equal(history[1].exercises[0].actual_reps,'5');
    assert.match(history[2].scores[0],/5 rounds.*300 s/);
    assert.equal(!!history[0].archived,archived);
  }
}));

check('Calendar-aware recovery handles Sunday to Monday, rest gaps and constrained splits',()=>isolated(async({load,sql,state})=>{
  const {orderForRecovery}=load('../src/core/weeklyRecovery');
  const day=(...primary_patterns)=>({primary_patterns});
  const split=[day('squat'),day('horizontal_push'),day('vertical_pull'),day('hinge')];
  const restGap=[0,2,4,5];
  assert.deepEqual(orderForRecovery(split,restGap),split);
  const conflict=orderForRecovery(split,[0,2,4,6]);
  const lower=d=>d.primary_patterns.some(p=>['squat','hinge'].includes(p));
  assert(!(lower(conflict[0]) && lower(conflict.at(-1))));
  assert(!lower(orderForRecovery(split,restGap,0)[0]));
  const catalog=load('../src/core/trainingCatalog').trainingCatalog;
  const plan=await state().generateNewPlan(base({trainingDays:[0,1,3,4,6],trainingDaysPerWeek:5,planWeeks:8}));
  const main=all(sql,plan.planId).filter(e=>e.block==='MAIN LIFTS');
  const days=Object.groupBy(main,e=>e.date);
  assert(Object.keys(days).length>=35);
  for(const [date,items] of Object.entries(days)){
    const next=days[addDays(date,1)];
    if (!next) continue;
    const groups=rows=>new Set(rows.map(e=>catalog[e.exercise_id].pattern).map(p=>/squat|hinge/.test(p)?'lower':/push/.test(p)?'push':/pull/.test(p)?'pull':null).filter(Boolean));
    assert(![...groups(items)].some(g=>groups(next).has(g)),'Consecutive main lift groups on '+date);
  }
  assert(new Set(Object.values(days).map(day=>day.map(e=>e.exercise_id).join(','))).size>=4);
}));

check('Charlie respects opt-out, bodyweight and injury reported after a preview',()=>isolated(async({state,sql,load,data})=>{
  const p=base({workoutStyles:['hybrid'],additionalNotes:'Please avoid WODs.'});
  const result=await state().generateNewPlan(p);
  const item=all(sql,result.planId).find(e=>e.block==='MAIN LIFTS' && parseFloat(e.weight)>10);
  const day=await data.getWorkoutForDate(item.date,result.planId);
  const engine=load('../src/core/sessionEngine');
  const input={profile:p,day,today:item.date,request:{kind:'wod'}};
  assert.equal(engine.sessionGate(input).code,'no_wods');
  assert.deepEqual(engine.generateWorkoutCandidates(input),[]);
  const options=engine.generateWorkoutCandidates({...input,request:{}});
  assert(options.length && options.every(o=>!o.blocks.some(b=>b.timed)));
  const athlete=engine.getAthleteProfile({...p,workoutStyles:['bodyweight']},{});
  assert(!athlete.allowed.has('bench_press') && !athlete.allowed.has('db_row'));
  const coach=load('../src/core/coachHarness');
  const ctx={today:item.date,workout:day,profile:p};
  const action={type:'adjustWeight',planExerciseId:item.id,newWeight:parseFloat(item.weight)-5};
  assert(coach.validAction(action,ctx));
  await data.saveInjury('shoulder','moderate','fixture');
  const before=snapshot(sql);
  await assert.rejects(coach.commitChoice([action],ctx,'fixture'),/injury/);
  assert.deepEqual(snapshot(sql),before);
}));

async function main(){
  for(const [name,fn] of tests) {
    try {await fn();log('PASS',name);}
    catch(e){process.exitCode=1;log('FAIL',name,String(e.stack).slice(0,650));}
  }
  assert.equal(network(),0);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
