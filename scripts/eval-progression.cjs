// Real Zustand actions + real in-memory SQLite. A clean account, no device writes.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const runtime=require('./offline-runtime.cjs');
const log=console.log;
console.log=()=>{};
global.fetch=async()=>{throw Error('Offline only');};
const {load,storage,sql}=runtime();
const data=load('../src/data/database');
const store=load('../src/store/useWorkoutStore').default;
const {localDay,addDays,weekday}=load('../src/core/planDates');
const {readSets,performance,recommendations}=load('../src/core/loadFeedback');
const {generateAIPlan}=load('../src/core/aiPlanGenerator');
const day0=localDay();
const scenarios=[];
const byId=id=>sql.prepare('SELECT * FROM plan_exercises WHERE id=?').get(id);
const value=id=>parseFloat(byId(id).weight);
const set=(reps,weight=150)=>({weight:String(weight),reps:String(reps)});
const full=(n=10,w=150)=>[set(n,w),set(n,w),set(n,w)];
let serial=0;
async function setup({id='bench_press',weight=150,cap=315,block='MAIN LIFTS',timed=false}={}) {
  const plan='test-'+ ++serial;
  store.setState({currentPlanId:plan});
  storage.set('userProfile',JSON.stringify({equipmentDetails:{barbell:{maxWeight:String(cap)},dumbbells:{maxWeight:String(cap)}}}));
  const ids=[],dates=[];
  // Control the working prescription to isolate the effect of the logged performance.
  for(let i=0;i<8;i++) {
    const date=addDays(day0,i*7);
    const easy=i%4===3;
    const day=await data.savePlanDay({planId:plan,date,dayOfWeek:weekday(date),weekNumber:i+1,phase:'build',
      title:easy?'DELOAD':'STRENGTH',focus:'test',color:'#fff'});
    const b=await data.savePlanBlock({planDayId:day,sortOrder:0,name:block,type:'COMPOUND',timeCap:'20 min',isAmrap:timed});
    ids.push(await data.savePlanExercise({planBlockId:b,exerciseId:id,sortOrder:0,sets:'3x10',reps:'10',
      weight:(easy ? weight*.75 : weight)+' lb',rest:'60s',notes:null}));
    dates.push(date);
  }
  const open=async i=>{
    await store.getState().loadWorkoutForDate(dates[i]);
    assert.equal(store.getState().todayWorkout.blocks[0].exercises[0].id,ids[i]);
  };
  const record=async(i,sets)=>{
    await open(i);
    const state=store.getState();
    const [saved,toggled]=await Promise.all([state.saveSets(ids[i],sets),state.toggleExercise(ids[i],false)]);
    assert(saved && toggled,'Save or toggle failed');
    assert.equal(byId(ids[i]).is_completed,1);
    assert.deepEqual(readSets(byId(ids[i]),sets.length),sets);
    return toggled.feedback;
  };
  return {plan,ids,open,record,dates};
}
async function scenario(name,logs,expected,options) {
  const {ids,record}=await setup(options);
  const results=[];
  for (const [i,sets] of logs.entries()) {
    const weight=value(ids[i]);
    const feedback=await record(i,sets);
    const next=value(ids[i===2?4:i+1]); // Week four is a deload
    assert.equal(next,expected[i],name+' week '+(i+1));
    assert.equal(value(ids[i]),weight,'Must preserve the workout performed');
    assert(value(ids[3])<=112.5 || options);
    results.push({week:i+1,weight,sets,next,reason:feedback?.reason||'No adjustment'});
  }
  scenarios.push({name,results});
  log('PASS',name,results.map(r=>r.next).join(' → '));
}
// Render the actual Today screen and one row with lightweight React Native
// hooks. Trigger both input blurs followed immediately by a completion tap.
async function exerciseRowTest() {
  const babel=require('@babel/core');
  const hooks=[],pending=[];
  let cursor=0;
  const react={
    useState(initial){
      const i=cursor++;
      if (!(i in hooks)) hooks[i]=typeof initial==='function'?initial():initial;
      return [hooks[i],v=>{hooks[i]=typeof v==='function'?v(hooks[i]):v;}];
    },
    useRef(value){const i=cursor++;return hooks[i]??={current:value};},
    useEffect:fn=>fn(),useCallback:fn=>fn,
    createElement:(type,props,...children)=>({type,props,children:children.flat(Infinity)}),
  };
  const compile=(name,imports)=>{
    const mod={};
    const {code}=babel.transformFileSync(require.resolve(name),{configFile:false,babelrc:false,
      plugins:['@babel/plugin-transform-react-jsx','@babel/plugin-transform-modules-commonjs']});
    new Function('require','exports',code)(id=>imports[id]||{},mod);
    return mod;
  };
  const units=compile('../src/utils/units',{react,'../data/accountStorage':load('../src/data/accountStorage'),
    'react-native':{Dimensions:{get:()=>({width:390})}}});
  const screen=compile('../src/screens/TodayWorkout',{
    react,'react-native':{View:'view',TextInput:'input',TouchableOpacity:'button',Text:'text',
      StyleSheet:{create:x=>x},PanResponder:{create:()=>({})}},
    '@react-navigation/native':{useFocusEffect(){}},
    '../data/animatedGuides':{animatedGuides:{}},'../utils/units':units,
    '../core/planDates':load('../src/core/planDates'),'../core/loadFeedback':load('../src/core/loadFeedback'),
    '../core/planAccess':load('../src/core/planAccess'),'../core/phaseCalculator':load('../src/core/phaseCalculator'),
    '../store/useSubscriptionStore':selector=>selector({canUse:()=>true}),
    '../store/useWorkoutStore':()=>{const state=store.getState(),tracked={...state};
      for(const name of ['toggleExercise','saveSets','saveNotes']) tracked[name]=(...args)=>pending.push(state[name](...args));
      return tracked;}
  });
  const nodes=n=>n?.children?[n,...n.children.flatMap(nodes)]:[];
  for(const metric of [false,true]){
    await units.setUnits(metric?'metric':'imperial');
    const {ids,open}=await setup();
    await open(0);
    hooks.length=0;
    function draw(){
      cursor=0;
      const row=nodes(screen.default({})).find(n=>n.props?.exercise?.id===ids[0]);
      if (row) return nodes(row.type(row.props));
    }
    draw();
    draw().find(n=>n.type==='button').props.onPress();
    const elements=draw();
    const inputs=elements.filter(n=>n.type==='input');
    assert.equal(inputs.length,7);
    inputs[0].props.onEndEditing({nativeEvent:{text:'2'}});
    inputs[1].props.onEndEditing({nativeEvent:{text:metric?'56.7':'125'}});
    inputs[6].props.onEndEditing({nativeEvent:{text:'Reduced the first set'}});
    elements.find(n=>n.type==='button' && n.props.hitSlop && !n.props.accessibilityLabel).props.onPress();
    assert((await Promise.all(pending.splice(0))).every(Boolean));
    const saved=byId(ids[0]);
    assert.equal(saved.actual_weight,'125');
    assert.equal(saved.actual_reps,'2');
    assert.equal(saved.notes,'Reduced the first set');
    assert.equal(saved.is_completed,1);
    assert.equal(value(ids[1]),100);
    assert.deepEqual(readSets(saved,3),[set(2,125),set(''),set('')]);
  }
  log('PASS Today input events in pounds and kilograms, immediate completion, notes, set positions and recommendation');
}
async function run(){
  await data.initDatabase();
  // Simulate an existing install using only this test's in-memory SQLite handle.
  const old=await setup();
  await data.completeExercise(old.ids[0],'145 lb','10,9,8');
  for (const field of ['logged_sets','planned_weight','adaptive_weight','planned_reps','adaptive_reps'])
    sql.exec('ALTER TABLE plan_exercises DROP COLUMN '+field);
  await data.initDatabase();
  await data.initDatabase();
  const migrated=byId(old.ids[0]);
  assert.equal(migrated.actual_reps,'10,9,8');
  assert.equal(migrated.actual_weight,'145 lb');
  assert.equal(migrated.logged_sets,null);
  assert.equal(migrated.adaptive_reps,null);
  assert.deepEqual(readSets(migrated,3),[set(10,145),set(9,145),set(8,145)]);
  assert.equal(value(old.ids[1]),150);
  log('PASS in-place upgrade and second launch preserve legacy working sets and planned loads');
  await exerciseRowTest();
  {
    const {ids,open}=await setup();
    await open(0);
    const s=store.getState();
    const saving=s.saveSets(ids[0],[set(2)]);
    await s.completeDay(s.todayWorkout.id);
    assert(await saving);
    assert.equal(byId(ids[0]).is_completed,1);
    assert.equal(value(ids[1]),120);
    assert.equal(byId(ids[1]).is_completed,0);
    log('PASS completing the workout immediately after entering reps saves the miss');
  }
  await scenario('150 × 2 instead of 10, then two successes',[[set(2)],full(10,120),full(10,120)],[120,120,125]);
  await scenario('Small miss on one set',[[set(10),set(10),set(9)]],[145]);
  await scenario('Repeated misses',[full(6),full(5,135),full(2,120)],[135,120,95]);
  await scenario('One good day is not a trend',[full()],[150]);
  await scenario('Three clean weeks',[full(),full(),full(10,155)],[150,155,155]);
  await scenario('Partial success cannot earn an increase',[full(),[set(10)]],[150,150]);
  await scenario('Manual reduction with full reps',[full(10,125),full(10,125),full(10,130)],[125,130,130]);
  await scenario('Mixed loads across sets',[[set(10),set(10,135),set(10,125)]],[125]);
  await scenario('Unentered heavier sets ignored',[[set(10,125),set(''),set('')]],[125]);
  await scenario('Equipment cap',[full(),full()],[150,150],{cap:150});
  await scenario('Dumbbells move in small steps',[full(10,20),full(10,20),full(10,22.5)],[20,22.5,22.5],
    {id:'db_floor_press',weight:20,cap:25,block:'ACCESSORIES'});
  await scenario('Timed WOD stays independent',[full(2)],[150],{block:'WOD',timed:true});
  await scenario('Accidental extra zero',[full(10,1500)],[150]);
  await scenario('Accidental missing zero',[full(10,15)],[150]);
  await scenario('Zero completed reps',[[set(0)]],[120]);
  await scenario('Incomplete exercise with no logged sets',[[]],[150]);
  await scenario('Over-target reps do not produce a big jump',[full(15),full(14)],[150,155]);
  await scenario('Heavier weight and a failed set',[[set(2,170)]],[120]);
  await scenario('Two heavier successful days earn one step',[full(10,170),full(10,170)],[150,155]);
  {
    const {ids,record}=await setup({id:'wall_push_ups'});
    for (const id of ids) sql.prepare("UPDATE plan_exercises SET weight='BW',sets='2x6',reps='6' WHERE id=?").run(id);
    await record(0,[set(6,'BW'),set(6,'BW')]);
    assert.equal(byId(ids[1]).sets,'2x6');
    await record(1,[set(6,'BW'),set(6,'BW')]);
    assert.equal(byId(ids[2]).sets,'2x7');
    assert.equal(byId(ids[2]).reps,'7');
    await record(2,[set(4,'BW')]);
    assert.equal(byId(ids[4]).sets,'2x4');
    assert.equal(byId(ids[4]).exercise_id,'wall_push_ups');
    log('PASS bodyweight progression preserves support and adjusts both sets and rep display');
  }
  {
    const {ids,record,open}=await setup();
    await record(0,[set(2)]);
    assert.equal(value(ids[1]),120);
    await store.getState().saveSets(ids[0],[set(2)]);
    assert.equal(value(ids[1]),120);
    await store.getState().saveSets(ids[0],full());
    assert.equal(value(ids[1]),150);
    await store.getState().saveSets(ids[0],[set(2)]);
    await store.getState().toggleExercise(ids[0],true);
    assert.equal(value(ids[1]),150);
    await store.getState().toggleExercise(ids[0],false);
    await store.getState().saveNotes(ids[0],'Testing a correction');
    await open(0);
    assert.equal(byId(ids[0]).actual_reps,'2');
    assert.equal(byId(ids[0]).notes,'Testing a correction');
    assert.equal(value(ids[1]),120);
    await store.getState().saveSets(ids[0],full(10,15));
    assert.equal(value(ids[1]),150);
    log('PASS save order, reopen, edits, undo and repeated taps');
  }
  {
    const other=await setup();
    const {ids,record}=await setup();
    sql.prepare("UPDATE plan_exercises SET actual_reps='9' WHERE id=?").run(ids[1]);
    sql.prepare('UPDATE plan_exercises SET is_completed=1 WHERE id=?').run(ids[2]);
    sql.prepare("UPDATE plan_exercises SET swapped_from='db_bench_press' WHERE id=?").run(ids[4]);
    sql.prepare("UPDATE plan_exercises SET weight='110 lb' WHERE id=?").run(ids[5]);
    await record(0,[set(2)]);
    assert.deepEqual(ids.slice(1,5).map(value),[150,150,95,150]);
    assert.equal(value(other.ids[1]),150);
    assert(value(ids[5])<=115);
    sql.prepare("UPDATE plan_exercises SET weight='90 lb' WHERE id=?").run(ids[6]);
    await store.getState().saveSets(ids[0],full());
    assert.equal(value(ids[6]),90);
    log('PASS independent plans, deloads, partial logs, finished work and explicit swaps are protected');
  }
  {
    const {ids,record}=await setup();
    await record(3,[set(2,110)]);
    assert.equal(value(ids[4]),150);
    const historical={date:day0,exercise_id:'bench_press',reps:'10',actual_reps:'10',actual_weight:'150',week_number:1,is_completed:1};
    assert.equal(recommendations([historical,historical]).get('bench_press').next,150);
    for (const bad of ['SKIP','-1','2x3','999','NaN']) assert.equal(performance({...historical,actual_reps:bad}),null);
    log('PASS deload logging, same-date duplicates, skip and malformed entries');
  }
  const template=load('../src/core/testProfiles').TEST_PROFILES.spartan_intermediate.profile;
  const assessed=[];
  const inputs=[
    {push:'wall',squat:'support',floor:'avoid',walk:'short',recent:'new',pull:'none'},
    {push:'incline',squat:'free',floor:'ok',walk:'medium',recent:'break'},
    {push:'knees',squat:'none',floor:'ok',walk:'long',recent:'active'},
    {push:'few',squat:'free',floor:'ok',recent:'active'},
    {push:'none',squat:'none',floor:'avoid',walk:'short',recent:'new'},
    {push:'many',squat:'free',floor:'ok',walk:'long',recent:'active'},
  ];
  const movements=plan=>sql.prepare('SELECT d.date,d.title,d.week_number,b.name AS block,e.* FROM plan_days d JOIN plan_blocks b ON d.id=b.plan_day_id JOIN plan_exercises e ON b.id=e.plan_block_id WHERE d.plan_id=? ORDER BY d.date,b.sort_order,e.sort_order').all(plan);
  for (const [i,assessment] of inputs.entries()) {
    const p={...template,assessment,sex:'female',weight:255,bmi:37,experience:'beginner',trainingDays:[0,2,4],trainingDaysPerWeek:3,
      sessionDuration:30,planWeeks:4,planStartDate:day0,workingWeights:{},equipment:['outdoor'],equipmentDetails:{},workoutStyles:['bodyweight'],
      goals:['general_fitness'],additionalNotes:'',exclusions:[],hasRaceDate:false};
    const plan=await generateAIPlan(p);
    const moves=movements(plan.planId);
    const ids=[...new Set(moves.map(e=>e.exercise_id))];
    const variant=['wall_push_ups','incline_push_ups','knee_push_ups','push_ups',null,'push_ups'][i];
    if (variant) assert(ids.includes(variant),variant+' missing from '+ids);
    if (assessment.floor==='avoid') assert(!ids.some(x=>/^(plank|push_ups|glute_bridge|dead_bug|bird_dog|sit_ups|pigeon_pose|hip_90_90|inchworm|bear_crawl|thoracic_rotation|cat_cow|clam_shells|fire_hydrants)$/.test(x)),ids.join(','));
    if (assessment.squat==='none') assert(!ids.some(x=>/squat|lunge/.test(x)));
    if (assessment.push==='none') assert(!ids.some(x=>/push|press/.test(x)));
    if (assessment.squat==='support') assert(ids.includes('supported_squat')&&!ids.includes('air_squats'));
    if (assessment.push==='few') assert(moves.filter(e=>e.exercise_id==='push_ups').every(e=>Number(e.reps)<=1));
    assessed.push({assessment,ids});
  }
  log('PASS',assessed.length,'assessment combinations including limited floor, squat and pushing capacity');
  const p={...template,planStartDate:day0,hasRaceDate:false,planWeeks:0,additionalNotes:'',goals:['get_stronger'],
    workoutStyles:['traditional'],workingWeights:{bench:'150'},equipmentDetails:{barbell:{maxWeight:'225'}}};
  storage.set('userProfile',JSON.stringify(p));
  const program=await generateAIPlan(p);
  store.setState({currentPlanId:program.planId});
  const bench=()=>movements(program.planId).filter(e=>e.exercise_id==='bench_press'&&e.block==='MAIN LIFTS');
  const trace=[];
  for(let week=1;week<=3;week++) {
    const row=bench().find(e=>e.week_number===week);
    assert(row,'Missing generated bench in week '+week);
    await store.getState().loadWorkoutForDate(row.date);
    const w=parseFloat(row.weight), reps=Number(row.reps);
    const sets=week===1?[set(2,w)]:Array.from({length:parseInt(row.sets)},()=>set(reps,w));
    assert(await store.getState().saveSets(row.id,sets));
    assert(await store.getState().toggleExercise(row.id,false));
    const next=bench().find(e=>e.week_number>week && !e.title.includes('DELOAD'));
    assert(next && parseFloat(next.weight)<=w+5);
    if (week===1) assert(parseFloat(next.weight)<w);
    trace.push({week,weight:w,reps,sets,next:parseFloat(next.weight)});
  }
  assert(trace[2].next>trace[2].weight,'No progress after two clean exposures');
  log('PASS three weeks on a generated ongoing plan',trace.map(t=>t.weight+' → '+t.next).join(', '));
  // Repeated successes over multiple blocks. An extension must not reset a
  // missed target or schedule calendar-only jumps above earned progress.
  const extended=[];
  for(let week=4;week<=20;week++){
    if (week===13) await generateAIPlan(p,null,program);
    const row=bench().find(e=>e.week_number===week);
    assert(row,'Missing bench in week '+week);
    assert(parseFloat(row.weight)<=225);
    if (row.title.includes('DELOAD')) continue;
    const weight=parseFloat(row.weight);
    await store.getState().loadWorkoutForDate(row.date);
    const sets=Array.from({length:parseInt(row.sets)},()=>set(week===11?2:Number(row.reps),weight));
    assert(await store.getState().saveSets(row.id,sets));
    assert(await store.getState().toggleExercise(row.id,false));
    const prev=extended.at(-1);
    if (prev) assert(weight<=prev.weight+5,'Jumped too far between weeks '+prev.week+' and '+week);
    extended.push({week,weight});
  }
  assert(extended.find(r=>r.week===13).weight<extended.find(r=>r.week===11).weight);
  assert(extended.at(-1).weight>=extended.find(r=>r.week===13).weight+10,
    'Multiple clean weeks must earn more than one increase after a reset');
  log('PASS generated ongoing plan through week 20',extended.map(x=>x.weight).join(', '));
  if (process.argv[2]) fs.writeFileSync(process.argv[2],JSON.stringify({scenarios,assessed,trace,extended},null,2));
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>sql.close());
