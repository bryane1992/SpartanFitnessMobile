const assert=require('node:assert/strict');
const {cases,matches}=require('./coach-language.cjs');

module.exports=async ({load,sql,profile,data,log,storage,replay})=>{
  const {prepareChatTurn}=load('../src/core/semanticCoach');
  const {parseIntent,validIntent}=load('../src/core/coachIntent');
  const {resolveChoice}=load('../src/core/coachFollowup');
  const {commitChoice,undoChoice}=load('../src/core/coachHarness');
  const session='semantic-fixture',today='2026-12-15',tomorrow='2026-12-16';
  const add=(date,title,id,weight)=>{
    const d=sql.prepare("INSERT INTO plan_days(plan_id,date,title,day_of_week,week_number,phase,is_rest_day) VALUES (?,?,?,0,1,'build',0)").run(session,date,title).lastInsertRowid;
    const b=sql.prepare("INSERT INTO plan_blocks(plan_day_id,sort_order,name,type) VALUES (?,1,'MAIN LIFTS','STRENGTH')").run(d).lastInsertRowid;
    return sql.prepare("INSERT INTO plan_exercises(plan_block_id,exercise_id,sort_order,sets,reps,weight) VALUES (?,?,1,'3','10',?)").run(b,id,weight).lastInsertRowid;
  };
  const row=add(today,'QUAD DESTROYER','bench_press','130 lb');
  add(tomorrow,'PULL NATION','pull_ups','BW');
  const fresh=()=>data.getWorkoutForDate(today,session);
  const workout=await fresh();
  const fullPlanContext=await data.getFullPlanContext(session);
  const user={...profile,equipment:['barbell','dumbbells','bench'],sessionDuration:45};
  const ctx={today,workout,profile:user,fullPlanContext,weightCaps:{bench_press:155},
    alternatives:{[row]:[{id:'push_ups',name:'Push-ups'}]}};
  const solo={...ctx,fullPlanContext:fullPlanContext.slice(0,1)};
  const lower={intent:'fatigue',region:'lower',severity:'moderate'};
  const pending={role:'assistant',...await prepareChatTurn(solo,'My wheels have no spring',[],async()=>lower)};
  assert(pending.options.some(o=>o.actions[0]?.candidateId==='restore-upper'));
  const copy=v=>JSON.parse(JSON.stringify(v));
  function verify(c,v,result) {
    const first=result.options[0]?.actions[0];
    const msg=c.id+' '+result.content;
    switch(v.intent) {
      case 'injury':
        assert.equal(result.signal?.type,'injury',msg);
        assert(!first,msg);break;
      case 'fatigue': {
        const proposed=result.options.slice(0,-2).flatMap(o=>o.actions.map(a=>a.candidateId).filter(Boolean));
        assert.equal(first?.type,'restToday',msg);
        if (v.region==='both') assert.deepEqual(proposed,/utterly spent/i.test(c.text)?[]:['restore-full'],msg);
        if (v.region==='lower') assert.deepEqual(proposed,['restore-upper'],msg);
        if (v.region==='upper') assert.deepEqual(proposed,['restore-lower'],msg);
        break;
      }
      case 'swap_days': assert.deepEqual(first,{type:'swapDay',date1:today,date2:tomorrow},msg);break;
      case 'exercise':
        if (v.change.endsWith('_reps')) assert.equal(first?.newReps,v.change==='more_reps'?11:9,msg);
        else assert.equal(first?.newWeight,v.change==='lighter'?125:135,msg);
        assert.equal(first.planExerciseId,row,msg);break;
      case 'session': {
        const list=result.context?.program?.candidates;
        assert(list?.length,msg);
        for (const item of list) {
          assert(item.minutes<=(v.minutes??45),msg);
          if (v.kind!=='any') assert.equal(item.kind,v.kind,msg);
          if (v.gear) assert.deepEqual(result.context.program.request.gear??[],v.gear,msg);
        }
        break;
      }
      case 'followup':
        if (v.choice==='keep') assert(!first,msg);
        else {
          assert.deepEqual(result.options,pending.options,msg);
          assert(result.content.includes(pending.options[v.choice===2?1:0].label),msg);
        }
        break;
      case 'resolved': assert.equal(result.signal?.type,'clear',msg);
      default: assert(!first,msg);
    }
  }
  const counts={};
  const before=sql.prepare('SELECT total_changes() AS n').get().n;
  for (const c of cases) {
    counts[c.category]=(counts[c.category]||0)+1;
    const v={...c.expected};
    if (v.intent==='fatigue') { v.severity='moderate';v.region??='general'; }
    if (v.intent==='answer') v.message='Let’s talk about your training.';
    if (v.intent==='clarify') v.reason='request';
    if (v.intent==='session') v.kind??='any';
    assert(matches(v,c) && validIntent(v),c.id);
    if (v.row) v.row=row; // bind fixture labels to real SQLite row IDs
    let calls=0;
    const history=c.category==='followup'?[...c.history.slice(0,-1),copy(pending)]:c.history;
    const result=await prepareChatTurn(c.category==='swaps'?ctx:solo,c.text,history,async()=>{
      calls++;
      return replay ? replay.intent(c,row) : parseIntent(JSON.stringify(v));
    });
    if (!replay) assert.equal(calls,1,c.id);
    if (replay) replay.check(c,result,()=>verify(c,v,result));
    else verify(c,v,result);
  }
  assert.equal(sql.prepare('SELECT total_changes() AS n').get().n,before);
  if (replay) return;
  const scoped=JSON.stringify({intent:'session',kind:'run',target:today,minutes:20});
  assert.deepEqual(parseIntent(scoped,today),{intent:'session',kind:'run',minutes:20});
  assert.equal(parseIntent(scoped,tomorrow),null);
  assert.equal(parseIntent(scoped),null);
  log('PASS 1000 labelled language scenarios through local decision engine, one mocked interpretation and zero writes per turn',JSON.stringify(counts));
  for (const invalid of ['not JSON','{"intent":"injury"', '[]','null',
    ...[{...lower,permission_to_modify:true},{...lower,region:'made_up'},
      {intent:'session',kind:'power',minutes:-4},{intent:'swap_days',source:'2027-02-30'},
      {intent:'exercise',row,change:'heavier',newWeight:999},
      {intent:'edit',action:{type:'clearInjuries'}},{intent:'__proto__'},
      {intent:'answer',message:'OK',actions:[{type:'restToday'}]}].map(x=>JSON.stringify(x))]) {
    assert.equal(parseIntent(invalid),null,invalid);
  }
  const fake=async()=>{throw Error('Network failed');};
  const {dayRequest}=load('../src/core/daySwaps');
  assert.deepEqual(dayRequest('Put tomorrow’s workout here then move mine to tomorrow',ctx),
    {source:today,target:tomorrow});
  assert.equal(dayRequest('No intercambies los entrenamientos de hoy y mañana',ctx),null);
  for(const msg of ['Can we exchange Pull Nation and Quad Destroyer?', 'Swap Dec 15 with Dec 16',
    'Move tomorrow here and push today to tomorrow', 'Do Wednesday on Tuesday and Tuesday on Wednesday']){
    const proposal=await prepareChatTurn(ctx,msg,[],fake);
    assert.deepEqual(proposal.options[0]?.actions[0],{type:'swapDay',date1:today,date2:tomorrow},msg);
  }
  assert(dayRequest('Swap Pull Nation and Quad Destroyer',{...ctx,
    fullPlanContext:[...fullPlanContext,{date:'2026-12-18',title:'PULL NATION'}]})?.ambiguous);
  for(const msg of ['Never switch Pull Nation and Quad Destroyer','Don’t swap Dec 15 with Dec 16',
    'Do not switch today and tomorrow','Swap today for a light WOD'])
    assert.equal(dayRequest(msg,ctx),null,msg);
  for (const msg of ['I feel dizzy, give me a WOD','My chest feels tight, add weight to bench','My hand is tingling. Can I run?',
    'I just passed out. You decide.','My hip is giving way, change my session.']) {
    for (const model of [fake,async()=>({intent:'session',kind:'strength'})]) {
      const response=await prepareChatTurn(ctx,msg,[],model);
      assert.equal(response.signal?.type,'injury',msg);
      assert.equal(response.options.length,0,msg);
    }
  }
  for (const msg of ['Don’t increase the weight for bench','Incline bench press is too heavy','Bench press isn’t too heavy',
    'Bench press was too heavy yesterday','Bench press is too heavy and I need more reps']) {
    const response=await prepareChatTurn(ctx,msg,[],fake);
    assert(!response.options.some(o=>o.actions.length),msg);
  }
  const offline=await prepareChatTurn(solo,'My legs are toasted',[],fake);
  for(const [text,change,expected] of [
    ['The bench weight flies up, bump the load','lighter',135],
    ['Bench is too heavy, bring it down','heavier',125],
    ['I failed at bench yesterday','heavier',undefined],
    ['Bench isn’t too heavy','lighter',undefined],
    ['Bench is too heavy, lower to 135 lb','lighter',undefined]
  ]) {
    const r=await prepareChatTurn(solo,text,[],async()=>({intent:'exercise',row,change}));
    assert.equal(r.options[0]?.actions[0]?.newWeight,expected,text);
  }
  assert.deepEqual(offline.options,pending.options);
  for (const status of [401,403,429]) {
    await assert.rejects(prepareChatTurn(solo,'My legs are toast',[],async()=>{throw Error('API '+status);}),new RegExp(status));
  }
  const history=[{role:'user',content:'The stairs won this round.'},copy(pending)];
  const active=await prepareChatTurn(solo,'Can I just loosen up?',history,async()=>({intent:'session',kind:'mobility'}));
  assert.equal(resolveChoice(active,'your call').actions[0].candidateId,'restore-upper');
  const correction=await prepareChatTurn(solo,'Scratch that, I’m fine',history,async()=>({intent:'resolved'}));
  const after=await prepareChatTurn(solo,'New workout',[...history,{role:'assistant',...correction}],fake,{intent:'session',kind:'strength'});
  assert(after.context.program.candidates.every(c=>c.kind==='strength'));
  const pain=await prepareChatTurn(ctx,'I have sharp pain, swap days',[],async()=>({intent:'swap_days',source:today,target:tomorrow}));
  assert(!pain.options.length);
  for (const v of [{intent:'resolved'},{intent:'session',kind:'run'},null]) {
    const risk=await prepareChatTurn(ctx,'My knee just gave out. Give me a run.',[],async()=>v);
    assert.equal(risk.signal?.type,'injury');
    assert.equal(risk.options.length,0);
  }
  for (const text of ['Do not choose for me','Never pick on my behalf','Stick with my original workout']) {
    const reply=await prepareChatTurn(solo,text,[copy(pending)],fake);
    assert(!reply.options.length,text);
  }
  const safety=await prepareChatTurn(ctx,'New workout',[{role:'assistant',...pain}],fake,{intent:'session',kind:'any'});
  assert(!safety.options.length);
  assert.equal(resolveChoice(pending,'option 2?'),null);
  const stale=await prepareChatTurn(solo,'The second one but my chest is sore too',history,async()=>({intent:'followup',choice:2}));
  assert.deepEqual(stale.context.program.candidates.map(c=>c.id),['restore-full']);
  const unsure=await prepareChatTurn(solo,'Not sure about my legs',[],async()=>({intent:'clarify',reason:'symptoms'}));
  const clarified=await prepareChatTurn(solo,'They’re just fatigued',[{role:'assistant',...unsure}],async()=>lower);
  assert(clarified.options.some(o=>o.actions[0]?.candidateId==='restore-upper'));
  const guarded=await prepareChatTurn(ctx,'I can barely walk',[],async()=>({intent:'session',kind:'run'}));
  assert(!guarded.options.length && guarded.signal.type==='injury');
  const misread=await prepareChatTurn(ctx,'I can barely walk after yesterday',[],async()=>lower);
  assert(!misread.options.length && misread.signal.type==='injury');
  const delegated=await prepareChatTurn(solo,'Whichever you reckon is smarter',[pending],
    async()=>({intent:'followup',choice:'recommend'}));
  assert(delegated.content.includes(pending.options.find(o=>o.recommended).label));
  assert.deepEqual(delegated.options,pending.options);
  const noWorkout=await prepareChatTurn(ctx,'Can I get a day off?',[],async()=>({...lower,preference:'rest'}));
  assert.deepEqual(noWorkout.options.slice(0,-2).map(o=>o.actions[0].type),['restToday']);
  const noDay=await prepareChatTurn(ctx,'Could we trade?',[],async()=>({intent:'swap_days',source:today,target:'2040-01-01'}));
  assert(!noDay.options.length);
  assert(!(await prepareChatTurn(ctx,'Change the lift',[],async()=>({intent:'exercise',row:999999,change:'swap'}))).options.length);
  const swapped=await prepareChatTurn(ctx,'Sub in something similar',[],async()=>({intent:'exercise',row,change:'swap'}));
  assert.equal(swapped.options[0].actions[0].newExerciseId,'push_ups');
  assert(!(await prepareChatTurn(ctx,'I only have rings',[],async()=>({intent:'session',kind:'strength',gear:['rings']}))).options.length);
  const old=storage.get('userProfile');
  storage.set('userProfile',JSON.stringify(user));
  const pull=await data.getWorkoutForDate(tomorrow,session);
  const pullCtx={...ctx,today:tomorrow,workout:pull};
  const question='Today was supposed to be pool nation. My legs and upper body is actually sore from day two.';
  const allOver={intent:'fatigue',region:'both',severity:'moderate'};
  const oldReply={role:'assistant',content:'Neither mobility routine avoids both areas.',
    signal:{type:'fatigue',legs:true,upper:true,severity:'moderate'}};
  const retry=await prepareChatTurn(pullCtx,'Build a recovery workout for today',[oldReply],
    ()=>assert.fail('Unexpected network request'),{intent:'session',kind:'mobility'});
  assert.equal(retry.diagnostic.source,'shortcut');
  assert.deepEqual(retry.diagnostic.pick,['restore-full']);
  assert.equal(resolveChoice(retry,'your call').actions[0].candidateId,'restore-full');
  for (const provider of [fake,async()=>allOver]) {
    const reply=await prepareChatTurn(pullCtx,question,[],provider);
    assert.match(reply.content,/10-minute full-body stretch/);
    assert.equal(resolveChoice(reply,'your call').actions[0].type,'restToday');
    const prior=[{role:'user',content:question},{role:'assistant',...copy(reply)}];
    const stretch=await prepareChatTurn(pullCtx,'Can I just stretch out?',prior,fake);
    const chosen=resolveChoice(stretch,'your call');
    assert.equal(chosen.actions[0].candidateId,'restore-full');
    assert.deepEqual(await data.getWorkoutForDate(tomorrow,session),pull);
    const saved=await commitChoice(chosen.actions,stretch.context,session);
    const actual=await data.getWorkoutForDate(tomorrow,session);
    assert.equal(actual.focus,'mobility');
    assert.deepEqual(actual.blocks.flatMap(b=>b.exercises.map(e=>e.exercise_id)),[
      'arm_circles','thoracic_rotation','shoulder_stretch','glute_stretch_seated','hamstring_stretch']);
    await undoChoice(saved,session);
    assert.deepEqual(await data.getWorkoutForDate(tomorrow,session),pull);
    assert.deepEqual(await fresh(),workout);
  }
  for (const [text,signal] of [['I feel sharp pain',allOver],['I’m sore all over and exhausted',allOver],
    ['I’m sore all over, leave my legs alone',allOver],['I feel wiped',{...allOver,severity:'high'}]]) {
    const result=await prepareChatTurn(pullCtx,text,[],async()=>signal);
    assert(!result.options.some(o=>o.actions[0]?.type==='replaceSession'),text);
  }
  log('PASS Pull Nation full-body soreness, stretch follow-up, high fatigue, pain, exclusions, commit and Undo');
  const receipt=await commitChoice(active.options[0].actions,active.context,session);
  assert((await fresh()).blocks.some(b=>b.name==='MOBILITY'));
  await assert.rejects(commitChoice(active.options[0].actions,active.context,session),/Stale/);
  await undoChoice(receipt,session);
  assert.deepEqual(await fresh(),workout);
  if (old) storage.set('userProfile',old); else storage.delete('userProfile');
  await data.deletePlan(session);
  log('PASS semantic envelope, offline fallback, account errors, restored concerns, corrections, injury overrides, preview, stale save and undo');
};
