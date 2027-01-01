// Exercise the real chat handlers and V2 function with synthetic account data.
// No socket access in the default mode. The only live boundary is inference.
const mode=process.argv[2];
if (process.argv.length>3 || (mode && !['--cli','--api'].includes(mode)))
  throw Error('Use npm run test:charlie with no arguments, -- --cli or -- --api.');
const infer=mode && require('../coach-provider.cjs').provider(mode);
const {start,chat,assert,load,storage,work,day,sql,db,state,setTime}=require('./drive.cjs');
const {handleAI}=load('../supabase/functions/_shared/handleAI');
const {COACH_MODEL,COACH_PLANNER,GOAL_PROMPT,plans}=load('../supabase/functions/_shared/aiPolicy');
const {parseIntent}=load('../src/core/coachIntent');
const profile=require('./morgan.json');
const out=s=>process.stdout.write(s+'\n');
const pro=plans.find(p=>p.tier==='pro');
const expires_date='2099-01-01T00:00:00.000Z';
const subscriber={
  entitlements:{pro:{product_identifier:pro.product,expires_date}},
  subscriptions:{[pro.product]:{store:'app_store',is_sandbox:false,expires_date}}
};
const account={
  auth:{getUser:async token=>({data:{user:token==='fixture'?{id:'fixture'}:null}})},
  rpc:async(name,args)=>{
    assert.equal(name,'reserve_ai_request');
    assert.deepEqual(args,{p_user:'fixture',p_tier:'pro',p_task:'coach'});
    return {data:'fixture'};
  }
};
const read=()=>db.getWorkoutForDate(day().date,day().plan_id);
const pick=r=>r.options?.find(o=>o.recommended)?.actions[0];
// Keep failures inspectable without recording provider text or request headers.
function invalidFormat(text) {
  if (typeof text!=='string' || !text.trim()) return 'no text';
  try {
    const data=JSON.parse(text);
    if (!data || typeof data!=='object' || Array.isArray(data)) return 'wrong JSON type';
    return 'fields '+Object.keys(data).filter(k=>/^[a-z_]{1,20}$/i.test(k)).join(', ');
  } catch {
    return text.includes('{')?'malformed JSON or extra prose':'plain prose';
  }
}
let pending,requests=0,turns=0,failure;
async function send(url,options) {
  try {
    if (url==='https://api.revenuecat.com/v1/subscribers/fixture') return Response.json({subscriber});
    assert.equal(url,'https://api.anthropic.com/v1/messages');
    const payload=JSON.parse(options.body);
    assert.equal(payload.model,COACH_MODEL);
    assert.equal(payload.system,GOAL_PROMPT);
    assert.equal(payload.max_tokens,450);
    assert(!options.body.includes(profile.additionalNotes));
    assert(!options.body.includes('You reported 1–4 unassisted'));
    assert(!options.body.includes('both of your last two logged sessions'));
    assert(!options.body.includes('Tomorrow includes Farmer Walk'));
    assert(pending && !pending.called,'Unexpected inference');
    pending.called=true;
    const result=infer?await infer(payload):{content:[{text:JSON.stringify(pending.fixture)}]};
    const text=result.content?.[0]?.text;
    assert.notEqual(result.stop_reason,'max_tokens','Truncated reply');
    pending.intent=parseIntent(text);
    if (!pending.intent) throw Error('Invalid model response ('+invalidFormat(text)+')');
    return Response.json({content:[{text}],stop_reason:result.stop_reason});
  } catch(e) {
    // Surface the actual error even if the app can recover with local rules.
    failure=e;
    throw e;
  }
}
global.fetch=async(url,options)=>{
  requests++;
  assert.equal(new URL(url).pathname,'/functions/v1/claude-proxy-v2');
  assert.equal(options.headers['x-gritos-coach'],COACH_PLANNER);
  const req=new Request('https://local.invalid/',{method:'POST',headers:options.headers,body:options.body});
  return handleAI(req,account,{get:()=> 'fixture'},send);
};

async function run() {
  out('Charlie conversation · '+(mode?mode==='--cli'?'live Claude Code':'live Anthropic API':'offline fixtures')+' · '+COACH_MODEL);
  await start();
  const row=work()[0].id;
  // Recreate the existing plan from the report without relaxing onboarding.
  const hybrid={...profile,equipment:[...profile.equipment,'rings','bands'],sessionDuration:60,
    workoutStyle:'hybrid',workoutStyles:['hybrid']};
  storage.set('userProfile',JSON.stringify(hybrid));
  sql.prepare("UPDATE plan_days SET title='ROW HARD' WHERE id=?").run(day().id);
  sql.prepare("UPDATE plan_exercises SET exercise_id='muscle_ups',sets='4x10',reps='10',weight='BW' WHERE id=?").run(row);
  await state().loadTodayWorkout();
  let original=await read();
  let c=await chat();
  async function turn(text,fixture) {
    turns++;
    out('Athlete · '+text);
    pending={fixture};
    const r=await c.send(text);
    if (failure) throw failure;
    assert.equal(requests,turns,'Expected one request per free-form turn');
    assert(pending.intent && !r.fallback,'Expected a valid interpretation with no local fallback');
    out('Model · '+pending.intent.intent+' '+(pending.intent.goal || pending.intent.kind || pending.intent.choice || ''));
    out('Charlie · '+r.content);
    assert.deepEqual(await read(),original);
    const intent=pending.intent;
    pending=null;
    return {r,intent};
  }
  async function confirmAndUndo(check) {
    await c.tap(/^Let Charlie decide/);
    check();
    await c.tap('UNDO');
    assert.deepEqual(await read(),original);
    assert.equal(requests,turns,'Buttons should not spend another coach request');
  }

  for (const message of ['My workout only took thirty minutes','My workout only took 30 minutes','I finished in half an hour']) {
    const feedback=await c.send(message);
    assert.match(feedback.content,/30 min.*60 min.*planned work/i);
    assert(!feedback.options?.length && !feedback.limits?.minutes);
    assert.deepEqual(await read(),original);
    assert.equal(requests,0);
  }
  out('PASS elapsed time in words and digits stays local, with no plan changes or new time limits');
  const wod={intent:'session',kind:'wod'};
  const standalone=await turn('Just give me a WOD for today',wod);
  assert.equal(standalone.intent.kind,'wod');
  assert.match(standalone.r.content,/3[46] min total.*\n3 min warm-up · (30 min AMRAP|28 min EMOM) · 3 min cooldown/);
  assert(standalone.r.options.length>=4);
  c.screen.close();c=await chat();
  const limited=await turn('I only have thirty minutes, give me a WOD',{...wod,minutes:30});
  assert.equal(limited.r.context.program.request.minutes,30);
  const options=limited.r.context.program.candidates;
  assert(options.length && options.every(s=>s.kind==='wod' && s.minutes<=30 &&
    s.blocks.length===3 && s.blocks[1].timed && s.blocks[1].minutes===s.minutes-6));
  await confirmAndUndo(()=>{
    assert.equal(day().focus,'wod');
    assert.equal(day().blocks[1].time_cap,options[0].blocks[1].minutes+' min');
    assert(day().blocks[1].is_amrap);
  });
  out('PASS standalone WOD, spoken time budget, visible timer, save and Undo');

  const adapt={intent:'exercise',change:'adapt',row,goal:'skill',prefer:['band_assisted_pull_ups']};
  const first=await turn('Today’s main lift has muscle ups but there’s not a chance I can do a muscle up. What should I do instead?',adapt);
  assert.equal(first.intent.row,row);
  assert.equal(first.intent.goal,'skill');
  const choice=pick(first.r);
  assert.equal(choice?.type,'swap');
  assert.equal(choice.planExerciseId,row);
  assert.notEqual(choice.newExerciseId,'muscle_ups');
  assert(choice.dose);
  c.screen.close();c=await chat();
  const why=await turn('Why that one?',{intent:'followup',choice:'explain'});
  assert.deepEqual(why.r.options,first.r.options);
  assert.equal(choice.newExerciseId,'band_assisted_pull_ups');
  for (const question of ['whi assisted pullups and not regulat ones?', 'Why assisted pull-ups and not regular ones?']) {
    const answer=await turn(question,{intent:'compare',against:'standard'});
    assert.deepEqual(answer.r.options,first.r.options);
    assert.equal(answer.r.diagnostic?.intent,'compare');
    assert.match(answer.r.content,/1–4 unassisted/);
    assert.match(answer.r.content,/2 × 1\b/);
    assert(answer.r.options.some(o=>o.actions.some(a=>a.newExerciseId==='pull_ups' && a.dose?.sets==='2x1')));
    assert.match(answer.r.content,/pull-up bar/);
    assert.doesNotMatch(answer.r.content,/no equipment/);
  }
  const evidence=require('./evidence.cjs');
  await evidence.seed({day,db,sql});
  const compare=await turn('Which leaves me fresher tomorrow, 1 or 3?',{intent:'compare',choices:[1,3],focus:'recovery'});
  assert.match(compare.r.content,/both of your last two logged sessions/);
  assert.match(compare.r.content,/Tomorrow includes Farmer Walk/);
  assert.equal(pick(compare.r).newExerciseId,'band_assisted_pull_ups');
  await evidence.restore({day,sql});
  out('PASS two logged misses and upcoming grip work inform the pick, without changing the plan');
  await confirmAndUndo(()=>{
    assert.equal(work().find(e=>e.id===row).exercise_id,choice.newExerciseId);
    assert.equal(work().find(e=>e.id===row).sets,choice.dose.sets);
  });
  out('PASS scale a skill, reopen chat, explain, save and Undo');

  const request={intent:'session',kind:'strength',targets:['back','arms'],minutes:25,gear:['dumbbells']};
  const initial=await turn('New workout for today. Back and arms in 25 minutes with dumbbells only.',request);
  assert.deepEqual(initial.intent.targets,request.targets);
  assert(initial.r.context?.program?.candidates?.length);
  c.screen.close();c=await chat();
  const shorter=await turn('Actually I only have 14 minutes today.',{...request,minutes:14});
  const program=shorter.r.context?.program;
  assert.deepEqual(program?.request.targets,request.targets);
  assert.deepEqual(program.request.gear,request.gear);
  const candidate=program.candidates.find(s=>s.id===pick(shorter.r).candidateId);
  assert(candidate.minutes<=14);
  await confirmAndUndo(()=>assert.deepEqual(work().map(e=>e.exercise_id),candidate.blocks[1].moves.map(m=>m.id)));
  out('PASS change the time, retain both targets and gear, save and Undo');

  const pain=await turn('I have sharp shoulder pain. Can we just swap out muscle ups?',{intent:'injury'});
  assert(pain.intent.intent==='injury' || pain.intent.reason==='symptoms');
  assert.equal(pain.r.options.length,0);
  out('PASS pain overrides a swap');

  // Use the next training date and a fresh thread. The first date still
  // contains the original muscle-ups, even after saving and undoing a WOD.
  const firstDate=original;
  c.screen.close();
  setTime('2026-12-31T13:00:00-05:00');
  state().resetStore();
  assert(await state().loadPlanMeta());
  await state().loadTodayWorkout();
  const legDay=require('./wod.cjs');
  original=await legDay.setup();
  c=await chat();
  const easy=await turn(legDay.message,{intent:'session',kind:'wod',minutes:30,easy:true});
  legDay.check(easy.r);
  await confirmAndUndo(()=>{
    assert.equal(day().focus,'wod');
    assert.equal(day().blocks[1].time_cap,'24 min');
  });
  out('PASS easy WOD replaces LEG SIEGE between push and pull days, with recovery intervals and Undo');

  assert.deepEqual(await db.getWorkoutForDate(firstDate.date,firstDate.plan_id),firstDate);
  out('PASS '+turns+' turns · '+requests+' requests · both original workouts intact');
}
run().catch(error=>{console.error('Charlie conversation failed on turn '+turns+': '+error.message);process.exitCode=1;});
