// Reproduce a user requesting a whole-day replacement between two training days.
// Uses the real CoachChat, TodayWorkout, SQLite, and the scoped snapshot/Undo path.
const {start,day,state,sql,db,storage,chat,workout,text,fixtures,load,assert}=require('./drive.cjs');
const {generateWorkoutCandidates,getAthleteProfile,workoutRequest}=load('../src/core/sessionEngine');
const {muscleTargets}=load('../src/core/daySwaps');
const {trainingCatalog}=load('../src/core/trainingCatalog');
const {pacedWod}=load('../src/core/conditioning');
const profile={...require('./morgan.json'),sessionDuration:60,workoutStyle:'hybrid',workoutStyles:['hybrid']};
const message='Can I actually have a wod today? Nothing too hard but I have like thirty minutes';
const read=date=>db.getWorkoutForDate(date || day().date,day().plan_id);
const pass=s=>process.stdout.write('PASS '+s+'\n');

async function setup() {
  storage.set('userProfile',JSON.stringify(profile));
  const {id,plan_id}=day();
  sql.prepare("UPDATE plan_days SET title='LEG SIEGE',focus='legs' WHERE id=?").run(id);
  const lifts=['back_squat','deadlift','glute_bridge','calf_raise_bodyweight'];
  for (const [index,e] of day().blocks.filter(b=>!/warm|cool|prep/i.test(b.name)).flatMap(b=>b.exercises).entries())
    sql.prepare('UPDATE plan_exercises SET exercise_id=? WHERE id=?').run(lifts[index%lifts.length],e.id);
  const {addDays}=load('../src/core/planDates');
  const yesterday=addDays(day().date,-1);
  const prev=(await read(yesterday))?.id ?? await db.savePlanDay({planId:plan_id,date:yesterday,dayOfWeek:1,weekNumber:1,phase:'build',title:'PUSH',focus:'chest',color:'#aaa'});
  sql.prepare("UPDATE plan_days SET is_rest_day=0,title='PUSH',focus='chest' WHERE id=?").run(prev);
  const next=(await read(addDays(day().date,1))).id;
  sql.prepare("UPDATE plan_days SET is_rest_day=0,title='PULL',focus='back' WHERE id=?").run(next);
  for (const [planDayId,exerciseId] of [[prev,'bench_press'],[next,'barbell_row']]) {
    const planBlockId=await db.savePlanBlock({planDayId,sortOrder:0,name:'MAIN LIFTS',type:'STRENGTH',timeCap:null});
    const row=await db.savePlanExercise({planBlockId,exerciseId,sortOrder:0,sets:'2x6',reps:'6',weight:'60 lb',rest:null,notes:null});
    if (planDayId===prev) {
      sql.prepare("UPDATE plan_exercises SET is_completed=1,actual_reps='6,6',actual_weight='60' WHERE id=?").run(row);
      sql.prepare('UPDATE plan_days SET is_completed=1 WHERE id=?').run(prev);
    }
  }
  await state().loadTodayWorkout();
  return read();
}
function check(reply) {
  assert.match(reply.content,/replace LEG SIEGE with an easy 30-minute WOD/i);
  assert.match(reply.content,/3 min warm-up · 24 min of intervals · 3 min cooldown/);
  const {request,candidates}=reply.context.program;
  assert(request.easy && request.kind==='wod' && request.minutes===30);
  assert(candidates.length>=2);
  for (const candidate of candidates) {
    assert.equal(candidate.minutes,30);
    const [warm,wod,cool]=candidate.blocks;
    assert.equal(warm.name,'WARM-UP');
    assert.equal(cool.name,'COOLDOWN');
    assert.equal(wod.name,pacedWod);
    assert.equal(wod.minutes,24);
    assert(wod.timed && wod.moves.length>=2);
    assert(wod.moves.every(m=>m.weight==='BW' && trainingCatalog[m.id].impact==='low'));
  }
  assert(reply.options.find(o=>o.recommended).actions[0].type==='replaceSession');
  assert(reply.options.some(o=>o.label==='Let Charlie decide'));
  assert(reply.options.some(o=>o.label==='Keep my workout'));
}
async function main() {
  await start();
  const orig=await setup();
  const neighbors=()=>Promise.all(['2026-12-28','2026-12-30'].map(read));
  const before=await neighbors();
  let c=await chat();
  for (const [msg,intent] of [
    [message,null],
    // Parsed responses to this wording with the three-item example gym.
    [message,{intent:'session',kind:'wod',minutes:30,gear:['dumbbells','barbell','bench']}],
    [message,{intent:'session',kind:'wod',minutes:30,easy:true,gear:['dumbbells','barbell','bench']}],
    [message,{intent:'session',kind:'wod',minutes:30,easy:true}],
    ['Can I get an easy WOD today? I have half an hour.',{intent:'session',kind:'modified',minutes:30}],
    ['Swap today’s workout for a light WOD. 30 minutes.',{intent:'swap_days',source:orig.date}],
    ['Could we try a WOD, 30 mins, nothing intense?',{intent:'clarify',reason:'exercise'}],
    [message,{intent:'session',kind:'wod',minutes:60,easy:false}]
  ]) {
    fixtures.push(intent);
    const reply=await c.send(msg);
    check(reply);
    assert.deepEqual(await read(),orig);
  }
  c.screen.close();c=await chat();
  await c.tap(/^Let Charlie decide/);
  await state().loadTodayWorkout();
  const saved=await read();
  assert.equal(saved.focus,'wod');
  assert.equal(saved.blocks.length,3);
  assert.equal(saved.blocks[1].name,pacedWod);
  assert.equal(saved.blocks[1].time_cap,'24 min');
  assert(!muscleTargets(saved).has('push') && !muscleTargets(saved).has('pull'));
  assert.deepEqual(await neighbors(),before);
  const view=await workout();
  if (!view.items('WodTimer').length) await view.tap(/WOD · EASY EMOM/);
  const timer=view.items('WodTimer')[0].props;
  assert.equal(timer.timeCap,'24 min');
  assert.equal(timer.type,'EMOM');
  assert.equal(timer.recoveryMinute,false);
  assert.equal(timer.stations.length,2*saved.blocks[1].exercises.length);
  assert(timer.stations.every((s,i)=>i%2?s==='RECOVERY MINUTE':s.includes(saved.blocks[1].exercises[i/2].name)));
  assert.match(text(view.tree),/every other minute/);
  view.close();
  await c.tap('UNDO');
  assert.deepEqual(await read(),orig);
  assert.deepEqual(await neighbors(),before);
  pass('LEG SIEGE, eight requests, offline and incorrect model routes, preview, reopen, Today timer and full Undo');

  // Even malformed provider output must not expose the old WOD actions
  // if the athlete subsequently mentions pain.
  const offline=global.fetch;
  global.fetch=async()=>Response.json({content:[{text:'{invalid'}]});
  try {
    check(await c.send(message));
    global.fetch=async()=>Response.json({error:'Claude API error: provider unavailable'},{status:400});
    check(await c.send(message));
    global.fetch=async()=>Response.json({content:[{text:'{"intent":"clarify","reason":"symptoms"}\n\nExtra prose'}]});
    const blocked=await c.send('I have sharp shoulder pain. Can we just swap out muscle ups?');
    assert.equal(blocked.diagnostic.intent,'injury');
    assert.equal(blocked.options.length,0);
    assert.deepEqual(await read(),orig);
  } finally {global.fetch=offline;}
  pass('Malformed model replies and upstream billing errors allow the safe WOD preview and clear it on pain');

  const request=workoutRequest(message);
  const base={profile,day:orig,today:orig.date,request};
  const candidates=overrides=>generateWorkoutCandidates({...base,...overrides});
  const neighbor=(date,id)=>({date,blocks:[{name:'WORK',exercises:[{...trainingCatalog[id],exercise_id:id}]}]});
  const samples=[null,'bench_press','barbell_row','back_squat','dead_bug'];
  let checks=0;
  for (const yesterday of samples) for (const tomorrow of samples) for (const minutes of [12,20,25,30,45]) {
    const history=[yesterday && neighbor('2026-12-28',yesterday),tomorrow && neighbor('2026-12-30',tomorrow)].filter(Boolean);
    const excluded=new Set(history.flatMap(d=>[...muscleTargets(d)]));
    const req={...request,minutes,bodyweight:true};
    const allowed=getAthleteProfile(profile,req).allowed;
    const list=candidates({history,request:req});
    assert(list.length || excluded.has('core') && excluded.has('legs'));
    for (const session of list) {
      const b=session.blocks[1];
      assert(b.minutes%(b.moves.length*2)===0 && session.minutes<=minutes && session.minutes<=36);
      for (const m of b.moves) {
        assert(allowed.has(m.id));
        for (const group of muscleTargets(neighbor('',m.id))) assert(!excluded.has(group),m.id);
      }
    }
    checks++;
  }
  const full=neighbor('2026-12-30','back_squat');
  full.blocks[0].exercises.push(...neighbor('','bench_press').blocks[0].exercises,...neighbor('','barbell_row').blocks[0].exercises);
  const coreOnly=candidates({history:[full]});
  assert(coreOnly.length && coreOnly.every(s=>s.blocks[1].moves.every(m=>trainingCatalog[m.id].muscle_group==='core')));
  assert(candidates({history:[full],request:{...request,easy:false}}).length);
  for (const overrides of [{history:[full,neighbor('2026-12-28','dead_bug')]},{injuries:[{body_part:'knee'}]},
    {request:{...request,minutes:9}},{day:{...orig,is_completed:1}},{day:{...orig,blocks:[{name:'BENCHMARK · CINDY',exercises:[]}]}},
    {profile:{...profile,additionalNotes:'No WODs'}}]) assert.deepEqual(candidates(overrides),[]);
  pass(checks+' WOD schedule/time combinations, crowded week, benchmarks, injuries, completed work, preferences and time limits');
}
module.exports={message,setup,check};
if (require.main===module) main().catch(e=>{console.error(e);process.exitCode=1;});
