// Reproduce a one-day replacement using the real chat route, SQLite and timer data.
const assert=require('node:assert/strict');

module.exports=async function evaluateShortSession({load,sql,storage,log,render}) {
  const data=load('../src/data/database');
  const {prepareChatTurn}=load('../src/core/semanticCoach');
  const {commitChoice,undoChoice}=load('../src/core/coachHarness');
  const {resolveChoice}=load('../src/core/coachFollowup');
  const {workoutRequest}=load('../src/core/sessionEngine');
  const {trainingCatalog}=load('../src/core/trainingCatalog');
  const profile={experience:'intermediate',sessionDuration:60,weight:178,goals:['general_fitness'],
    equipment:['dumbbells','bench','barbell','pull_up_bar','cables','machines','bands'],workoutStyles:['hybrid'],exclusions:[]};
  const plan='charlie-short',today='2026-12-29',yesterday='2026-12-28',tomorrow='2026-12-30';
  const message="I took some time off it's been like 2 weeks can you schedule me in a upper body and belly burner workout for today I also only have 30 minutes";
  const prior=storage.get('userProfile');
  storage.set('userProfile',JSON.stringify(profile));
  const makeDay=(date,id,title)=>{
    const d=sql.prepare("INSERT INTO plan_days(plan_id,date,day_of_week,week_number,phase,title) VALUES(?,?,1,3,'build',?)").run(plan,date,title).lastInsertRowid;
    const b=sql.prepare("INSERT INTO plan_blocks(plan_day_id,sort_order,name,type) VALUES(?,1,'MAIN LIFTS','STRENGTH')").run(d).lastInsertRowid;
    return sql.prepare("INSERT INTO plan_exercises(plan_block_id,exercise_id,sort_order,sets,reps,weight) VALUES(?,?,1,'3x10','10','130 lb')").run(b,id).lastInsertRowid;
  };
  const row=makeDay(today,'back_squat','LEG DAY HELL');
  const yesterdayRow=makeDay(yesterday,'bench_press','PUSH');
  const read=(date=today)=>data.getWorkoutForDate(date,plan);
  const ask=async(text=message,model=null,settings={},extra={},history=[])=>prepareChatTurn({
    profile:{...profile,...settings},workout:await read(),today,fullPlanContext:await data.getFullPlanContext(plan),...extra
  },text,history,async()=>model);
  const best=r=>r.context?.program?.candidates[0];
  const original=await read(),previous=await read(yesterday);
  const reply=JSON.parse(JSON.stringify(await ask()));
  assert(reply.fallback);
  assert.equal(best(reply)?.id,'upper-core',reply.content);
  assert.match(reply.content,/ease back in/);
  assert.match(reply.content,/30 min total/);
  assert.deepEqual(reply.diagnostic.choices,['upper-core']);
  const pick=resolveChoice(reply,'you decide');
  assert.match(pick.description,/BELLY BURNER · EMOM · 15 min/);
  assert.match(reply.options.at(-1).label,/Keep my workout/);
  const {blocks}=best(reply);
  assert.deepEqual(blocks.map(b=>b.minutes),[3,9,15,3]);
  assert.deepEqual(blocks[1].moves.map(m=>trainingCatalog[m.id].pattern),['horizontal_push','horizontal_pull']);
  assert(blocks[1].moves.every(m=>m.sets==='2x6' && m.weight==='Choose load'));
  assert.deepEqual(blocks[2].moves.map(m=>[m.id,m.reps]),[['dead_bug','4 total'],['plank','10s']]);
  assert.deepEqual(await read(),original);
  const commit=(r=reply)=>commitChoice(pick.actions,r.context,plan);
  const tampered=JSON.parse(JSON.stringify(reply));
  best(tampered).blocks[2].moves[0].id='back_squat';
  await assert.rejects(commit(tampered),/Stale/);
  const receipt=await commit();
  const saved=await read();
  assert.equal(saved.title,'UPPER BODY + BELLY BURNER');
  assert.equal(saved.focus,'hybrid');
  render?.(saved);
  assert.deepEqual(saved.blocks.map(b=>b.time_cap),['3 min','9 min','15 min','3 min']);
  const wod=saved.blocks[2];
  assert(wod.is_amrap && wod.type==='EMOM' && wod.name==='WOD · BELLY BURNER');
  assert.match(wod.exercises[0].notes,/Repeat 5 times.*Minute 3, rest/);
  assert.deepEqual(await read(yesterday),previous);
  assert.deepEqual(JSON.parse(storage.get('userProfile')),profile);
  await undoChoice(receipt,plan);
  assert.deepEqual(await read(),original);
  sql.prepare('UPDATE plan_days SET is_rest_day=1 WHERE id=?').run(previous.id);

  // A previously installed client may have saved the original clarification loop.
  const change="Change today's session for an uppser body and belly burner wod";
  const whole='The whole day',wodRequest='Chain my main workout to a wod';
  const exercise='Which exercise should I adjust?';
  const clarify='Would you like to adjust one exercise, swap days, or change the whole session?';
  const pair=(question,answer)=>[{role:'user',content:question},{role:'assistant',content:answer}];
  const blocked=pair(message,'Nothing changed.');
  blocked[1].diagnostic={block:'no_candidate'};
  const first=[...blocked,...pair(change,exercise)];
  const second=[...first,...pair(whole,clarify)];
  for (const [input,reason,history] of [[change,'exercise',blocked],[whole,'request',first],[wodRequest,'request',second]]) {
    for (const model of [null,{intent:'clarify',reason},{intent:'session',kind:'modified'}]) {
      const response=await ask(input,model,{},{},history);
      const s=best(response);
      assert.equal(s?.id,'upper-core',input+' '+response.content);
      assert(response.context.program.request.returning);
      assert.equal(response.context.program.request.minutes,30);
      assert(s.minutes<=30);
      if (input===wodRequest) {
        assert.deepEqual(s.blocks.map(b=>b.type),['MOVEMENT PREP','EMOM','MOBILITY']);
        assert.equal(s.kind,'wod');
        assert.equal(s.blocks[1].minutes,20);
        assert.deepEqual(s.blocks[1].moves.map(m=>m.reps),['3','3','4 total','10s']);
        assert.match(response.content,/whole session/);
        const savedWod=await commitChoice(response.options[0].actions,response.context,plan);
        assert.equal((await read()).focus,'wod');
        await undoChoice(savedWod,plan);
      } else assert.equal(s.kind,'hybrid');
    }
  }
  const follow=async(text,history,reason='request')=>ask(text,{intent:'clarify',reason},{},{},history);
  assert.equal(best(await follow(whole,pair(change,exercise))).id,'upper-core');
  assert.equal(best(await follow(wodRequest,pair(change,exercise))).kind,'wod');
  assert(best(await follow(whole,pair('Change it',clarify))));
  const bare=await ask(change,{intent:'session',kind:'hybrid',gear:[],minutes:20});
  const shorter=await follow(wodRequest,[{role:'user',content:change},{role:'assistant',...bare}]);
  assert(best(shorter).minutes<=20);
  assert(best(shorter).blocks.flatMap(b=>b.moves).every(m=>!trainingCatalog[m.id].equipment_required.length));
  assert(!best(await follow('My shoulder hurts',first)));
  assert(!best(await follow(whole,first,'symptoms')));
  assert(!best(await follow(whole,[...first,...pair('cancel','Kept this workout.')])));
  assert.notEqual((await follow('I am unsure',second)).content,clarify);
  assert.deepEqual(await read(),original);
  log('PASS Charlie full-day follow-ups, recalled time and break, spelling variants, WOD-only save, undo and stale context');

  for (const model of [{intent:'session',kind:'modified',minutes:30},{intent:'session',kind:'hybrid'},
    {intent:'answer',message:'Cannot fit.'},{intent:'clarify',reason:'request'}]) {
    const result=await ask(message,model);
    assert.deepEqual(best(result),best(reply));
  }
  for (const text of [
    'After two weeks off, fit me in for upper-body and a 15-minute ab finisher. 30 minutes total.',
    'My usual session is 60 minutes. Today I only have 30 minutes. Upper body and a 15 min belly burner WOD',
    'Give me upper body and abs in half an hour',
    '30-minute upper body and core workout today'
  ]) assert.equal(best(await ask(text))?.minutes,30,text);
  const split=await ask('Upper body + a 15-minute core WOD in 30 minutes total',{intent:'session',kind:'wod',minutes:15});
  assert.equal(best(split).minutes,30);
  assert.equal(best(await ask('Give me upper body plus a 9 min core finisher, 30 minutes total')).blocks.at(-2).minutes,9);
  assert.equal(workoutRequest('I only have 30 minutes').kind,'modified');
  const wodOnly={...original,blocks:original.blocks.map(b=>({...b,is_amrap:1,name:'CONDITIONING'}))};
  const alternative=await ask('I only have 30 minutes today',null,{},{workout:wodOnly});
  assert.match(alternative.content,/shorter alternative/);
  assert(best(alternative).minutes<=30 && best(alternative).kind!=='modified');
  assert.equal((await ask(message,null,{},{workout:{...original,blocks:[{...original.blocks[0],name:'BENCHMARK · TEST'}]}})).blockCode,'benchmark');
  assert.equal((await ask(message,null,{},{workout:{...original,is_rest_day:1}})).blockCode,'rest_day');
  assert.equal(workoutRequest('I only have 30 minutes, give me upper body').kind,'strength');
  assert(!workoutRequest('No upper body or core today, only have 30 minutes')?.upperCore);
  assert(!workoutRequest('Upper body without core today, 30 minutes')?.upperCore);
  for (const limit of [17,20,21,25,30,45,60]) {
    const s=best(await ask(message,null,{sessionDuration:limit}));
    assert(s && s.minutes<=Math.min(limit,30) && s.blocks.at(-2).minutes%3===0,limit);
  }
  for (const p of [{equipment:[]},{equipment:['dumbbells']},{equipment:[],experience:'beginner'},
    {equipment:[],assessment:{push:'few'}},{equipment:[],assessment:{push:'wall'}}]) {
    const s=best(await ask(message,null,p));
    assert(s && s.id!=='core-only' && s.minutes<=30);
    if (!p.equipment.length) assert(s.blocks.flatMap(b=>b.moves).every(m=>!trainingCatalog[m.id].equipment_required.length));
    if (p.assessment?.push==='few') assert.equal(s.blocks[1].moves[0].sets,'2x1');
    if (p.assessment?.push==='wall') assert.equal(s.blocks[1].moves[0].id,'wall_push_ups');
  }
  for (const r of [await ask(message,null,{additionalNotes:'No WODs'}),await ask(message+', no timers')]) {
    assert.equal(best(r).blocks.at(-2).name,'CORE');
    assert(best(r).blocks.every(b=>!b.timed));
  }
  assert.equal((await ask(message+' but I have sharp shoulder pain')).options.length,0);
  assert.equal((await ask(message,null,{},{injuries:[{body_part:'wrist'}]})).blockCode,'active_injury');
  assert.equal((await ask(message,null,{assessment:{floor:'avoid'}})).options.length,0);
  assert.equal((await ask(message,null,{sessionDuration:10})).blockCode,'time');
  sql.prepare("UPDATE plan_exercises SET logged_sets='[{}]' WHERE id=?").run(row);
  assert.equal((await ask()).blockCode,'started');
  sql.prepare('UPDATE plan_exercises SET logged_sets=NULL WHERE id=?').run(row);

  // Yesterday's missed push session is irrelevant on a reported return. An
  // actual set or a future session must still constrain the proposed workout.
  sql.prepare('UPDATE plan_days SET is_rest_day=0 WHERE id=?').run(previous.id);
  sql.prepare("UPDATE plan_exercises SET logged_sets='[{}]' WHERE id=?").run(yesterdayRow);
  assert.equal(best(await ask()).id,'pull-core');
  await assert.rejects(commit(),/Stale/);
  const next=makeDay(tomorrow,'db_row','PULL NATION');
  const mobility=await ask();
  assert.equal(best(mobility).id,'mobility-core');
  assert.equal(best(mobility).minutes,27);
  assert.match(mobility.content,/upper-body mobility/);
  assert.deepEqual(best(mobility).blocks[0].moves.map(m=>m.id),['arm_circles','wall_angels','thoracic_rotation','cat_cow']);
  assert.equal(best(await ask(message,null,{sessionDuration:15})).id,'core-only');
  sql.prepare('UPDATE plan_exercises SET logged_sets=NULL WHERE id=?').run(yesterdayRow);
  assert.equal(best(await ask()).id,'push-core');
  assert.equal(best(await ask('Give me upper body and core in 30 minutes')).id,'mobility-core');
  sql.prepare("UPDATE plan_exercises SET exercise_id='dead_bug' WHERE id=?").run(next);
  assert.equal((await ask()).options.length,0);
  assert.deepEqual(await read(),original);
  await data.deletePlan(plan);
  if (prior===undefined) storage.delete('userProfile');
  else storage.set('userProfile',prior);
  log('PASS Charlie short-session regression · local and modeled turns, time split, return dose, gear, adjacent days, save and undo');
};
