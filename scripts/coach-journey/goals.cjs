// Actual CoachChat handlers, synthetic installation, one stubbed interpretation
// per free-form turn. Validate all recommendations against the saved workout.
const {assert,load,start,storage,state,day,work,chat,fixtures,db,payloads}=require('./drive.cjs');
const pass=msg=>process.stdout.write('PASS '+msg+'\n');
const {validIntent}=load('../src/core/coachIntent');
const {compareOptions}=load('../src/core/coachComparison');
const {generateWorkoutCandidates}=load('../src/core/sessionEngine');
const catalog=load('../src/core/trainingCatalog').trainingCatalog;
const {commitChoice}=load('../src/core/coachHarness');
const {providerRequest,COACH_PLANNER,GOAL_PROMPT,PRIOR_GOAL_PROMPT,INTENT_PROMPT,CONSENT_VERSION}=load('../supabase/functions/_shared/aiPolicy');
const {intentPayload}=load('../src/data/coachApi');
const profile=require('./morgan.json');
const planned=r=>r.context?.program?.candidates || [];
const recommendation=r=>r.options?.find(o=>o.recommended)?.actions[0];
const read=()=>db.getWorkoutForDate(day().date,day().plan_id);

(async()=>{
  await start();
  const original=await read();
  const row=work().find(e=>e.exercise_id==='bench_press').id;
  let c=await chat();
  const turn=async(text,fixture)=>{
    const n=payloads.length;
    fixtures.push(fixture);
    const r=await c.send(text);
    assert.equal(payloads.length,n+1);
    assert.equal(fixtures.length,0);
    assert.deepEqual(await read(),original);
    return r;
  };
  const adapt={intent:'exercise',row,change:'adapt',goal:'variety',prefer:['invented_lift','back_squat','db_floor_press']};
  const session={intent:'session',kind:'strength',targets:['back','arms'],minutes:25,
    approaches:['alternate','balanced','compact']};
  const body={task:'coach',consentVersion:CONSENT_VERSION,messages:[{role:'user',content:'test'}]};
  assert.equal(providerRequest(body).system,INTENT_PROMPT);
  assert.equal(providerRequest(body,'unknown').system,INTENT_PROMPT);
  assert.equal(providerRequest(body,'goals-v1').system,PRIOR_GOAL_PROMPT);
  assert(!PRIOR_GOAL_PROMPT.includes('"intent":"compare"'));
  for (const scenario of require('../coach-comparisons.cjs')) assert(validIntent(scenario.expected));
  for (const bad of [{approve:true},{choices:[]},{choices:[1,1]},{choices:[0,1]},{choices:[1,2,3]},
      {choices:['2']},{choices:[1,2],against:'current'},{focus:'diagnosis'},{actions:[]},{row},{exerciseId:'pull_ups'}])
    assert(!validIntent({intent:'compare',...bad}));
  assert.equal(providerRequest(body,COACH_PLANNER).system,GOAL_PROMPT);
  assert.equal(providerRequest({...body,system:'anything'},COACH_PLANNER),null);
  assert.equal(intentPayload(body.messages,{profile,workout:original}).system,GOAL_PROMPT);
  for (const invalid of [{...adapt,approve:true},{...adapt,weight:500},{...adapt,row:'wrong'},
      {...adapt,prefer:['fewer_reps']},{...adapt,prefer:['pull_ups','pull_ups']},
      {...session,kind:'mobility'},{...session,targets:['anything']},{...session,targets:[]},
      {...session,approaches:['skip']},{...session,actions:[{type:'swap'}]}]) assert(!validIntent(invalid));
  pass('Versioned coach contract rejects approvals, invented tools, quantities, duplicate choices and malformed goals');
  let reply=await turn('I’m bored with that bench work. What could take its place?',adapt);
  assert(JSON.stringify(payloads.at(-1)).includes('db_floor_press'));
  assert(!JSON.stringify(payloads.at(-1)).includes(profile.additionalNotes));
  assert.equal(recommendation(reply)?.newExerciseId,'db_floor_press',reply.content);
  assert(!reply.content.includes('invented_lift'));
  const originalOptions=reply.options;
  const compare={intent:'compare',choices:[1,2]};
  const old=await compareOptions({workout:original,today:'2030-01-01'},reply,compare);
  assert.equal(old.options.length,0);
  const savedProfile=storage.get('userProfile');
  storage.set('userProfile',JSON.stringify({...profile,equipment:[]}));
  const stale=await turn('What’s the difference between these?',compare);
  assert.equal(stale.options.length,0);
  storage.set('userProfile',savedProfile);
  reply=await turn('I’m bored with that bench work. What could take its place?',adapt);
  reply=await turn('Which equipment does each option take?',{...compare,focus:'equipment'});
  assert.match(reply.content,/DB Floor Press/);
  assert.match(reply.content,/dumbbell/);
  assert.deepEqual(reply.options,originalOptions);
  reply=await turn('Compare with my original lift',{intent:'compare',against:'current'});
  assert.match(reply.content,/Scheduled · Bench Press/);
  assert.deepEqual(reply.options,originalOptions);
  reply=await turn('Compare 1 and 12',{intent:'compare',choices:[1,12]});
  assert.match(reply.content,/Which two options/);
  assert.deepEqual(reply.options,originalOptions);
  reply=await turn('Why that one?',null);
  assert.match(reply.content,/similar movement/);
  assert.deepEqual(reply.options,originalOptions);
  pass('Read-only equipment and scheduled comparisons reject stale workouts, unavailable equipment and invented buttons');
  const offered=reply.options.slice(0,-2).map(o=>o.actions[0].newExerciseId);
  c.screen.close();c=await chat();
  reply=await turn('Something else please',null);
  assert(recommendation(reply)?.newExerciseId,reply.content);
  assert(!offered.includes(recommendation(reply).newExerciseId));
  await c.tap(/^Let Charlie decide/);
  assert.equal(work().find(e=>e.id===row).exercise_id,recommendation(reply).newExerciseId);
  await c.tap('UNDO');assert.deepEqual(await read(),original);
  pass('Drops invented and incompatible picks, honors the remaining preference and remembers rejected previews across reopen');

  reply=await turn('I can still bench but the volume is catching up with me.',
    {...adapt,goal:'easier',prefer:['fewer_reps','db_floor_press']});
  const lower=recommendation(reply);
  assert.equal(lower?.type,'adjustReps',reply.content);
  assert(lower.newReps<Number(work().find(e=>e.id===row).reps));
  reply=await turn('Why?',{intent:'followup',choice:'explain'});
  assert.match(reply.content,/fewer reps/);
  await c.tap(/^Let Charlie decide/);
  assert.equal(work().find(e=>e.id===row).reps,String(lower.newReps));
  await c.tap('UNDO');assert.deepEqual(await read(),original);
  const volume={...adapt,goal:'easier',prefer:['fewer_reps','db_floor_press']};
  await turn('Can we make bench easier?',volume);
  reply=await turn('None of those please',volume);
  assert(!reply.options.some(o=>o.actions.some(a=>a.type==='adjustReps'||a.newExerciseId==='db_floor_press')));
  reply=await turn('Never mind, leave it alone',volume);
  assert.equal(reply.options.length,0);
  reply=await turn('The bench is taken. I have just dumbbells today.',
    {...adapt,goal:'gear',gear:['dumbbells','bench'],prefer:['db_bench_press','db_floor_press']});
  assert.equal(recommendation(reply)?.newExerciseId,'db_floor_press',reply.content);
  assert(!reply.options.some(o=>o.actions.some(a=>a.newExerciseId==='db_bench_press')));
  const saved=JSON.parse(storage.get('userProfile'));
  storage.set('userProfile',JSON.stringify({...saved,equipment:[]}));
  await assert.rejects(commitChoice([recommendation(reply)],reply.context,c.sessionId));
  storage.set('userProfile',JSON.stringify(saved));
  assert.deepEqual(await read(),original);
  pass('One-lift volume reduction, occupied bench, unavailable preference, changed equipment at save and full Undo');

  reply=await turn('Can we hit pulling muscles and curls? I have 25 minutes today.',session);
  assert.equal(planned(reply)[0]?.id,'goal-alternate',reply.content);
  assert(planned(reply).every(x=>x.minutes<=25));
  const sessions=reply.options;
  reply=await turn('How much time could the short one save?',{intent:'compare',focus:'time'});
  assert.match(reply.content,/saves \d+ min/);
  assert.deepEqual(reply.options,sessions);
  assert.equal(reply.diagnostic.intent,'compare');
  assert(planned(reply)[0].blocks[1].moves.every(m=>catalog[m.id].equipment_required.every(g=>g==='dumbbell')));
  c.screen.close();c=await chat();
  reply=await turn('Actually only 14 minutes',null);
  assert.equal(planned(reply)[0]?.id,'goal-compact',reply.content);
  assert.deepEqual(reply.context.program.request.targets,['back','arms']);
  assert.equal(planned(reply)[0].minutes,14);
  assert.deepEqual(reply.context.program.request.gear,['dumbbells']);
  reply=await turn('How did you decide?',null);
  assert.match(reply.content,/back \+ arms in 14 minutes/);
  assert.match(reply.content,/one movement per area/);
  const moves=r=>planned(r)[0].blocks[1].moves.map(m=>m.id).sort();
  const first=moves(reply);
  reply=await turn('Something else please',null);
  assert.equal(planned(reply)[0]?.id,'goal-express',reply.content);
  assert.notDeepEqual(moves(reply),first);
  c.screen.close();c=await chat();
  reply=await turn('Only 12 minutes',null);
  assert.equal(planned(reply)[0]?.minutes,12,reply.content);
  assert.match(reply.content,/One set per area/);
  assert.notDeepEqual(moves(reply),first);
  assert(planned(reply).every(s=>s.blocks[1].moves.every(m=>parseInt(m.sets)===1)));
  await c.tap(/^Let Charlie decide/);
  assert.deepEqual(work().map(e=>e.exercise_id),planned(reply)[0].blocks[1].moves.map(m=>m.id));
  await c.tap('UNDO');assert.deepEqual(await read(),original);
  pass('Prioritized workout approaches, preserved gear and both focus areas under a tighter time cap after reopening');
  reply=await turn('Let’s hit shoulders and core today in 20 minutes',null);
  assert.deepEqual(reply.context?.program.request.targets,['shoulders','core'],reply.content);
  assert(planned(reply).every(x=>x.minutes<=20));
  reply=await turn('My legs are toasted today',session);
  assert(!reply.context?.program?.request?.targets);
  reply=await turn('I have sharp shoulder pain. I want to keep going.',adapt);
  assert.equal(reply.options.length,0);
  assert.match(reply.content,/pain|injury/);
  pass('Offline custom target recognition and local protection against a contradictory model during pain');

  const setup={day:original,profile,today:original.date,request:session};
  const block={...original,date:'2026-12-30',blocks:[{name:'STRENGTH',exercises:[{exercise_id:'db_row',muscle_group:'back'}]}]};
  assert.deepEqual(generateWorkoutCandidates({...setup,history:[block]}),[]);
  assert.deepEqual(generateWorkoutCandidates({...setup,injuries:[{}]}),[]);
  assert.deepEqual(generateWorkoutCandidates({...setup,request:{...session,noUpper:true}}),[]);
  const groups=['chest','back','shoulders','arms','legs','glutes','core'];
  let accepted=0,checked=0;
  for (const t of groups) for (const u of groups) if (t!==u) {
    for (const gear of [[],['dumbbells'],profile.equipment]) for (const minutes of [12,14,20,30]) {
      const request={...session,targets:[t,u],gear,minutes,bodyweight:!gear.length};
      const candidates=generateWorkoutCandidates({...setup,request});
      checked++;
      assert(candidates.length<=3);
      assert.equal(new Set(candidates.map(s=>s.blocks[1].moves.map(e=>e.id).sort().join(','))).size,candidates.length);
      for (const s of candidates) {
        assert(s.minutes<=minutes);
        assert(s.blocks[1].moves.length>=2);
        assert.equal(new Set(s.blocks[1].moves.map(m=>m.id)).size,s.blocks[1].moves.length);
        if (gear.length<=1) assert(s.blocks.flatMap(b=>b.moves).every(m=>catalog[m.id].equipment_required.every(g=>gear.length && g==='dumbbell')));
        accepted++;
      }
    }
  }
  assert(accepted>450);
  pass(checked+' focus, equipment and time combinations, '+accepted+' feasible options, neighbor and injury guards');
})().catch(error=>{console.error(error);process.exitCode=1});
