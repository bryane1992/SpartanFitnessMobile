// SQLite, seed catalog and actual production modules supplied by eval-offline.cjs.
const assert=require('node:assert/strict');

module.exports=async function evaluateTraining({load,sql,storage,profiles,profile,log}) {
  const data=load('../src/data/database');
  const {trainingCatalog}=load('../src/core/trainingCatalog');
  const {generateWorkoutCandidates,workoutRequest,getAthleteProfile,weights}=load('../src/core/sessionEngine');
  const {generateAIPlan}=load('../src/core/aiPlanGenerator');
  const {prepareCoachReply}=load('../src/core/coachTurn');
  const {commitChoice,undoChoice}=load('../src/core/coachHarness');
  const {resolveChoice}=load('../src/core/coachFollowup');
  const {wodMinutes}=load('../src/core/benchmarkPlan');
  assert.equal(Object.values(weights).reduce((n,x)=>n+x,0),100);
  for (const e of Object.values(trainingCatalog)) {
    assert(e.pattern && e.eligibleBlocks.length && e.progressionModel && e.technicalDifficulty,e.id);
    assert(['low','high'].includes(e.lowerBodyDemand));
    assert.equal(typeof e.demoAvailable,'boolean');
  }
  const originalStorage=storage.get('userProfile');
  const active=sql.prepare('SELECT * FROM plan_activation WHERE id=1').get();
  let plans=0;
  const build=async(p,minutes)=>{
    const settings={...p,sessionDuration:minutes,planWeeks:4,hasRaceDate:false,planStartDate:'2027-01-04'};
    const plan=await generateAIPlan(settings);
    const days=await data.getPlanOverview(plan.planId);
    assert.equal(days.length,28);
    const signature=[];
    for (const d of days.filter(d=>!d.is_rest_day)) {
      const day=await data.getWorkoutForDate(d.date,plan.planId);
      assert(day.blocks.some(b=>!/warm|cool/i.test(b.name) && b.exercises.length),d.title);
      assert(day.blocks.reduce((n,b)=>n+wodMinutes(b.time_cap),0)<=minutes,d.title+' '+minutes);
      for(const b of day.blocks) {
        assert(wodMinutes(b.time_cap)>0,b.name+' '+b.time_cap);
        signature.push([day.date,day.title,b.name,b.type,b.time_cap,b.exercises.map(e=>[e.exercise_id,e.sets,e.reps,e.weight])]);
      }
    }
    await data.deletePlan(plan.planId);
    plans++;
    return signature;
  };
  for (const fixture of Object.values(profiles)) {
    if (!fixture.profile) continue;
    for (const minutes of [30,45,60,75,90]) await build(fixture.profile,minutes);
  }
  assert.deepEqual(await build(profile,60),await build(profile,60));
  log('PASS local plan generation across',plans,'plans, five time limits and deterministic replay');
  {
    const {observedLoadLimits}=load('../src/core/progressionRules');
    const completed={exercise_id:'bench_press',reps:'10',actual_reps:'10',actual_weight:'130 lb',week_number:3,is_completed:1,date:'2027-01-19'};
    const prior={...completed,date:'2027-01-12'};
    const limit=rows=>observedLoadLimits(rows).get('bench_press');
    assert.equal(limit([completed]),130);
    assert.equal(limit([completed,completed]),130);
    assert.equal(limit([completed,prior]),135);
    assert.equal(limit([{...completed,actual_reps:'7'},prior]),125);
    assert.equal(limit([{...completed,is_completed:0},prior]),130);
    assert.equal(limit([{...completed,week_number:4,actual_weight:'95'},prior]),130);
    assert.equal(limit([{...completed,actual_reps:'SKIP'}]),undefined);
    const person={...profile,planWeeks:0,hasRaceDate:false,planStartDate:'2027-01-04'};
    const first=await generateAIPlan(person);
    const recent=sql.prepare("SELECT e.id FROM plan_exercises e JOIN plan_blocks b ON b.id=e.plan_block_id JOIN plan_days d ON d.id=b.plan_day_id WHERE d.plan_id=? AND d.week_number BETWEEN 7 AND 11 AND d.week_number<>8 AND e.exercise_id='bench_press' AND b.name='MAIN LIFTS' ORDER BY d.date DESC LIMIT 1").get(first.planId);
    assert(recent);
    sql.prepare("UPDATE plan_exercises SET is_completed=1,actual_weight='85',reps='10',actual_reps='6' WHERE id=?").run(recent.id);
    first.selections.days[0].compounds=['invented_movement','wrong_slot'];
    const next=await generateAIPlan(person,null,first);
    assert.equal(next.totalWeeks,24);
    const values=sql.prepare("SELECT e.weight FROM plan_exercises e JOIN plan_blocks b ON b.id=e.plan_block_id JOIN plan_days d ON d.id=b.plan_day_id WHERE d.plan_id=? AND d.week_number>12 AND e.exercise_id='bench_press' AND b.name='MAIN LIFTS'").all(first.planId);
    assert(values.length && values.every(r=>parseFloat(r.weight)<=80));
    assert.equal(sql.prepare('SELECT actual_reps FROM plan_exercises WHERE id=?').get(recent.id).actual_reps,'6');
    await data.deletePlan(first.planId);
    log('PASS actual loads, distinct training dates, stalls, missed reps, deloads and ongoing extension with legacy selections');
  }
  const session='engine-fixture',today='2027-03-08';
  const makeDay=(date,id,title='SQUAT DAY')=>{
    const dayId=sql.prepare("INSERT INTO plan_days (plan_id,date,day_of_week,week_number,phase,title) VALUES (?,?,0,2,'build',?)").run(session,date,title).lastInsertRowid;
    const blockId=sql.prepare("INSERT INTO plan_blocks (plan_day_id,sort_order,name,type) VALUES (?,0,'MAIN LIFTS','STRENGTH')").run(dayId).lastInsertRowid;
    return sql.prepare("INSERT INTO plan_exercises(plan_block_id,exercise_id,sort_order,sets,reps,weight) VALUES (?,?,0,'3x10','10','85 lb')").run(blockId,id).lastInsertRowid;
  };
  const row=makeDay(today,'back_squat');
  const day=await data.getWorkoutForDate(today,session);
  const base={profile,day,today,injuries:[],history:[]};
  let cases=0,produced=0;
  const kinds=new Set();
  for (const {profile:p} of Object.values(profiles)) {
    if (!p) continue;
    for (const gear of [p.equipment,[]]) for (const minutes of [10,15,20,30,45,60]) {
      const person={...p,equipment:gear,sessionDuration:minutes};
      const allowed=getAthleteProfile(person,{}).allowed;
      for (const [text,sore] of [
        ['Build a workout'],['Build a strength workout'],['Build an upper body workout'],
        ['Build a recovery workout'],['Build a spartan workout'],['Give me a WOD'],['Build a hybrid workout'],
        ['Build me a run'],['I am short on time'],['Build a 15 minute workout'],
        ['','my legs are toast'],['','my shoulders are sore'],['','my legs and upper body are sore'],
        ['Build a workout','my knee has sharp pain'],['Build a no equipment workout']
      ]) {
        const request=workoutRequest(text,sore);
        const input={...base,profile:person,request};
        const results=generateWorkoutCandidates(input);
        cases++;
        if (!request) assert.equal(results.length,0);
        if (request?.upper && request.legs) assert.deepEqual(results.map(r=>r.id),['restore-full']);
        if (cases%19===0) assert.deepEqual(results,generateWorkoutCandidates(input));
        for (const [i,c] of results.entries()) {
          produced++;
          kinds.add(c.id);
          assert(c.minutes<=Math.min(request.minutes??minutes,minutes));
          assert.equal(c.minutes,c.blocks.reduce((n,b)=>n+b.minutes,0));
          assert(c.score>=0 && c.score<=100 && (!i || c.score<=results[i-1].score));
          const moves=c.blocks.flatMap(b=>b.moves);
          assert.equal(new Set(moves.map(m=>m.id)).size,moves.length);
          for (const m of moves) {
            const e=trainingCatalog[m.id];
            assert(e && allowed.has(m.id),m.id);
            if (request.bodyweight) assert(!e.equipment_required.length);
            if (c.id==='restore-full') {
              assert.equal(c.minutes,10);
              assert(e.demoAvailable && !e.equipment_required.length && e.impact==='low');
              assert(e.eligibleBlocks.some(x=>['upperMobility','lowerMobility'].includes(x)));
            } else {
              if (request.legs) assert(e.lowerBodyDemand==='low' && e.impact==='low');
              if (request.upper) assert(e.eligibleBlocks.includes('lowerMobility'));
            }
            if (c.kind==='mobility') assert.equal(m.weight,'BW');
          }
        }
      }
    }
  }
  assert(cases>=2000 && produced>=500);
  for (const key of ['restore-upper','restore-lower','upper','lower','strength','obstacle','easy-run','circuit','hybrid','short']) assert(kinds.has(key),key);
  log('PASS training engine',cases,'recovery, schedule and gear scenarios,',produced,'validated sessions across',kinds.size,'templates');
  const ask=async(text,model=()=>assert.fail('unexpected model request'))=>prepareCoachReply({
    ...base,workout:day,fullPlanContext:await data.getFullPlanContext(session)
  },text,[],model);
  storage.set('userProfile',JSON.stringify(profile));
  const fresh=()=>data.getWorkoutForDate(today,session);
  const copy=x=>JSON.parse(JSON.stringify(x));
  const proposal=copy(await ask('Build a recovery workout for today'));
  assert(proposal.context.program.candidates.length);
  const pick=resolveChoice(proposal,'you decide');
  assert.match(pick.description,/WARM-UP.*\n.*\nMOBILITY.*\n.*\nCOOLDOWN/);
  const commit=(p=proposal)=>commitChoice(pick.actions,p.context,session);
  const forged=copy(proposal);
  forged.context.program.candidates.find(c=>c.id===pick.actions[0].candidateId).blocks[1].moves[0].id='deadlift';
  await assert.rejects(commit(forged),/Stale/);
  await assert.rejects(commitChoice([{type:'replaceSession',candidateId:'invented'}],proposal.context,session),/Invalid/);
  const press=await ask('Build an upper body workout');
  assert(press.options[0].label.includes('Upper-body strength'));
  const upperSlots=press.context.program.candidates[0].blocks[1].moves.map(m=>trainingCatalog[m.id].pattern);
  assert.deepEqual(upperSlots,['horizontal_push','horizontal_pull','vertical_push','vertical_pull','core']);
  storage.set('userProfile',JSON.stringify({...profile,equipment:[]}));
  await assert.rejects(commitChoice(press.options[0].actions,press.context,session),/Stale/);
  storage.set('userProfile',JSON.stringify(profile));
  sql.prepare("UPDATE plan_exercises SET actual_reps='4' WHERE id=?").run(row);
  await assert.rejects(commit(),/Stale/);
  sql.prepare('UPDATE plan_exercises SET actual_reps=NULL WHERE id=?').run(row);
  assert.deepEqual(await fresh(),day);
  sql.exec("CREATE TRIGGER fail_replacement BEFORE INSERT ON plan_exercises BEGIN SELECT RAISE(ABORT,'partial candidate'); END");
  await assert.rejects(commit(),/partial candidate/);
  sql.exec('DROP TRIGGER fail_replacement');
  assert.deepEqual(await fresh(),day);
  const receipt=await commit();
  assert((await fresh()).blocks.some(b=>b.name==='MOBILITY'));
  await undoChoice(receipt,session);
  assert.deepEqual(await fresh(),day);
  const short=await ask("I'm short on time. Can you trim this workout to the essentials?");
  assert.equal(short.context.program.candidates[0].id,'short');
  const compact=await commitChoice(short.options[0].actions,short.context,session);
  assert(parseFloat((await fresh()).blocks[1].exercises[0].weight)<=85);
  await undoChoice(compact,session);
  assert.deepEqual(await fresh(),day);
  const neighbor=makeDay('2027-03-09','bench_press','PRESS');
  await assert.rejects(commitChoice(press.options[0].actions,press.context,session),/Stale/);
  assert.deepEqual(await fresh(),day);
  sql.prepare("UPDATE plan_exercises SET exercise_id='back_squat' WHERE id=?").run(neighbor);
  const old=makeDay('2027-03-05','chest_supported_row','PULL');
  sql.prepare("UPDATE plan_exercises SET actual_weight='25',actual_reps='4',is_completed=1 WHERE id=?").run(old);
  const logged=await ask('Build an upper body workout');
  const loadRow=logged.context.program.candidates[0].blocks[1].moves.find(m=>m.id==='chest_supported_row');
  assert(parseFloat(loadRow.weight)<25);
  const blocked=await ask('my legs are toast');
  assert(blocked.options.some(o=>o.actions[0]?.type==='replaceSession'));
  assert.equal(resolveChoice(blocked,'your call').actions[0].type,'restToday');
  const toasted=await ask('My legs are toasted today. Should I be doing a leg workout?');
  const mobilityOption=resolveChoice(toasted,'do the recovery workout');
  assert.equal(mobilityOption.actions[0].candidateId,'restore-upper');
  assert.equal(resolveChoice(toasted,'do the recovery workout?'),null);
  assert.equal(resolveChoice(toasted,'yes'),null);
  assert.equal(resolveChoice(toasted,'full rest').actions[0].type,'restToday');
  assert.match((await ask('My legs are tired, give me a 5 minute recovery workout')).content,/shortest routine takes 10 minutes/);
  assert.equal(resolveChoice(await ask('My legs and upper body are sore'),'do the recovery workout').actions[0].candidateId,'restore-full');
  const afterPain=await prepareCoachReply({...base,workout:day},'Build a recovery workout for today',
    [{role:'user',content:'My knee has sharp pain'}],()=>assert.fail('Unexpected model call after pain'));
  assert.match(afterPain.content,/Active recovery unavailable/);
  assert.equal(afterPain.options.length,0);
  const deliberate=await ask('I want active recovery. My legs are toasted.');
  assert.equal(resolveChoice(deliberate,'your call').actions[0].candidateId,'restore-upper');
  await data.saveInjury('shin','mild',null);
  const [flag]=await data.getActiveInjuries();
  await assert.rejects(commitChoice(mobilityOption.actions,toasted.context,session),/Stale/);
  const {recoverReviewedFlag}=load('../src/core/coachHarness');
  await assert.rejects(recoverReviewedFlag({...flag,body_part:'elbow'},session),/changed/);
  assert.deepEqual(await data.getActiveInjuries(),[flag]);
  sql.prepare('DELETE FROM injuries WHERE id=?').run(flag.id);
  assert.deepEqual(await fresh(),day);
  log('PASS recovery consent, limited time, multi-area fatigue and stale injury checks');
  const model=async menu=>{
    assert(menu.length);
    return {message:'Try a local option',actions:[{type:'chooseWorkout',candidateId:menu[0].id}]};
  };
  const suggested=await ask('Any suggestions for this workout?',model);
  assert.equal(suggested.options[0].actions[0].type,'replaceSession');
  for (const type of ['addExercise','addExerciseOnDate','chooseWorkout','replaceSession','moveAndRest','restToday']) {
    const bad=await ask('Any suggestions for this workout?',async()=>({message:'Done',actions:[
      {type,planBlockId:day.blocks[0].id,exerciseId:'back_squat',weight:'900',candidateId:'unknown'}]}));
    assert.equal(bad.options.length,0);
  }
  assert.deepEqual(await fresh(),day);
  const rowEdit=async (text,action)=>ask(text,async()=>({message:'Change that lift?',actions:[{planExerciseId:row,...action}]}));
  const lighter=await rowEdit('This squat feels too heavy',{type:'adjustWeight',newWeight:875});
  assert.equal(lighter.options[0].actions[0].newWeight,80);
  const reps=await rowEdit('These reps feel too easy',{type:'adjustReps',newSets:50,newReps:100});
  assert.deepEqual(reps.options[0].actions[0],{type:'adjustReps',planExerciseId:row,newSets:3,newReps:11});
  assert(!(await rowEdit('Explain my back squat',{type:'adjustWeight',newWeight:45})).options.length);
  assert(!(await rowEdit('Set my squat to 300 lb',{type:'adjustWeight',newWeight:300})).options.length);
  const {validAction}=load('../src/core/coachHarness');
  const wrong={type:'swap',newExerciseId:'bench_press',planExerciseId:row};
  assert(!validAction(wrong,{workout:day,alternatives:{[row]:[{id:'bench_press'}]}}));
  assert(!validAction({...wrong,type:'adjustReps',newSets:9,newReps:40},{workout:day}));
  log('PASS controlled load/rep edits, unrelated exercise and extreme model suggestions rejected');
  log('PASS Charlie tool selection, known and forged IDs, recent missed reps, stale gear, neighbor, set, rollback, persistence and undo');
  await data.deletePlan(session);
  if (originalStorage) storage.set('userProfile',originalStorage);
  else storage.delete('userProfile');
  if (active) sql.prepare('INSERT OR REPLACE INTO plan_activation (id,metadata,profile) VALUES (1,?,?)').run(active.metadata,active.profile);
  else sql.exec('DELETE FROM plan_activation');
};
