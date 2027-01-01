// Exercise both iOS send paths and the real saved-session revision flow.
const {start,day,db,state,storage,chat,text,load,assert,payloads,keyboard,settle,tick}=require('./drive.cjs');
const {setup}=require('./wod.cjs');
const {sessionLimits}=load('../src/core/sessionLimits');
const {generateWorkoutCandidates}=load('../src/core/sessionEngine');
const {trainingCatalog}=load('../src/core/trainingCatalog');
const {bellyBurner}=load('../src/core/conditioning');
const read=date=>db.getWorkoutForDate(date || day().date,day().plan_id);
const neighbors=()=>Promise.all(['2026-12-28','2026-12-30'].map(read));
const pass=s=>process.stdout.write('PASS '+s+'\n');
const usesDB=id=>trainingCatalog[id]?.equipment_required.includes('dumbbell');
function verify(reply) {
  assert.match(reply.content,/dumbbell/i);
  const {request,candidates}=reply.context.program;
  assert.equal(request.includeGear,'dumbbells');
  assert(!request.targets && !request.gear && !request.bodyweight);
  assert(candidates.length);
  for (const s of candidates) {
    assert(s.minutes<=30 && s.blocks.some(b=>b.name===bellyBurner));
    assert(s.blocks[1].moves.some(m=>usesDB(m.id)));
  }
  return request;
}
async function main() {
  await start();
  const original=await setup();
  const profile=JSON.parse(storage.get('userProfile'));
  const before=await neighbors();
  let c=await chat();
  const standalone=await c.send('I want to use dummbells');
  assert(standalone.context?.program?.candidates?.length,standalone.content);
  assert(standalone.context.program.candidates.every(s=>s.blocks[1].moves.some(m=>usesDB(m.id))));
  assert.deepEqual(await read(),original);
  await c.tap('Keep my workout');
  await c.send("I took some time off it's been like 2 weeks can you schedule me in a upper body and belly burner workout for today I also only have 30 minutes");
  await c.tap(/^Let Charlie decide/);
  await state().loadTodayWorkout();
  const saved=await read();
  assert.match(saved.title,/Upper mobility \+ Belly Burner/i);
  c.screen.close();
  c=await chat();
  const calls=payloads.length;
  const typing=()=>{
    keyboard.events.get('keyboardWillShow')();
    c.screen.draw();
    assert(!text(c.screen.tree).includes('Injury flags'));
    const button=c.screen.items('TouchableOpacity').find(n=>n.props.accessibilityLabel==='Send message');
    const style=button.props.style[0];
    assert(style.minWidth>=80 && style.minHeight>=48);
    return keyboard.dismissals;
  };
  let count=typing();
  const first=await c.send('I want to use dumbbells');
  verify(first);
  assert.match(first.content,/lower-body option/i);
  assert.equal(first.context.program.candidates[0].id,'lower-core');
  assert(keyboard.dismissals>count && text(c.screen.tree).includes('Injury flags'));
  count=typing();
  tick(18);
  const message='I want dumbbells in my workout';
  c.screen.input(0,message);
  const input=c.screen.items('TextInput')[0].props;
  assert.equal(input.submitBehavior,'blurAndSubmit');
  assert.equal(input.returnKeyType,'send');
  await input.onSubmitEditing({nativeEvent:{text:message}});
  await settle();
  c.screen.draw();
  assert(keyboard.dismissals>count && text(c.screen.tree).includes('Injury flags'));
  const request=verify(c.latest());
  assert.equal(payloads.length,calls);
  assert.deepEqual(await read(),saved);
  pass('Both equipment requests work locally after reopening, both Send controls dismiss the keyboard');
  await c.tap(/^Let Charlie decide/);
  const updated=await read();
  assert(updated.blocks[1].exercises.some(e=>usesDB(e.exercise_id)));
  assert(updated.blocks.some(b=>b.name===bellyBurner));
  assert.deepEqual(await neighbors(),before);
  await c.tap('UNDO');
  assert.deepEqual(await read(),saved);
  assert.deepEqual(JSON.parse(storage.get('userProfile')),profile);
  c.screen.close();
  assert.equal(keyboard.events.size,0);
  pass('Dumbbell revision preserves Belly Burner, adjacent workouts, saved profile and Undo');
  const candidates=(changes={},history=[],p=profile)=>generateWorkoutCandidates({
    day:saved,today:saved.date,history,profile:p,request:{...request,...changes}});
  const upper=candidates();
  assert(upper.length && upper[0].blocks[1].moves.some(m=>usesDB(m.id)));
  assert.equal(upper[0].id,'upper-core');
  assert.deepEqual(candidates({noLegs:true},before),[]);
  assert.deepEqual(candidates({},[],{...profile,equipment:[]}),[]);
  const smallGym={...profile,equipment:['dumbbells']};
  const strength={kind:'strength',includeGear:'dumbbells',minutes:16};
  for (const history of [[],before,before.slice(0,1),before.slice(1)]) {
    const options=generateWorkoutCandidates({profile:smallGym,day:original,today:original.date,request:strength,history});
    assert(options.length,'A short dumbbell pair should fit');
    assert(options.every(s=>s.minutes<=16 && s.blocks[1].moves.length>=2 && s.blocks[1].moves.some(m=>usesDB(m.id))));
  }
  for (const extra of [{day:{...original,is_completed:1}},{injuries:[{body_part:'shoulder'}]}])
    assert.deepEqual(generateWorkoutCandidates({profile:smallGym,day:original,today:original.date,request:strength,...extra}),[]);
  pass('Short dumbbell-only sessions, adjacent training days, injury flags and completed work');
  for(const phrase of ['I want to use dummbells','Can we add dumbells today?','Use dumb bells','DBs please','Include dumbbells in my workout'])
    assert(sessionLimits(phrase,profile).include?.standalone,phrase);
  for(const phrase of ['I have dumbbells','I don’t want dumbbells','No dumbbells','Why should I use dumbbells?','I used dumbbells yesterday'])
    assert(!sessionLimits(phrase,profile).include,phrase);
  assert.deepEqual(sessionLimits('dumbbells only',profile).limits.gear,['dumbbells']);
  assert(!sessionLimits('I don’t want to use dumbbells',profile).limits.gear.includes('dumbbells'));
  pass('Equipment wording, recovery restrictions, positive inclusion and equipment-only limits');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
