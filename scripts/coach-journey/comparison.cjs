// Real chat and SQLite, forced offline. Confirm that evidence can change
// the pick without changing the option numbers or authorizing an edit.
const runtime=require('./drive.cjs');
const {assert,start,sql,storage,chat,db,day,work,state,load}=runtime;
const {seed,restore}=require('./evidence.cjs');
const {validIntent}=load('../src/core/coachIntent');
const {generateWorkoutCandidates,workoutRequest}=load('../src/core/sessionEngine');
const {historyText}=load('../src/core/coachFollowup');
const profile=require('./morgan.json');
const pass=s=>process.stdout.write('PASS '+s+'\n');
const read=()=>db.getWorkoutForDate(day().date,day().plan_id);
(async()=>{
  await start();
  const request=workoutRequest('Just give me a WOD for today');
  const program=(p,r=request)=>generateWorkoutCandidates({day:day(),today:day().date,profile:p,request:r});
  assert(!program(profile).length);
  const hybrid={...profile,workoutStyles:['hybrid'],workoutStyle:'hybrid',equipment:['bands','rings','machines','pull_up_bar']};
  const novice={...hybrid,experience:'beginner',equipment:[]};
  const workouts=program(novice);
  assert(workouts.length && workouts.every(s=>s.blocks[1].type==='EMOM' && s.blocks[1].minutes<=10 &&
    s.blocks[1].minutes%s.blocks[1].moves.length===0));
  assert.equal(workoutRequest('I only have thirty minutes, give me a WOD').kind,'wod');
  assert.equal(workoutRequest('I only have forty-five minutes').minutes,45);
  assert.equal(workoutRequest('The workout took thirty minutes, give me a 40 minute WOD').minutes,40);
  assert(!validIntent({intent:'compare',objective:'invented'}));
  pass('Standalone WOD preferences, bodyweight beginner timer, new budget vs elapsed time and invalid objectives');

  storage.set('userProfile',JSON.stringify(hybrid));
  const row=work()[0].id;
  sql.prepare("UPDATE plan_exercises SET exercise_id='muscle_ups',sets='4x10',reps='10',weight='BW' WHERE id=?").run(row);
  await state().loadTodayWorkout();
  const original=await read();
  let c=await chat();
  const offer=await c.send('I can’t do muscle ups');
  const options=offer.options.slice(0,-2).map(o=>o.actions[0].newExerciseId);
  const compare=async(text,match)=>{
    const reply=await c.send(text);
    assert.equal(reply.diagnostic?.intent,'compare',text+' '+reply.content);
    assert.match(reply.content,match);
    assert.deepEqual(reply.options.slice(0,-2).map(o=>o.actions[0].newExerciseId),options);
    assert.deepEqual(reply.options.at(-2).actions,reply.options.find(o=>o.recommended).actions);
    assert.deepEqual(await read(),original);
    assert(!historyText(reply).includes('rep target'));
    return reply.options.find(o=>o.recommended).actions[0].newExerciseId;
  };
  await compare('Which is the better progression for me?',/don’t have a clear trend/);
  await compare('Which muscles does each target?',/vertical pull.*back.*biceps/);
  await compare('Which will I stick with?',/Work logged on 0 days/);
  await compare('Which best fits my endurance goals?',/repeated effort/);
  const ids=await seed(runtime);
  assert.equal(await compare('Which is better for tomorrow?',/Tomorrow includes Farmer Walk/),'band_assisted_pull_ups');
  pass('All five comparison priorities use the same verified choices, log evidence stays out of cloud history');

  restore(runtime);
  const update=sql.prepare('UPDATE plan_exercises SET actual_reps=? WHERE id=?');
  update.run('SKIP',ids[1]);
  update.run('4',ids[0]);
  await compare('Which is better based on my recent performance?',/don’t have a clear trend/);
  await compare('Which would I actually finish?',/skips on 1 day/);
  for (const id of ids) update.run('4,4',id);
  assert.equal(await compare('Which is better for strength?',/met the rep targets/),'pull_ups');
  c.screen.close();c=await chat();
  await c.tap(/^Let Charlie decide/);
  assert.equal(work().find(e=>e.id===row).exercise_id,'pull_ups');
  await c.tap('UNDO');
  assert.deepEqual(await read(),original);
  pass('Skips and partial logs cannot earn progression. Verified hits, fresh day and strength priority change the pick, save and Undo');

  await db.completeDay(day().id);
  await state().loadTodayWorkout();
  const completed=await read();
  const r=await c.send('My workout only took thirty minutes');
  assert.match(r.content,/30 min/);
  assert(!r.options.length);
  assert.match((await c.send('I did all my sets')).content,/covered the planned work/);
  assert.deepEqual(await read(),completed);
  pass('Reported time leaves a completed day intact');
})().catch(e=>{console.error(e);process.exitCode=1;});
