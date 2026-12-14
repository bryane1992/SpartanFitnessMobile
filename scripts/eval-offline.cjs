// Node 22.13+; no network, accounts, API keys, or device database.
const { DatabaseSync } = require('node:sqlite');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const babel = require('@babel/core');
const sql = new DatabaseSync(':memory:');
const db = {
  execAsync: async q => sql.exec(q),
  runAsync: async (q, args=[]) => { let r; try { r=sql.prepare(q).run(...args); } catch(e) { if(e.errcode===787) console.error(q,args); throw e; } return {...r,lastInsertRowId:r.lastInsertRowid}; },
  getFirstAsync: async (q, args=[]) => sql.prepare(q).get(...args),
  getAllAsync: async (q, args=[]) => sql.prepare(q).all(...args),
  async withTransactionAsync(fn) {
    sql.exec('BEGIN');
    try { await fn(); sql.exec('COMMIT'); }
    catch(e) { sql.exec('ROLLBACK'); throw e; }
  }
};
const cache = new Map();
const storage = new Map();
const mocks = {
  '@supabase/supabase-js': {createClient: (_url,_key,config)=>({
    request:config.global.fetch,
    auth:{getSession:async()=>({data:{session:{access_token:'fixture'}}})}
  })},
  'expo-sqlite': {openDatabaseAsync: async () => db},
  'expo-constants': {},
  '@react-native-async-storage/async-storage': {
    getItem: async k => storage.get(k), setItem: async (k,v) => storage.set(k,v),
    multiSet: async pairs => pairs.forEach(([k,v])=>storage.set(k,v))
  }
};
function load(file) {
  if (mocks[file]) return mocks[file];
  if (file==='zustand') return require(file);
  const filename = require.resolve(file);
  if (filename.endsWith('.jpg')) return filename;
  if (cache.has(filename)) return cache.get(filename);

  if (filename.endsWith('exerciseApi.js')) return {};
  const mod = {};
  cache.set(filename,mod);
  const code = babel.transformFileSync(filename,{configFile:false,babelrc:false,
    plugins:['@babel/plugin-transform-modules-commonjs']}).code;
  const local = id => id.includes('async-storage') ? {__esModule:true,default:mocks[id]} : load(id.startsWith('.') ? path.resolve(path.dirname(filename),id) : id);
  new Function('require','exports',code)(local,mod);
  return mod;
}
const log = console.log;
console.log = () => {};
let seed=42;
Math.random = () => (seed=seed*16807%2147483647)/2147483647;
let malformed=false;
global.fetch = async (url,options) => {
  assert.match(url,/claude-proxy$/);
  const prompt = JSON.parse(options.body).messages[0].content;
  const count = Number(prompt.match(/DAY STRUCTURE \((\d+)/)[1]);
  const days = Array.from({length:count},(_,dayIndex)=>({dayIndex,compounds:['bench_press','back_squat','invalid_id','barbell_row'],accessories:[],arms:[],core:[]}));
  return {ok:true,json:async()=>({content:[{text:malformed?'bad JSON':JSON.stringify({days,wodPool:[]})}]})};
};
async function run() {
  const {supabase}=load('../src/data/supabase');
  const endpoint='https://fixture.invalid/auth/v1/token';
  const normalFetch=global.fetch;
  for (const bad of ['', '<!DOCTYPE html>', '{', 'null']) {
    global.fetch=async()=>new Response(bad,{status:503});
    await assert.rejects(supabase.request(endpoint),/temporarily unavailable/);
  }
  for (const status of [200,400]) {
    const payload=status===200?{access_token:'test'}:{message:'Invalid login credentials'};
    global.fetch=async()=>new Response(JSON.stringify(payload),{status});
    const response=await supabase.request(endpoint);
    assert.equal(response.status,status);
    assert.deepEqual(await response.json(),payload);
  }
  global.fetch=normalFetch;
  log('PASS login gateway failures and readable Supabase responses');
  const data=load('../src/data/database');
  await data.initDatabase();
  const {generateAIPlan}=load('../src/core/aiPlanGenerator');
  const {TEST_PROFILES}=load('../src/core/testProfiles');
  const {offlineGuides,demoPages}=load('../src/data/offlineGuides');
  const library=load('../src/data/exerciseSeed').seedExercises();
  const missing=library.filter(e=>!offlineGuides[e.id]);
  for (const [id,guide] of Object.entries(offlineGuides)) {
    assert(library.some(e=>e.id===id),id);
    assert(guide.source && guide.instructions.length && guide.instructions.every(x=>x.trim()),id);
    assert.equal(guide.photos.length,2);
    const photos=guide.photos.map(p=>fs.readFileSync(p));
    assert(!photos[0].equals(photos[1]),id);
    for (const photo of photos) {
      assert(photo.length>1500 && photo.readUInt16BE(0)===0xffd8 && photo.readUInt16BE(photo.length-2)===0xffd9,id);
    }
  }
  assert(Object.keys(offlineGuides).length>=103);
  for(const [id,url] of Object.entries(demoPages)){
    assert(library.some(e=>e.id===id),id);
    assert.equal(new URL(url).origin,'https://www.crossfit.com');
  }
  log('PASS',Object.keys(demoPages).length,'demo page mappings');
  log('PASS',library.length-missing.length,'offline photo pairs and instructions of',library.length);
  if(process.argv.includes('--media-report')) fs.writeFileSync(path.join(__dirname,'../docs/EXERCISE_MEDIA.md'),
    ['# Exercise media audit','','Run node scripts/eval-offline.cjs --media-report to refresh.','',
     (library.length-missing.length)+' of '+library.length+' seeded exercises have paired offline photos and written instructions. The test checks source IDs, distinct JPEG files and nonempty instructions. It cannot assess form quality.',
     '', Object.keys(demoPages).length+' external CrossFit demo pages had matching titles and embedded video players on 2026-12-14. Playback requires a connection. No exercise has a verified offline video. Remote GIFs depend on provider availability.','',
     '## Missing offline guides ('+missing.length+')','',...missing.map(e=>'- '+e.name+' ('+e.id+')'+(demoPages[e.id]?' · [Demo]('+demoPages[e.id]+')':'')),''].join('\n'));
  const base=TEST_PROFILES.spartan_intermediate.profile;
  const {buildExerciseMenu}=load('../src/core/menuBuilder');
  const {detectArchetype}=load('../src/core/archetypes');
  const bare={...base,equipment:[]};
  const menu=buildExerciseMenu(bare,detectArchetype(bare));
  for(const id of ['wall_balls','ball_slams','pull_ups','box_jumps','farmer_walk','sandbag_carry','plate_pinch','bucket_carry']){
    assert(!menu.some(ex=>ex.id===id),id);
  }
  log('PASS unavailable gear excluded');
  const profile={...base,equipment:[...base.equipment,'wall_ball','medicine_ball'],planWeeks:0};
  for(let i=0;i<30;i++) await data.saveCoachMessage('test','user',String(i));
  assert.deepEqual((await data.getCoachMessages('test')).map(m=>m.content),Array.from({length:20},(_,i)=>String(i+10)));
  assert.deepEqual(await data.getCoachMessages('different-date'),[]);
  log('PASS latest 20 messages in chronological order and session isolation');
  let result;
  for(const [name,item] of Object.entries(TEST_PROFILES)) {
    if(!item.profile) continue;
    const weeks=item.profile._shortPlanWeeks || [4,8,12,16][Object.keys(TEST_PROFILES).indexOf(name)%4];
    const race=!!item.profile.hasRaceDate || weeks===6;
    const event=new Date();
    event.setDate(event.getDate()+1+7*weeks);
    const eventDate=new Date(event.getTime()-event.getTimezoneOffset()*60000).toISOString().slice(0,10);
    const p={...item.profile,hasRaceDate:race,eventDate,planWeeks:weeks};
    result=await generateAIPlan(p,null,null,result?.planId);
    assert.equal((await data.getPlanOverview(result.planId)).length,7*weeks);
    assert.equal(sql.prepare("SELECT COUNT(*) n FROM plan_exercises WHERE exercise_id='invalid_id'").get().n,0);
    log('PASS',name,weeks,race?'race':'fixed');
  }
  result=await generateAIPlan(profile,null,null,result.planId);
  const count=id=>sql.prepare('SELECT COUNT(*) n FROM plan_exercises WHERE exercise_id=?').get(id).n;
  for(const id of ['wall_balls','ball_slams']) assert(count(id)>0,id);
  log('PASS hybrid gear rotation');
  storage.set('userProfile',JSON.stringify(profile));
  const {coachChoices,commitChoice,undoChoice,validAction}=load('../src/core/coachHarness');
  const {scaleWodWeight}=load('../src/core/aiPlanGenerator');
  // Tomorrow can be conditioning or recovery depending on the local calendar.
  const {date}=sql.prepare("SELECT d.date FROM plan_days d JOIN plan_blocks b ON d.id=b.plan_day_id WHERE d.plan_id=? AND b.name='MAIN LIFTS' ORDER BY d.date LIMIT 1").get(result.planId);
  const workout=await data.getWorkoutForDate(date,result.planId);
  const row=workout.blocks.find(b=>b.name==='MAIN LIFTS').exercises[0];
  const ctx={workout,today:date,alternatives:{[row.id]:[{id:'push_ups',name:'Push-ups'},{id:'db_bench_press',name:'DB Bench Press'}]},weightCaps:{[row.exercise_id]:155}};
  const swap={type:'swap',planExerciseId:row.id,newExerciseId:'push_ups'};
  const {sendCoachMessage}=load('../src/data/coachApi');
  const planFetch=global.fetch;
  let raw,body;
  global.fetch=async (url,opts)=>{
    assert.match(url,/claude-proxy$/);
    body=JSON.parse(opts.body);
    return {ok:true,json:async()=>({content:[{text:raw}]})};
  };
  const history=Array.from({length:11},(_,i)=>({role:i%2?'assistant':'user',content:'swap exercise '+i}));
  const ask=()=>sendCoachMessage(null,history,{...ctx,profile},'elite');
  raw=JSON.stringify({message:'Choose a swap',options:[{recommended:true,action:swap}]});
  const answer=await ask();
  assert.equal(body.task,'coach');
  assert.equal(body.messages.length,8);
  assert(body.messages.some(m=>m.content.includes('SELECTED WORKOUT '+date)));
  assert.equal(body.messages.at(-1).content,'swap exercise 10');
  assert.equal(coachChoices(answer,ctx,'swap exercise')[0].actions[0].newExerciseId,'push_ups');
  for (raw of ['{"message":"Truncated","actions":[', '{"message":5,"actions":[]}', '']) {
    const response=await ask();
    assert.deepEqual(response.actions,[]);
    assert(!response.message.includes('{'));
    assert.equal(coachChoices(response,ctx,'change workout').at(-2).label,'Let Charlie decide');
  }
  const wodCtx={...ctx,workout:{blocks:[{id:1,is_amrap:1,name:'WOD: FRAN'}]},availableWods:[{name:'FRAN',id:'fran'},{name:'CINDY',id:'cindy'},{name:'HELEN',id:'helen'}]};
  assert.deepEqual(coachChoices({},wodCtx,'change workout').slice(0,2).map(o=>o.actions[0].newWodId),['cindy','helen']);
  global.fetch=planFetch;
  log('PASS coach prompt, history window, truncated output and workout options');
  const opts=coachChoices({actions:[swap]},ctx,'Swap this exercise');
  assert.equal(opts.length,4);
  assert.equal(opts.at(-2).label,'Let Charlie decide');
  assert.deepEqual(opts.at(-2).actions,opts[0].actions);
  assert.deepEqual(opts.at(-1).actions,[]);
  assert(!validAction({...swap,newExerciseId:'invalid'},ctx));
  assert(!validAction({...swap,planExerciseId:999999},ctx));
  assert(!validAction({type:'adjustWeight',planExerciseId:row.id,newWeight:999},ctx));
  assert(!validAction({type:'clearStrengthOnDate',date:'1900-01-01'},ctx));
  assert(!coachChoices({actions:[{type:'clearInjuries'}]},ctx,'Shoulder pain').length);
  const receipt=await commitChoice(opts[0].actions,ctx,'fixture');
  assert.equal(sql.prepare('SELECT weight FROM plan_exercises WHERE id=?').get(row.id).weight,'BW');
  await assert.rejects(commitChoice([swap],ctx,'fixture'),/Stale/);
  await undoChoice(receipt,'fixture');
  assert.deepEqual(await data.getWorkoutForDate(date,result.planId),workout);
  const note={type:'addNote',planExerciseId:row.id,note:'test'};
  await assert.rejects(commitChoice([note,note],{...ctx,workout:{...workout,is_completed:1}},'fixture'));
  await assert.rejects(commitChoice([note,{type:'swapDay',date1:date,date2:'2099-02-03'}],
    {...ctx,fullPlanContext:[{date},{date:'2099-02-03'}]},'fixture'));
  assert.deepEqual(await data.getWorkoutForDate(date,result.planId),workout);
  assert.equal((await data.getCoachMessages('fixture')).length,2);
  sql.exec("CREATE TRIGGER fail_second BEFORE UPDATE ON plan_exercises WHEN NEW.notes='rollback' BEGIN SELECT RAISE(ABORT,'rollback'); END");
  await assert.rejects(commitChoice([note,{...note,note:'rollback'}],ctx,'fixture'),/rollback/);
  assert.deepEqual(await data.getWorkoutForDate(date,result.planId),workout);
  const next=(await data.getPlanOverview(result.planId)).find(d=>d.date>date && !d.is_rest_day);
  const calendar={...ctx,fullPlanContext:[{date},next]};
  const moved=await commitChoice([{type:'swapDay',date1:date,date2:next.date}],calendar,'fixture');
  await undoChoice(moved,'fixture');
  assert.deepEqual(await data.getWorkoutForDate(date,result.planId),workout);
  log('PASS coach buttons, IDs, limits, injury routing, stale edits, receipt, undo and batch rollback');
  for(const level of ['beginner','intermediate','advanced','elite']) {
    assert(parseFloat(scaleWodWeight('225 lb','deadlift',{barbell:{maxWeight:103}}, {},level))<=103);
    assert.equal(scaleWodWeight('135 lb','air_squats',{}, {},level),'BW');
    assert(parseFloat(scaleWodWeight('80 lb','db_thrusters',{dumbbells:{maxWeight:37}}, {},level))<=37);
  }
  assert.equal(scaleWodWeight('35 lb','kb_swings',{kettlebell:{weights:'53,70'}},{},'beginner'),'Lighter kettlebell or substitute');
  assert.equal(parseFloat(scaleWodWeight('40 lb','kb_swings',{kettlebell:{weights:'25,53,35'}},{},'intermediate')),35);
  assert.equal(parseFloat(scaleWodWeight('10 lb','db_thrusters',{dumbbells:{maxWeight:3}},{},'beginner')),3);
  assert.equal(parseFloat(scaleWodWeight('103 lb','deadlift',{}, {},'elite')),103);
  assert.equal(scaleWodWeight('24 inches','box_jumps',{}, {},'intermediate'),'BW');
  const {validatePlan}=load('../src/core/planValidator');
  const capTest=validatePlan([{date,week_number:1,phase:'foundation',blocks:[{name:'MAIN LIFTS',exercises:[
    {id:1,exercise_id:'deadlift',weight:'225 lb'},{id:2,exercise_id:'db_bench_press',weight:'75 lb'}
  ]}]}],{...profile,equipmentDetails:{barbell:{maxWeight:103},dumbbells:{maxWeight:38}}});
  assert.deepEqual(capTest.violations.filter(v=>v.check==='weight_cap').map(v=>v.fix.value),['103 lb','38 lb']);
  log('PASS WOD scaling across four levels, bodyweight, missing lighter gear and non-round caps');
  const {buildWodMenu}=load('../src/core/menuBuilder');
  const {buildWodExercises}=load('../src/core/aiPlanGenerator');
  const arch=detectArchetype(profile);
  const allowed=new Set(buildExerciseMenu(profile,arch).map(e=>e.id));
  const choices=new Set(buildWodMenu(profile,arch).map(w=>w.id));
  const eligible=(await data.getWodsFromDb()).filter(w=>{
    if(!choices.has(w.id)) return false;
    try {
      const moves=buildWodExercises(w,profile.equipmentDetails,profile.workingWeights,profile.experience);
      return moves.length && moves.every(m=>allowed.has(m.id));
    } catch {return false}
  });
  for (const id of ['lynne','nancy','eva']) assert(!eligible.some(w=>w.id===id),id);
  const fromCatalog=async id=>buildWodExercises(await data.getWodById(id),profile.equipmentDetails,profile.workingWeights,profile.experience);
  await assert.rejects(fromCatalog('nancy'),/Unrecognized/);
  assert.equal((await fromCatalog('annie'))[0].id,'double_unders');
  assert.equal((await fromCatalog('murph'))[0].reps,'1mi');
  assert.equal((await fromCatalog('karen'))[0].weight,'Available ball');
  assert(eligible.length>=3,'Expected multiple compatible WODs');
  const timed=sql.prepare('SELECT d.date FROM plan_days d JOIN plan_blocks b ON b.plan_day_id=d.id WHERE b.is_amrap=1 ORDER BY d.date LIMIT 1').get();
  assert(timed,'Expected a conditioning day');
  const conditioning=await data.getWorkoutForDate(timed.date,result.planId);
  const timedContext={workout:conditioning,today:timed.date,availableWods:eligible};
  const proposals=coachChoices({},timedContext,'change this workout');
  assert(proposals.length>=4);
  const examples=[];
  for(const proposed of proposals.slice(0,-2)){
    const change=await commitChoice(proposed.actions,timedContext,'wod-test');
    const after=await data.getWorkoutForDate(timed.date,result.planId);
    const target=after.blocks.find(b=>b.id===proposed.actions[0].planBlockId);
    assert(target.exercises.length && target.exercises.every(e=>allowed.has(e.exercise_id)));
    assert(proposed.label.includes(target.name.replace('WOD: ','')));
    examples.push({label:proposed.label,details:target.exercises.map(e=>[e.name,e.reps,e.weight].join('  ·  '))});
    await undoChoice(change,'wod-test');
    assert.deepEqual(await data.getWorkoutForDate(timed.date,result.planId),conditioning);
  }
  log('PASS real catalog WOD buttons, apply and undo for',proposals.length-2,'options');
  const original=result.planId;
  const store=load('../src/store/useWorkoutStore').default;
  const realNow=Date.now;
  const online=global.fetch;
  try {
    global.fetch=async()=>{throw new Error('Unexpected network request during rollover')};
    // Start just outside the extension window, then advance to each threshold.
    Date.now=()=>Date.parse(result.eventDate)-15*86400000;
    assert(await store.getState().loadPlanMeta());
    assert.equal(store.getState().totalWeeks,12);
    for(let i=1;i<13;i++){
      const boundary=Date.parse(result.eventDate)-14*86400000;
      Date.now=()=>boundary;
      assert(await store.getState().loadPlanMeta());
      assert(await store.getState().loadPlanMeta());
      result=JSON.parse(storage.get('planMeta'));
      assert.equal(result.planId,original);
      assert.equal(result.totalWeeks,12*(i+1));
      assert.equal(store.getState().totalWeeks,result.totalWeeks);
    }
  } finally { Date.now=realNow; global.fetch=online; }
  const rows=await data.getPlanOverview(original);
  assert.equal(rows.length,156*7);
  assert.equal(new Set(rows.map(r=>r.date)).size,rows.length);
  assert.equal(result.phases.at(-1).endWeek,156);
  assert(!rows.some(r=>r.phase==='race_prep'));
  log('PASS 156 weeks, unique dates, no artificial race taper');
  malformed=true;
  await assert.rejects(generateAIPlan(profile,null,null,original));
  malformed=false;
  sql.exec("CREATE TRIGGER fail_build BEFORE INSERT ON plan_exercises BEGIN SELECT RAISE(ABORT,'test failure'); END");
  await assert.rejects(generateAIPlan(profile,null,null,original),/test failure/);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM plan_days').get().n,rows.length);
  assert.equal(JSON.parse(sql.prepare('SELECT metadata FROM plan_activation').get().metadata).planId,original);
  log('PASS malformed AI response and mid-write rollback preserve active plan');
  if(process.argv.includes('--visual')) {
    const output=path.join(__dirname,'../.expo/coach-report.html');
    fs.mkdirSync(path.dirname(output),{recursive:true});
    const report={examples,initial:conditioning.blocks.find(b=>b.is_amrap).name,
      guides:Object.keys(offlineGuides).length, videos:Object.keys(demoPages).length, count:library.length,
      weeks:result.totalWeeks,days:rows.length,eligible:eligible.length,
      loads:['beginner','intermediate','advanced','elite'].map(level=>[level,scaleWodWeight('225 lb','deadlift',{barbell:{maxWeight:155}}, {},level)])};
    const template=fs.readFileSync(path.join(__dirname,'coach-report.html'),'utf8');
    fs.writeFileSync(output,template.replace('/*RESULTS*/null',JSON.stringify(report).replaceAll('<','\\u003c')));
    log('Visual report',output);
  }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
