// Replay a previously generated plan that contains a ring skill the athlete
// cannot perform. No device, account or network access.
const {assert,load,start,storage,sql,state,day,work,chat,workout,text,fixtures,db}=require('./drive.cjs');
const {getAthleteProfile}=load('../src/core/sessionEngine');
const {startingDose,capacity}=load('../src/core/fitnessAssessment');
const fixture=require('./morgan.json');
const profile={...fixture,workoutStyle:'hybrid',workoutStyles:['hybrid'],
  equipment:['rings','bands','pull_up_bar','machines','dumbbells']};
const saveProfile=p=>storage.set('userProfile',JSON.stringify(p));
const pass=message=>process.stdout.write('PASS '+message+'\n');
const prompt='Today’s main lift has muscle ups but there’s not a chance I can do a muscle ups';
const failed='I couldn’t match that to an available change. Which exercise should I adjust?';
const check=(r,id)=>{
  assert(!r.content.includes('Which exercise'),r.content);
  const choice=r.options?.find(o=>o.recommended);
  assert.equal(choice?.actions[0].newExerciseId,id,r.content);
  assert.equal(choice.actions[0].dose.sets,'2x6');
  assert(r.options.some(o=>o.label==='Let Charlie decide'));
  assert(r.options.some(o=>o.label==='Keep my workout'));
};
(async()=>{
  for (const experience of ['beginner','intermediate','advanced','elite']) {
    for (const pull of ['none','few','many']) {
      const p={...profile,experience,assessment:{...profile.assessment,pull}};
      assert(!getAthleteProfile(p,{}).allowed.has('muscle_ups'));
    }
  }
  const ready={...profile,experience:'advanced',assessment:{...profile.assessment,pull:'many',muscleUps:'yes'}};
  assert(getAthleteProfile(ready,{}).allowed.has('muscle_ups'));
  assert(!getAthleteProfile(ready,{gear:['pull_up_bar']}).allowed.has('muscle_ups'));
  assert(!getAthleteProfile({...ready,exclusions:['muscle_ups']},{}).allowed.has('muscle_ups'));
  assert.deepEqual(startingDose('muscle_ups',capacity(ready),1,4,12),{sets:2,reps:1});
  pass('Ring skills require explicit ability, suitable equipment, no exclusion and a capped dose');

  await start();
  saveProfile(profile);
  const row=work()[0].id;
  sql.prepare("UPDATE plan_days SET title='ROW HARD' WHERE id=?").run(day().id);
  sql.prepare("UPDATE plan_exercises SET exercise_id='muscle_ups',sets='4x10',reps='10',weight='BW' WHERE id=?").run(row);
  await state().loadTodayWorkout();
  const original=day(),get=()=>db.getWorkoutForDate(original.date,original.plan_id);
  let c=await chat();
  const lighter={intent:'exercise',change:'lighter',row};
  for (const v of [lighter,{intent:'exercise',row:999999,change:'swap'},{intent:'clarify',reason:'exercise'},null]) {
    fixtures.push(v);
    check(await c.send(prompt),'band_assisted_pull_ups');
    assert.deepEqual(await get(),original);
  }
  const thread=c.sessionId;
  c.screen.close();
  await db.saveCoachMessage(thread,'user',prompt,null);
  await db.saveCoachMessage(thread,'assistant',failed,{version:1});
  c=await chat();
  fixtures.push(lighter);
  const fixed=await c.send('Muscle ups');
  check(fixed,'band_assisted_pull_ups');
  assert.deepEqual(await get(),original);
  c.screen.close();c=await chat();
  await c.tap(/^Let Charlie decide/);
  assert.equal(work()[0].exercise_id,'band_assisted_pull_ups');
  assert.equal(work()[0].sets,'2x6');
  assert.equal(work()[0].weight,'BW');
  assert.deepEqual(work().slice(1),original.blocks.filter(b=>!/warm|cool/i.test(b.name)).flatMap(b=>b.exercises).slice(1));
  await c.tap('UNDO');assert.deepEqual(await get(),original);
  pass('ROW HARD, wrong ID and lighter interpretation, exact repeated question after reopen, delegation, save and Undo');
  for (const [pull,count,expected] of [['none',/can’t do an unassisted/,null],
      [undefined,/don’t have a starting assessment/,null],['few',/1–4 unassisted/,'2x1'],['many',/5\+ unassisted/,'2x4']]) {
    saveProfile({...profile,assessment:{...profile.assessment,pull}});
    const offer=await c.send(prompt);
    check(offer,'band_assisted_pull_ups');
    const comparison=await c.send('whi assisted pullups and not regulat ones?');
    assert.match(comparison.content,count);
    assert.deepEqual(comparison.options,offer.options);
    const regular=comparison.options.find(o=>o.actions[0]?.newExerciseId==='pull_ups');
    assert.equal(regular?.actions[0].dose?.sets ?? null,expected);
    assert.deepEqual(await get(),original);
    if (expected) {
      assert(comparison.content.includes(expected.replace('x',' × ')));
      await c.tap(/^\d+\. Replace Muscle-Ups with Pull-Ups ·/);
      assert.equal(work()[0].exercise_id,'pull_ups');
      assert.equal(work()[0].sets,expected);
      await c.tap('UNDO');
      assert.deepEqual(await get(),original);
    } else assert.doesNotMatch(comparison.content,/choose Pull-Ups/);
  }
  saveProfile(profile);
  pass('Assisted vs regular pull-ups, unreported, zero, 1–4 and 5+ capacity, exact dose, save and Undo');
  const pending=await c.send(prompt);
  for (const [text,fixture,pattern] of [
    ['Compare 1 and 3',null,/1–4 unassisted/],
    ['What’s the tradeoff?',null,/takes some weight/],
    ['Which gives me more total reps, 1 or 3?',{intent:'compare',choices:[1,3]},/12 vs 2 total reps/],
    ['What equipment do I need for each?',{intent:'answer',message:'Ask me again.'},/pull-up bar/],
    ['Why not the regular ones?',{intent:'followup',choice:'explain'},/1–4 unassisted/],
    ['How do the second and third options differ?',{intent:'compare',choices:[2,3]},/2\. Lat Pulldown/],
    ['I mean, if I did those strict, how would that be different?',{intent:'compare',against:'standard'},/2 × 1/]
  ]) {
    fixtures.push(fixture);
    const result=await c.send(text);
    assert.equal(result.diagnostic.intent,'compare',text);
    assert.match(result.content,pattern);
    assert.deepEqual(result.options,pending.options);
    assert.deepEqual(await get(),original);
  }
  await c.send('Go with option three.');
  assert.equal(work()[0].exercise_id,'pull_ups');
  await c.tap('UNDO');assert.deepEqual(await get(),original);
  pass('Seven ways to compare, including wrong and missing interpretations, preserve buttons until an explicit selection');
  for (const variant of ['I can’t do a muscle-up','Muscleups are too advanced','No way I can do muscle ups','Muscle ups']) {
    check(await c.send(variant),'band_assisted_pull_ups');
  }
  fixtures.push(lighter);
  check(await c.send('Make muscle-ups easier'),'band_assisted_pull_ups');
  const {requestedSwap}=load('../src/core/coachChanges');
  const availability={blocked:new Set(),limits:{}};
  const bench=work().find(e=>e.exercise_id==='bench_press');
  assert.equal(requestedSwap({workout:original},'I can’t do Bench Press at 135 lb',availability,{...lighter,row:bench.id}),undefined);
  for (const flags of [{is_amrap:1},{name:'BENCHMARK · protected'}]) {
    const blocked=structuredClone(original);
    Object.assign(blocked.blocks.find(b=>b.exercises.some(e=>e.id===row)),flags);
    assert.match(requestedSwap({workout:blocked},prompt,availability,lighter).message,/Nothing changed/);
  }
  pass('Bodyweight difficulty, explicit numeric load, benchmark and timed block guards');
  saveProfile({...profile,equipment:['machines']});
  check(await c.send(prompt),'lat_pulldown');
  saveProfile({...profile,equipment:['rings']});
  const reduced=await c.send(prompt);
  assert.equal(reduced.options[0].actions[0].newExerciseId,'pull_ups');
  assert.equal(reduced.options[0].actions[0].dose.sets,'2x1');
  saveProfile({...profile,equipment:['rings'],assessment:{...profile.assessment,pull:'none'}});
  assert.equal((await c.send(prompt)).options[0].actions[0].type,'removeExercise');
  pass('Machine pulldown, pull-up ability cap and no unassisted option when the athlete reports zero');
  saveProfile({...profile,equipment:['dumbbells']});
  check(await c.send(prompt),'db_row');
  await c.tap(/^Let Charlie decide/);
  assert.equal(work()[0].weight,'Choose load');
  assert.equal(work()[0].exercise_id,'db_row');
  await c.tap('UNDO');assert.deepEqual(await get(),original);
  saveProfile({...profile,equipment:[]});
  const skip=await c.send(prompt);
  assert.equal(skip.options[0]?.actions[0].type,'removeExercise',skip.content);
  await c.tap(/^Let Charlie decide/);
  assert.equal(work()[0].actual_reps,'SKIP');
  const view=await workout();
  assert(text(view.tree).includes('Skipped today'));view.close();
  await c.tap('UNDO');assert.deepEqual(await get(),original);
  pass('Singular, plural and hyphenated names, dumbbell fallback and visible skip when no gear fits');

  saveProfile(profile);
  await state().saveSets(row,[{weight:'BW',reps:'1'}]);
  const started=await get();
  const locked=await c.send(prompt);
  assert.match(locked.content,/already logged/);
  assert.equal(locked.options.length,0);
  assert.deepEqual(await get(),started);
  const pain=await c.send('I can’t do muscle ups because my shoulder hurts');
  assert.equal(pain.options.length,0);
  assert.match(pain.content,/injury|pain/);
  pass('Partial sets and injury concerns take priority over movement substitutions');
  c.screen.close();
  const {generateAIPlan}=load('../src/core/aiPlanGenerator');
  for (const pull of ['none','few','many']) {
    const athlete={...profile,equipment:[...fixture.equipment,'rings','bands'],assessment:{...profile.assessment,pull},
      workoutStyles:['hybrid','crossfit'],sessionDuration:60,planWeeks:12,additionalNotes:''};
    saveProfile(athlete);
    const plan=await generateAIPlan(athlete);
    const {days,skills}=sql.prepare(`SELECT COUNT(DISTINCT d.id) days,
      SUM(CASE WHEN e.exercise_id='muscle_ups' THEN 1 ELSE 0 END) skills
      FROM plan_days d JOIN plan_blocks b ON b.plan_day_id=d.id JOIN plan_exercises e ON e.plan_block_id=b.id
      WHERE d.plan_id=?`).get(plan.planId);
    assert.equal(days,36);
    assert.equal(skills,0);
  }
  pass('Three 12-week hybrid plans with rings, 108 scheduled sessions and no unconfirmed muscle-ups');
})().catch(e=>{console.error(e);process.exitCode=1});
