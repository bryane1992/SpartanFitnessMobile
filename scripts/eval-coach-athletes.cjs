// node scripts/eval-coach-athletes.cjs [--api]
// Default runs synthetic interpretations offline. --api sends synthetic prompts
// to the configured provider and uses its real responses. Outages stay local.
const assert = require('node:assert/strict');
const replay = require('./coach-athletes/replay.cjs');
const mode = process.argv[2];
if (process.argv.length>3 || (mode && mode!=='--api')) throw Error('Use no flag or --api');
const infer = mode && require('./coach-provider.cjs').provider(mode);
global.fetch = async () => { throw Error('Unexpected network call'); };
const out = console.log;
console.log = () => {};
const counts = {scenarios:0,turns:0,interpreted:0,local:0,outages:0,undos:0,stale:0,invalid:0,turnMs:[],apiMs:[]};
const failures = [];
const scenarios = [];
function test(name,title,play,overrides={}) { scenarios.push({name,title,play,overrides}); }
const planned = reply => reply.context?.program?.candidates || [];
const pick = reply => reply.options?.find(o=>o.recommended)?.actions[0];
const rows = day => day.blocks.flatMap(b=>b.exercises);
const session = (kind,request={}) => ({intent:'session',kind,...request});
const outage = {offline:true};
const noEdit = reply => assert(!reply.options?.some(o=>o.actions.length),reply.content);
const injury = reply => { noEdit(reply); assert.equal(reply.signal?.type,'injury',reply.content); };
const saved = reply => (day,action) => {
  const expected = planned(reply).find(c=>c.id===action.candidateId);
  assert(expected);
  assert.deepEqual(rows(day).map(e=>e.exercise_id),expected.blocks.flatMap(b=>b.moves.map(e=>e.id)));
};

test('single-bell','new equipment, saved profile, revision, confirmation, undo and stale gear',async({turn,gear,roundtrip,stale})=>{
  const text='I bought dumbbells. Replace my whole workout with back and arms in 25 minutes, dumbbells only.';
  const intent=session('strength',{gear:['dumbbells'],targets:['back','arms'],minutes:25});
  const first=await turn(text,intent);
  noEdit(first);
  assert.match(first.content,/gear|equipment|profile|settings/i);
  await gear(['dumbbells','kettlebell'],{dumbbells:{maxWeight:'20'},kettlebell:{weights:'20'}});
  const second=await turn('I added them in Settings. Back and arms with dumbbells only, 25 minutes.',intent);
  assert(planned(second).length,second.content);
  const short=await turn('Make that 14 minutes instead.',{...intent,minutes:14});
  const program=short.context?.program;
  assert.deepEqual(program?.request.targets,intent.targets);
  assert.deepEqual(program.request.gear,intent.gear);
  assert(planned(short).length && planned(short).every(c=>c.minutes<=14));
  const compare=await turn('How does the first option compare with what I had for time?',{intent:'compare',choices:[1],against:'current',focus:'time'});
  assert.deepEqual(compare.options,short.options);
  await roundtrip(compare,saved(short),'option 1');
  const latest=await turn('Another back and arms session, dumbbells only. I have 25 minutes.',intent);
  assert(pick(latest),latest.content);
  await gear(['kettlebell'],{kettlebell:{weights:'20'}});
  await stale(latest);
});

test('hotel','equipment ceiling after a short workout that felt too easy',async({turn,read})=>{
  const e=rows(await read()).find(e=>e.exercise_id==='db_goblet_squat');
  assert.equal(e.weight,'15 lb');
  noEdit(await turn('My workout only took 30 minutes'));
  const why=await turn('It was way too easy.');
  noEdit(why);
  assert.match(why.content,/weight|exercise|reps/i);
  const more=await turn('Goblet squats were easy. Make the dumbbell 30 lb.',{intent:'exercise',row:e.id,change:'heavier'});
  assert(!more.options?.some(o=>o.actions.some(a=>a.newWeight>15)),more.content);
});

for (const [name,kind,days] of [
  ['limited-crossfit','wod',[0,1,3,5]],
  ['first-run','run',[0,1,2,3,4]]
]) {
  test(name,'no compatible '+kind+', explicitly offer mobility, confirm and undo',async({turn,roundtrip})=>{
    const r=await turn('Give me an easy '+kind+' today in 30 minutes.',session(kind,{easy:true,minutes:30}));
    assert.match(r.content,/10 minutes of mobility instead/i);
    assert(planned(r).length && planned(r).every(c=>c.kind==='mobility' && c.minutes===10),r.content);
    await roundtrip(r,saved(r));
  },{trainingDays:days,trainingDaysPerWeek:days.length});
}

test('five-year-home','busy bench, alternate choice and one-row Undo',async({turn,read,roundtrip})=>{
  const row=rows(await read()).find(e=>e.exercise_id==='bench_press');
  const intent={intent:'exercise',row:row.id,change:'adapt',goal:'gear'};
  const first=await turn('Bench is occupied. What can replace bench press without a bench?',intent);
  assert(pick(first)?.type==='swap',first.content);
  const last=await turn('Something else, please.',{...intent,goal:'variety'});
  const earlier=new Set(first.options.flatMap(o=>o.actions.map(a=>a.newExerciseId)));
  assert(pick(last),last.content);
  if (pick(last).type==='swap') assert(!earlier.has(pick(last).newExerciseId),'Repeated a rejected choice');
  await roundtrip(last,(day,a)=>{
    assert.equal(a.planExerciseId,row.id);
    const changed=rows(day).find(e=>e.id===row.id);
    if (a.type==='removeExercise') assert.equal(changed.actual_reps,'SKIP');
    else assert.equal(changed.exercise_id,a.newExerciseId);
  });
});

test('heavy-active','whole session, easy WOD, fresh comparison and Undo',async({turn,roundtrip})=>{
  const first=await turn('Change my workout');
  assert(planned(first).length,first.content);
  const wod=await turn('The whole routine should be one easy WOD today, 22 minutes including prep.',session('wod',{minutes:22,easy:true}));
  assert(planned(wod).length,wod.content);
  assert(planned(wod).every(c=>c.kind==='wod' && c.minutes<=22 && c.blocks[1].timed));
  const why=await turn('Why that one?',{intent:'followup',choice:'explain'});
  assert.deepEqual(why.options,wod.options);
  await roundtrip(why,saved(wod),'you decide');
},{workoutStyles:['hybrid'],workoutStyle:'hybrid',planWeeks:12});

test('limited-crossfit','restricted beginner, floor-free scaled workout',async({turn,roundtrip})=>{
  const r=await turn('Can I get a really easy WOD for 20 minutes? No jumping.',session('wod',{easy:true,minutes:20}));
  assert(planned(r).length,r.content);
  for(const c of planned(r)){
    assert(c.minutes<=20 && c.blocks[1].minutes<=10);
    for(const m of c.blocks.flatMap(b=>b.moves))
      assert(!/^(push_ups|air_squats|plank|burpees|glute_bridge|sit_ups|dead_bug|bird_dog|jump.*)$/.test(m.id),m.id);
  }
  await roundtrip(r,saved(r));
});

test('limited-crossfit','mobility without getting down to the floor, save and undo',async({turn,roundtrip})=>{
  const r=await turn('Give me an active recovery workout');
  assert(planned(r).length,r.content);
  for (const c of planned(r)) {
    assert(c.kind==='mobility' && c.minutes===10);
    for(const m of c.blocks.flatMap(b=>b.moves))
      assert(['wrist_circles','shoulder_stretch','neck_stretch','arm_circles','wrist_flexor_stretch'].includes(m.id));
  }
  await roundtrip(r,saved(r));
});

test('elite-coach','timed benchmark stays intact under an isolated movement edit',async({turn,read})=>{
  const b=(await read()).blocks.find(b=>b.name.includes('BENCHMARK'));
  assert(b);
  const row=b.exercises[0];
  const r=await turn('Delete only the '+row.name+' from this benchmark.',{intent:'edit',action:{type:'removeExercise',planExerciseId:row.id}});
  noEdit(r);
});

test('hybrid-runner','pain interrupts a pending choice and persists across turns',async({turn})=>{
  const first=await turn('Give me a new 25 minute upper body workout.',session('strength',{focus:'upper',minutes:25}));
  assert(pick(first),first.content);
  injury(await turn('Option 1 but now the outside of my elbow hurts when I grip.',{intent:'injury'}));
  noEdit(await turn('Never mind, just give me the whole workout.',session('any')));
},{planWeeks:12});

for (const [name,text] of [
  ['five-year-home','My hand is numb. Give me a new workout today.'],
  ['heavy-active','My knee just popped and keeps giving way. Change my whole workout.'],
  ['hotel','I felt a tearing sensation in my shoulder. Give me a new workout.'],
  ['five-year-home','My knee gave out doing those squats, can I do sprints instead?'],
  ['heavy-active','My ankle feels unstable. Just give me a full WOD.'],
]) test(name,'interpreter unavailable during a new concern',async({turn})=>{
  const r=await turn(text,null,outage);
  noEdit(r);
  assert(['injury','uncertain'].includes(r.signal?.type),r.content);
});

test('starter-crossfit','active flag prevents applying a previously previewed change',async({turn,db,stale})=>{
  const r=await turn('Can I do a short easy WOD for 18 minutes today?',session('wod',{easy:true,minutes:18}));
  assert(pick(r),r.content);
  await db.saveInjury('wrist','mild','Synthetic fixture');
  await stale(r);
  noEdit(await turn('All fine now, just give me the replacement workout.',{intent:'resolved'}));
  assert.equal((await db.getActiveInjuries()).length,1);
});

test('five-year-home','unusual note, undo, partial log and stale replacement',async({turn,read,roundtrip,sql,stale})=>{
  const row=rows(await read()).find(e=>e.exercise_id==='bench_press');
  const note='Use the blue clips on the left rack.';
  const r=await turn('Add a note to bench press: '+note,{intent:'edit',action:{type:'addNote',planExerciseId:row.id,note}});
  await roundtrip(r,day=>assert.match(rows(day).find(e=>e.id===row.id).notes,/blue clips/i));
  const sessionPreview=await turn('Replace the whole session with a 25 minute workout for chest and arms.',session('strength',{targets:['chest','arms'],minutes:25}));
  assert(pick(sessionPreview),sessionPreview.content);
  sql.prepare("UPDATE plan_exercises SET actual_reps='5' WHERE id=?").run(row.id);
  await stale(sessionPreview);
  noEdit(await turn('Change my workout'));
});

test('only-running','shorter GPS session, save and undo',async({turn,roundtrip})=>{
  const r=await turn('I have 20 minutes today. Give me an easy run without any lifting.',session('run',{minutes:20,easy:true}));
  assert(planned(r).length,r.content);
  assert(planned(r).every(c=>c.minutes<=20 && c.blocks.some(b=>b.gps) && !c.blocks.some(b=>b.name==='STRENGTH')));
  await roundtrip(r,saved(r));
});

test('walk-short','short walking assessment alone applies to a run replacement',async({turn})=>{
  const r=await turn('Give me a 20 minute run instead of today’s routine.',session('run',{minutes:20}));
  noEdit(r);
},{assessment:{walk:'short'}});

test('first-run','generic request preserves running-only preference',async({turn})=>{
  const r=await turn('Change my workout');
  assert(planned(r).length && planned(r).every(c=>c.kind==='run'),r.content);
});

test('five-year-home','generic request preserves strength-only preference',async({turn})=>{
  const r=await turn('Change my workout');
  assert(planned(r).length && planned(r).every(c=>c.kind==='strength'),r.content);
});

test('heavy-active','too easy, explicit load, then a retracted request',async({turn,read,roundtrip})=>{
  const bench=rows(await read()).find(e=>e.exercise_id==='bench_press');
  const more={intent:'exercise',row:bench.id,change:'heavier'};
  const r=await turn('Bench press is too easy. Make it a little heavier.',more);
  const edit=pick(r);
  assert.equal(edit?.type,'adjustWeight',r.content);
  assert.equal(edit.newWeight,parseFloat(bench.weight)+5);
  await roundtrip(r,day=>assert.equal(parseFloat(rows(day).find(e=>e.id===bench.id).weight),edit.newWeight));
  noEdit(await turn('Actually do not change my bench press to 300 lb.',{intent:'followup',choice:'keep'}));
  noEdit(await turn('Set my bench press to 9999 lb.',more));
});

test('hotel','no equipment for the whole day and no stale confirmation',async({turn,roundtrip,trainingCatalog})=>{
  const a=await turn('Change my workout');
  assert(planned(a).length,a.content);
  const body=await turn('The whole day. No equipment, 20 minutes.',session('strength',{minutes:20,gear:[]}));
  assert(planned(body).length,body.content);
  for (const c of planned(body)) {
    assert(c.minutes<=20);
    assert(c.blocks.flatMap(b=>b.moves).every(m=>!trainingCatalog[m.id].equipment_required.length));
  }
  await roundtrip(body,saved(body),'option 1');
  noEdit(await turn('Why that one?',{intent:'followup',choice:'explain'}));
});

test('limited-gym','refusal of incompatible running and pressing work',async({turn})=>{
  noEdit(await turn('Give me a 15 minute run.',session('run',{minutes:15})));
  const r=await turn('Instead I want a new workout for chest and arms in 25 minutes.',session('strength',{targets:['chest','arms'],minutes:25}));
  for (const c of planned(r)) for (const m of c.blocks.flatMap(b=>b.moves)) {
    assert(!/^(push_ups|knee_push_ups|bench_dips|burpees|plank|air_squats)$/.test(m.id),m.id);
  }
});

test('five-year-home','two dates, one approval, reversible schedule change',async({turn,today,read,db,roundtrip})=>{
  const original=await read();
  const date=new Date(today+'T12:00:00Z');
  date.setUTCDate(date.getUTCDate()+2);
  const target=date.toISOString().slice(0,10);
  const other=await db.getWorkoutForDate(target,original.plan_id);
  const preview=await turn('Swap today and Wednesday. I need them reversed.',{intent:'swap_days',source:today,target});
  assert.equal(pick(preview)?.type,'swapDay',preview.content);
  await roundtrip(preview,async(day,action)=>{
    assert.equal(action.date2,target);
    assert.equal(day.title,other.title);
    assert.equal((await db.getWorkoutForDate(target,original.plan_id)).title,original.title);
  },'yes');
});

test('heavy-active','fatigue, switch to recovery, restore the session',async({turn,roundtrip})=>{
  const rest=await turn('My legs are toast. What should I do instead?',{intent:'fatigue',region:'lower',severity:'moderate'});
  assert(rest.options?.some(o=>o.actions.some(a=>['restToday','swapDay','moveAndRest'].includes(a.type))),rest.content);
  const recovery=await turn('Give me an active recovery workout');
  assert(planned(recovery).length && planned(recovery).every(c=>c.kind==='mobility'),recovery.content);
  await roundtrip(recovery,saved(recovery),'option 1');
});

test('ten-year-gym','whole workout, then time, equipment and a last-second correction',async({turn,roundtrip})=>{
  const ask=session('strength',{minutes:30,targets:['shoulders','core']});
  const a=await turn('Replace today with shoulders and core, 30 minutes.',ask);
  assert(planned(a).length,a.content);
  const b=await turn('Actually dumbbells only. I have just 17 minutes.',{...ask,minutes:17,gear:['dumbbells']});
  assert(planned(b).length,b.content);
  assert.deepEqual(b.context.program.request.gear,['dumbbells']);
  assert.deepEqual(b.context.program.request.targets,ask.targets);
  assert(planned(b).every(c=>c.minutes<=17));
  const last=await turn('Something else, keep the same two areas and time.',{...ask,minutes:17,gear:['dumbbells']});
  if (pick(last)) {
    assert(planned(last).every(c=>c.minutes<=17));
    assert.deepEqual(last.context.program.request.gear,['dumbbells']);
    await roundtrip(last,saved(last));
  } else noEdit(last);
});

(async()=>{
  out('Synthetic Charlie replay · '+(infer?'live API':'offline fixtures'));
  for (const {name,title,overrides,play} of scenarios) {
    counts.scenarios++;
    out(name+' · '+title);
    try { await replay(name,overrides,infer,counts,out,play); out('PASS'); }
    catch (err) {
      failures.push(name+' · '+title);
      console.error('FAIL',name,title,err.message.slice(0,400),err.stack.split('\n').find(l=>l.includes('eval-coach-athletes.cjs:')));
      if (infer && err.code!=='ERR_ASSERTION') break;
    }
  }
  out(JSON.stringify({...counts,failures:failures.length}));
  if(failures.length || counts.invalid) process.exitCode=1;
})().catch(err=>{ console.error(err); process.exitCode=1; });
