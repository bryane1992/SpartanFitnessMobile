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
  if (cache.has(filename)) return cache.get(filename);
  if (filename.endsWith('supabase.js')) return {getAuthToken:async ()=>'fixture'};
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
  const data=load('../src/data/database');
  await data.initDatabase();
  const {generateAIPlan}=load('../src/core/aiPlanGenerator');
  const {TEST_PROFILES}=load('../src/core/testProfiles');
  const base=TEST_PROFILES.spartan_intermediate.profile;
  const profile={...base,equipment:[...base.equipment,'wall_ball','medicine_ball'],planWeeks:0};
  for(let i=0;i<30;i++) await data.saveCoachMessage('test','user',String(i));
  assert.deepEqual((await data.getCoachMessages('test')).map(m=>m.content),Array.from({length:20},(_,i)=>String(i+10)));
  log('PASS latest 20 messages in chronological order');
  let result;
  for(const [name,item] of Object.entries(TEST_PROFILES)) {
    if(!item.profile) continue;
    const p={...item.profile,hasRaceDate:false,planWeeks:4};
    result=await generateAIPlan(p,null,null,result?.planId);
    assert.equal((await data.getPlanOverview(result.planId)).length,28);
    assert.equal(sql.prepare("SELECT COUNT(*) n FROM plan_exercises WHERE exercise_id='invalid_id'").get().n,0);
    log('PASS',name);
  }
  result=await generateAIPlan(profile,null,null,result.planId);
  const count=id=>sql.prepare('SELECT COUNT(*) n FROM plan_exercises WHERE exercise_id=?').get(id).n;
  for(const id of ['wall_balls','ball_slams']) assert(count(id)>0,id);
  log('PASS hybrid gear rotation');
  storage.set('userProfile',JSON.stringify(profile));
  const {coachChoices,commitChoice,undoChoice,validAction}=load('../src/core/coachHarness');
  const {scaleWodWeight}=load('../src/core/aiPlanGenerator');
  const date=(await data.getPlanOverview(result.planId)).find(d=>!d.is_rest_day).date;
  const workout=await data.getWorkoutForDate(date,result.planId);
  const row=workout.blocks.find(b=>b.name==='MAIN LIFTS').exercises[0];
  const ctx={workout,today:date,alternatives:{[row.id]:[{id:'push_ups',name:'Push-ups'},{id:'db_bench_press',name:'DB Bench Press'}]},weightCaps:{[row.exercise_id]:155}};
  const swap={type:'swap',planExerciseId:row.id,newExerciseId:'push_ups'};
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
  await assert.rejects(commitChoice([swap],ctx,'fixture'),/Stale/);
  await undoChoice(receipt,'fixture');
  assert.deepEqual(await data.getWorkoutForDate(date,result.planId),workout);
  const note={type:'addNote',planExerciseId:row.id,note:'test'};
  await assert.rejects(commitChoice([note,{type:'swapDay',date1:date,date2:'2099-02-03'}],
    {...ctx,fullPlanContext:[{date},{date:'2099-02-03'}]},'fixture'));
  assert.deepEqual(await data.getWorkoutForDate(date,result.planId),workout);
  assert.equal((await data.getCoachMessages('fixture')).length,2);
  log('PASS coach buttons, IDs, limits, injury routing, stale edits, receipt, undo and batch rollback');
  for(const level of ['beginner','intermediate','advanced','elite']) {
    assert(parseFloat(scaleWodWeight('225 lb','deadlift',{barbell:{maxWeight:103}}, {},level))<=103);
    assert.equal(scaleWodWeight('135 lb','air_squats',{}, {},level),'BW');
    assert(parseFloat(scaleWodWeight('80 lb','db_thrusters',{dumbbells:{maxWeight:37}}, {},level))<=37);
  }
  log('PASS WOD scaling across four levels, bodyweight and gear limits');
  const original=result.planId;
  for(let i=1;i<13;i++) result=await generateAIPlan(profile,null,result);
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
}
run().catch(e=>{console.error(e);process.exitCode=1;});
