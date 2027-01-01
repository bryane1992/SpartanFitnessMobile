// Run from the repo root with Node 22.13+. Local SQLite + app stores, no user files.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const babel = require('@babel/core');
const createRuntime = require('./offline-runtime.cjs');
const start = performance.now();
const print = console.log;
console.log = () => {};
global.fetch = async () => {throw Error('Logging sweep is offline');};

// At 10pm local the UTC date is tomorrow. Include the spring clock change.
process.env.TZ = 'America/New_York';
const RealDate = Date;
let today;
global.Date = class extends RealDate {
  constructor(...args) {super(...(args.length ? args : [Date.now()]));}
  static now() {return RealDate.parse(today+'T22:00:00');}
};
const report = {accounts:0, weeks:0, passed:0, failed:0, groups:{}, failures:[]};
let group;
function check(label,actual,expected) {
  const bucket=report.groups[group] ??= {passed:0,failed:0};
  try {
    assert.deepEqual(actual,expected);
    bucket.passed++; report.passed++;
  } catch (e) {
    bucket.failed++; report.failed++;
    if (report.failures.length<50) report.failures.push({group,label,actual,expected});
  }
}
async function account(name,fn) {
  group=name;
  today='2026-03-01';
  const {load,sql,storage}=createRuntime();
  report.accounts++;
  try {
    const db=load('../src/data/database');
    const store=load('../src/store/useWorkoutStore').default;
    const stats=load('../src/store/usePerformanceStore').default;
    const {addDays,weekday}=load('../src/core/planDates');
    await db.initDatabase();
    const planId='logging-'+report.accounts;
    store.setState({currentPlanId:planId});
    async function day(date,weekNumber=1,options={}) {
      const {id='bench_press',weight='150 lb',name='MAIN LIFTS',type='COMPOUND',cap='20 min',sets='3x10'}=options;
      const dayId=await db.savePlanDay({planId,date,weekNumber,dayOfWeek:weekday(date),phase:'build',
        title:options.title||'Training',focus:'test',color:'#fff'});
      const block=await db.savePlanBlock({planDayId:dayId,name,type,timeCap:cap,sortOrder:0,isAmrap:type!=='COMPOUND'});
      const row=await db.savePlanExercise({planBlockId:block,exerciseId:id,sortOrder:0,weight,sets,reps:sets.split('x')[1],rest:'60s',notes:null});
      return {date,dayId,block,row};
    }
    const read=row=>sql.prepare('SELECT * FROM plan_exercises WHERE id=?').get(row);
    await fn({load,db,storage,stats,store,addDays,day,read,planId,sql});
  } finally {sql.close();}
}

const makeSets=(reps,weight)=>reps.map((r,i)=>({weight:String(Array.isArray(weight)?weight[i]:weight),reps:String(r)}));
async function liftCycle({db,storage,store,stats,addDays,day,read,load},id,base,cap,units) {
  const gear=id.startsWith('db_')?'dumbbells':'barbell';
  storage.set('userProfile',JSON.stringify({equipmentDetails:{[gear]:{maxWeight:String(cap)}}}));
  await load('../src/utils/units').setUnits(units);
  const dates=[];
  for (let i=0;i<=12;i++) dates.push(await day(addDays(today,i*7),i+1,{id,weight:base+' lb'}));
  const state=store.getState();
  let expected=base, best=0,bestDate,prior;
  for (const [i,kind] of ['hit','hit','hit','near','partial','reduced','hit','hit','zero','hit','hit','hit'].entries()) {
    report.weeks++;
    const {row,date,dayId}=dates[i];
    const tag=[id,base,cap,units,i+1,kind].join(' ');
    today=date;
    await state.loadWorkoutForDate(date);
    check(tag+' prescription',read(row).weight,expected+' lb');
    const step=expected>=50?5:expected>=10?2.5:1;
    const light=expected-step;
    const reps={near:[10,10,9],partial:[10,'',''],zero:[10,10,0]}[kind]||[10,10,10];
    const weights=kind==='reduced'?[expected,light,light]:[expected,expected,expected];
    const sets=makeSets(reps,weights);
    const [saved,done]=await Promise.all([state.saveSets(row,sets,id),state.toggleExercise(row,false,id)]);
    check(tag+' concurrent save',!!(saved&&done),true);
    await state.completeDay(dayId);
    const result=read(row);
    check(tag+' saved sets',JSON.parse(result.logged_sets),sets);
    check(tag+' best performed load',result.actual_weight,String(expected));
    check(tag+' original prescription',result.weight,expected+' lb');
    if(expected>best) {best=expected;bestDate=date;}
    const records=await db.getPersonalRecords();
    check(tag+' PR date',records.map(p=>[p.exercise_id,p.best_weight,p.date]),[[id,best,bestDate]]);
    const next=kind==='near'||kind==='reduced'?light:
      kind==='zero'?Math.min(light,Math.round(expected*.8/step)*step):
      kind==='hit'&&prior?.kind==='hit'&&prior.weight>=expected?Math.min(expected+step,cap):expected;
    check(tag+' next',read(dates[i+1].row).weight,next+' lb');
    prior={kind,weight:expected};
    expected=next;
  }
  await stats.getState().loadDashboard();
  await stats.getState().loadExerciseHistory(id);
  const s=stats.getState();
  check('dashboard PR',s.personalRecords.map(p=>[p.exercise_seed_id,p.best_weight,p.date]),[[id,best,bestDate]]);
  check('dashboard dates',s.selectedExerciseHistory.map(e=>e.date),dates.slice(0,-1).reverse().map(e=>e.date));
  check('completed sessions',[s.completedWorkouts,s.exercisesLogged],[12,12]);
}

// Lightweight RN stubs for text, styles and tab actions. The screen, store
// selectors, conversion helpers and SQLite data are the app's implementations.
const compiled=babel.transformFileSync(require.resolve('../src/screens/PerformanceTracker'),{
  babelrc:false,configFile:false,plugins:['@babel/plugin-transform-react-jsx','@babel/plugin-transform-modules-commonjs']
}).code;
async function render({load,stats,db},tab,units='imperial') {
  const mod={},hooks=[];
  let cursor=0;
  const react={
    useCallback:fn=>fn,useState(initial){
      const i=cursor++;
      if(!(i in hooks)) hooks[i]=initial;
      return [hooks[i],v=>{hooks[i]=v;}];
    },
    createElement:(type,props,...children)=>({type,props,children:children.flat(Infinity)})
  };
  const unitHelpers=load('../src/utils/units');
  await unitHelpers.setUnits(units);
  await stats.getState().loadDashboard();
  const imports={react,'react-native':{View:'view',Text:'text',StyleSheet:{create:x=>x},TouchableOpacity:'button'},
    '@react-navigation/native':{useFocusEffect(){}},'../data/database':db,'../utils/units':unitHelpers,
    '../store/usePerformanceStore':()=>stats.getState(),'../store/useSubscriptionStore':fn=>fn({canUse:()=>true})};
  new Function('require','exports',compiled)(id=>imports[id]||{},mod);
  const nodes=n=>n?.children?[n,...n.children.flatMap(nodes)]:[];
  const draw=()=>{cursor=0;return nodes(mod.default());};
  draw().find(n=>n.type==='button'&&nodes(n).some(t=>t.children.includes(tab))).props.onPress();
  const text=draw().filter(n=>n.type==='text');
  return text.map(n=>({text:n.children.join(''),color:[n.props?.style].flat().filter(Boolean).at(-1)?.color}));
}

async function history(ctx) {
  const {db,day,store,stats,addDays,read,planId}=ctx;
  const state=store.getState();
  const older=await day(addDays(today,-13)), recent=await day(addDays(today,-6),2), current=await day(today,3);
  await db.completeExercise(older.row,'145 lb','10,10,10');
  await db.completeExercise(recent.row,'135 lb','10,10,9');
  const delta=(await db.getWeekOverWeekLifts())[0];
  check('local calendar boundaries',[delta?.lastWeek,delta?.thisWeek,delta?.delta],[145,135,-10]);
  await state.loadWorkoutForDate(today);
  await state.saveSets(current.row,makeSets([0,8,''],[230,165,250]));
  check('draft not a record',(await db.getPersonalRecords())[0]?.best_weight,145);
  check('draft visible in log',(await db.getWorkoutLog())[0]?.partial,true);
  check('stale edit rejected',!!await state.saveSets(current.row,makeSets([10],300),'push_ups'),false);
  check('stale edit no mutation',read(current.row).actual_weight,'165');
  await state.completeDay(current.dayId);
  check('zero and unperformed loads excluded',(await db.getPersonalRecords())[0]?.best_weight,165);
  await state.saveSets(current.row,makeSets([10,10,10],140));
  const pr=async()=> (await db.getUnifiedPersonalRecords()).map(p=>[p.best_weight,p.date]);
  check('corrected PR',await pr(),[[145,older.date]]);
  const custom=await db.saveCustomSession({date:addDays(today,-3),entries:[{exercise_seed_id:'bench_press',exercise_name:'Bench Press',weight_lbs:162.5,sets:3,reps:8}]});
  check('custom wins',await pr(),[[162.5,addDays(today,-3)]]);
  await db.deleteCustomSession(custom);
  check('deleted custom removed',await pr(),[[145,older.date]]);
  await stats.getState().searchExercises('Bench Press');
  await stats.getState().loadExerciseHistory('bench_press');
  const panel=await render(ctx,'PRs');
  check('search shows one history panel with actual reps',panel.filter(t=>t.text==='10/10/9'&&t.color==='#FF4136').length,1);
  const skip=await day(addDays(today,-1),3);
  await db.completeExercise(skip.row,'300 lb','SKIP');
  check('skip not a record',await pr(),[[145,older.date]]);
  await db.deletePlan(planId);
  check('PR after replacement',await pr(),[[145,older.date]]);
  check('archived history',(await db.getUnifiedExerciseHistory('bench_press')).map(e=>e.date),[today,recent.date,older.date]);
  check('archived day in log',(await db.getWorkoutLog())[0]?.archived,true);
  check('replaced plan edit rejected',!!await state.saveSets(current.row,makeSets([8],170)),false);
}

async function bodyweight(ctx) {
  const {db,day,store,stats,addDays,read}=ctx;
  const state=store.getState(),dates=[];
  for(let i=0;i<5;i++) dates.push(await day(addDays(today,i*7),i+1,{id:'push_ups',weight:'BW'}));
  for(const [i,reps] of [[10,10,10],[10,10,10],[11,11,7],[7,'','']].entries()) {
    report.weeks++;
    const {date,row,dayId}=dates[i];
    today=date;
    await state.loadWorkoutForDate(today);
    await state.saveSets(row,makeSets(reps,'BW'));
    await state.completeDay(dayId);
    check('bodyweight next reps '+i,read(dates[i+1].row).sets,['3x10','3x11','3x7','3x7'][i]);
  }
  check('no weight records',await db.getUnifiedPersonalRecords(),[]);
  await stats.getState().loadExerciseHistory('push_ups');
  check('bodyweight reps',stats.getState().selectedExerciseHistory.map(r=>r.reps),['7','11,11,7','10,10,10','10,10,10']);
  const panel=await render(ctx,'PRs');
  check('partial not shown as all targets hit',panel.some(t=>t.text==='7'&&t.color==='#01FF70'),false);
  const reply=await ctx.load('../src/core/coachHistory').personalRecordReply('What is my push-up PR?');
  check('bodyweight best set',reply.includes('11 reps in one bodyweight set'),true);
}

async function runs(ctx) {
  const {db,addDays}=ctx;
  for(let i=0;i<22;i++) {
    const date=addDays(today,i*7),totalTime=i===21?539.9:660-i*5;
    await db.saveRunHistory({date,runType:'TEMPO',totalTime,totalDistance:1,avgPace:totalTime/60,splits:'[]'});
    report.weeks++;
  }
  const history=await db.getRunHistory(50),weeks=await db.getRunProgression();
  check('all sessions',(await db.getRunStats()).totalRuns,22);
  check('latest 16 weeks',weeks.map(w=>w.avg_pace),history.slice(0,16).reverse().map(e=>e.avg_pace));
  const panel=await render(ctx,'RUNS');
  check('carry rounded seconds',panel.some(t=>t.text.endsWith(':60')),false);
  check('faster shown green',panel.some(t=>t.text.includes('→')&&t.color==='#01FF70'),true);
  const metric=await render(ctx,'RUNS','metric');
  check('metric run',metric.some(t=>t.text==='1.61 km'),true);
  check('metric pace',metric.some(t=>t.text.includes('/km')),true);
}

async function wods(ctx) {
  const {db,day,addDays}=ctx;
  for(const [id,type,results,best] of [['fran','FOR TIME',['10:01','8:35','9:20','DNF'],'8:35'],
    ['cindy','AMRAP',['8+9','8+12','7+19'],'8+12'],['reps','FOR REPS',['90','120','95'],'120']]) {
    for(const score of results) await db.saveWodResult(id,score,type,true,'fixture');
    await db.saveWodResult(id,type==='FOR TIME'?'4:00':'300',type,false,'scaled');
    check(type+' numeric best RX',(await db.getWodBestScore(id,true))?.score,best);
    check(type+' latest first',(await db.getWodHistory(id))[0].notes,'scaled');
  }
  const rows=[
    ['BENCHMARK · ANNIE','FOR TIME','50-40-30-20-10 · 15 min cap','0',570],
    ['RETEST · ANNIE','FOR TIME','50-40-30-20-10 · 15 min cap','0',510],
    ['WOD · HELEN','FOR TIME','3 rounds · 20 min cap','2',350],
    ['WOD · HELEN','FOR TIME','3 rounds · 20 min cap','3',595],
    ['WOD · HELEN','FOR TIME','3 rounds · 20 min cap','2',1200],
    ['WOD · CINDY','AMRAP','20 min','5+3',1200],
    ['WOD · CINDY','AMRAP','20 min','5+11',1200],
    ['WOD · EMOM','EMOM','15 min','10',900]
  ];
  for (const [i,[name,type,cap,score,time]] of rows.entries()) {
    const {block,dayId}=await day(addDays(today,i*7),i+1,{name,type,cap});
    await db.saveAmrapRounds(block,score,time);
    await db.completeDay(dayId);
    report.weeks++;
  }
  check('AMRAP excludes EMOM',(await db.getWodStats()).bestAmrap?.wod_name,'WOD · CINDY');
  const log=await db.getWorkoutLog();
  check('rounds and reps preserved',log[1].scores[0]?.includes('5 rounds + 11 reps'),true);
  const panel=await render(ctx,'WODs');
  const times=panel.flatMap((n,i)=>n.text==='BEST TIME'?[panel[i+1]?.text]:[]);
  check('fastest completed retests only',times,['8:30','9:55']);
  check('AMRAP ties use extra reps',panel.some(t=>t.text==='5 rounds + 11 reps'),true);
  check('cap shown',panel.some(t=>t.text==='Time cap reached'),true);
  const records=async()=> (await db.getPlanWodRecords()).map(r=>[r.wod_name,r.score,r.date]);
  const expected=[['ANNIE','8:30',addDays(today,7)],['HELEN','9:55',addDays(today,21)],['CINDY','5 rounds + 11 reps',addDays(today,42)]];
  check('record scores and dates',await records(),expected);
  const reply=ctx.load('../src/core/coachHistory').personalRecordReply;
  check('library RX',await reply('What was my Fran RX PR?'),'Personal records · FRAN · library RX · 8:35 · '+today);
  check('library scaled',await reply('What was my Fran scaled PR?'),'Personal records · FRAN · library scaled · 4:00 · '+today);
  check('uncapped time found',(await reply('What was my best time for Annie?')).includes('8:30'),true);
  check('library and plan separate',(await reply('My Cindy PR?')).split('\n').length,3);
  await db.deletePlan('logging-'+report.accounts);
  check('archived plan records retained',await records(),expected);
  check('archived score preserved',(await db.getWorkoutLog())[1].scores[0]?.includes('5 rounds + 11 reps'),true);
}

async function corrections({db,load,day,addDays,stats,store,sql,read,planId}) {
  const first=await day(addDays(today,-14)),second=await day(addDays(today,-7)),current=await day(today);
  const state=store.getState();
  await state.loadWorkoutForDate(today);
  await db.completeExercise(second.row,'150','8,9,10');
  await db.completeExercise(first.row,'150 lb','8,10,10');
  const reply=load('../src/core/coachHistory').personalRecordReply;
  check('first earned date',await reply('When did I hit my bench PR?'),'Personal records · Bench Press · 150 lb · '+first.date);
  const answer=await reply('What is my latest PR?');
  check('latest record date on tie',answer.endsWith(first.date),true);
  for(const [weight,reps] of [['999 foo','10'],['999','0,0,0'],['BW','15'],['-200','4'],['900 lb','SKIP']]) {
    await db.completeExercise(current.row,weight,reps);
    check('reject invalid '+weight+' '+reps,(await db.getPersonalRecords())[0]?.best_weight,150);
    const lift=(await db.getWeekOverWeekLifts())[0];
    check('no invented weekly delta '+weight,[lift?.lastWeek,lift?.thisWeek,lift?.delta],[150,null,null]);
    check('no invented strength gain '+weight,(await db.getBiggestStrengthGains()).length,0);
  }
  check('skip-only workout not counted',(await db.getWorkoutStats()).completedWorkouts,2);
  for(const n of [-7,-6,0,1]) await db.saveCustomSession({date:addDays(today,n),entries:[{exercise_name:'Ride',category:'cardio',duration_minutes:15}]});
  const summary=await db.getWeeklyActivitySummary();
  check('rolling seven local days and no future sessions',[summary.planSessions,summary.customSessions,summary.customCardioMinutes],[0,2,30]);
  const other=await day(addDays(today,1),4,{id:'deadlift'});
  sql.prepare('UPDATE plan_days SET plan_id=? WHERE id=?').run('other-plan',other.dayId);
  check('wrong plan save',!!await state.saveSets(other.row,makeSets([10],200)),false);
  check('no write to wrong plan',read(other.row).logged_sets,null);
  await state.completeDay(other.dayId);
  check('wrong plan day untouched',sql.prepare('SELECT is_completed FROM plan_days WHERE id=?').get(other.dayId).is_completed,0);
  const accountStorage=load('../src/data/accountStorage');
  const account=accountStorage.activeAccount;
  const pending=state.saveSets(current.row,makeSets([6],270));
  accountStorage.activeAccount=()=>({filename:'other.db'});
  check('pending write rejected on account change',!!await pending,false);
  accountStorage.activeAccount=account;
  check('unrelated row untouched',read(current.row).logged_sets,null);
  const before=sql.prepare('SELECT total_changes() n').get().n;
  for (const message of ['What’s my squat PR?','What’s my incline bench PR?','What was my best 10K?','What was my record for Foobar?']) {
    check('unknown '+message,(await reply(message))?.includes('matching result'),true);
  }
  for (const message of ['Change my workout','Help me beat my bench PR','I want to improve my 5K PR','Record my workout','What was my last workout?','What is the best exercise for legs?'])
    check('no record intent '+message,await reply(message),null);
  check('read-only replies',sql.prepare('SELECT total_changes() n').get().n,before);
  const slow=db.getUnifiedExerciseHistory;
  let resolve;
  db.getUnifiedExerciseHistory=()=>new Promise(done=>{resolve=done;});
  const old=stats.getState().loadExerciseHistory('deadlift');
  db.getUnifiedExerciseHistory=slow;
  await stats.getState().loadExerciseHistory('bench_press');
  resolve([{reps:'123'}]);
  await old;
  check('late history ignored',stats.getState().selectedExerciseHistory[0]?.reps,'8,9,10');
  await db.deletePlan(planId);
  const fixture=sql.prepare('INSERT INTO workout_history(date,snapshot) VALUES (?,?)');
  fixture.run(today,'{invalid');
  check('broken snapshot does not hide valid history',(await db.getPersonalRecords())[0]?.best_weight,150);
}

async function recordTimes({db,load,day,addDays}) {
  const reply=load('../src/core/coachHistory').personalRecordReply;
  for(const [i,[distance,seconds]] of [[3.1,900],[5/1.609344,1595],[3.11,1499],[3.11,1499],[3.11,0],[6.5,1799],[1,400],[10/1.609344,3610]].entries()) {
    await db.saveRunHistory({date:addDays(today,i-10),runType:'RACE_PACE',totalTime:seconds,totalDistance:distance,avgPace:seconds/60/distance,splits:'[]'});
  }
  for (const q of ['What’s my fastest 5K?','My 5 km PR?','Best time for a 5k run?'])
    check('matched whole run '+q,await reply(q),'Personal records · 5K run · 24:59 · '+addDays(today,-8));
  check('hour and minute formatting',await reply('When was my 10K PR?'),'Personal records · 10K run · 1:00:10 · '+addDays(today,-3));
  check('mile time',await reply('My fastest mile?'),'Personal records · 1 mile run · 6:40 · '+addDays(today,-4));
  check('no made-up split',(await reply('My 2 mile PR?')).includes('matching result'),true);
  const opts={name:'BENCHMARK · HELEN',type:'FOR TIME',cap:'3 rounds · 20 min cap',id:'kb_swings',weight:'40 lb',sets:'1x21'};
  for(const [i,[seconds,overrides]] of [[600,{}],[600,{}],[550,{weight:'30 lb'}],[480,{sets:'1x16'}],[500,{cap:'3 rounds · 15 min cap'}],[440,{}]].entries()) {
    const row=await day(addDays(today,i),i+1,{...opts,...overrides});
    await db.saveAmrapRounds(row.block,'3',seconds);
    if(i===5) await db.completeExercise(row.row,null,'SKIP');
    await db.completeDay(row.dayId);
  }
  const records=await db.getPlanWodRecords();
  check('WOD variant isolation, skip, tie date',records.map(r=>[r.date,r.score]),[[today,'10:00'],[addDays(today,2),'9:10'],[addDays(today,3),'8:00'],[addDays(today,4),'8:20']]);
  const generic=await day(addDays(today,9),10,{name:'WOD · AMRAP',type:'AMRAP',cap:'10 min'});
  for(const rounds of [5,'5.0']) {
    await db.saveAmrapRounds(generic.block,rounds,300);
    check('partial numeric log '+rounds,(await db.getWorkoutLog())[0].scores[0],'WOD · AMRAP · 5 rounds · 300 s');
  }
  await db.saveAmrapRounds(generic.block,'25+13',600);
  await db.completeDay(generic.dayId);
  check('generic circuit not a named record',(await reply('My WOD PRs?')).includes('25 rounds'),false);
  check('scheduled and tailored WOD variants',(await reply('My Helen PR?')).split('\n').length,4);
}

// Go through the actual Track controls, including the confirmation callback.
async function track({db,load}) {
  const {code}=babel.transformFileSync(require.resolve('../src/screens/ActivityLogger'),{
    babelrc:false,configFile:false,plugins:['@babel/plugin-transform-react-jsx','@babel/plugin-transform-modules-commonjs']
  });
  const units=load('../src/utils/units');
  await units.setUnits('metric');
  check('prescribed weight display unchanged',units.displayWeight('125 lb'),'55 kg');
  check('logged weight retains decimal',units.displayLoggedWeight('125 lb'),'56.7 kg');
  for (const n of [1,2.5,10,22.5,35,56.7,60.4,100,175,252.5]) {
    check('kg round trip '+n,units.displayLoggedWeight(units.parseInputWeight(String(n),'kg',true)),n+' kg');
  }
  const hooks=[];
  let cursor,finish;
  const react={
    useCallback:fn=>fn,useEffect(){},useRef:()=>({current:null}),
    useState(initial){
      const i=cursor++;
      if(!(i in hooks)) hooks[i]=typeof initial==='function'?initial():initial;
      return [hooks[i],v=>{hooks[i]=typeof v==='function'?v(hooks[i]):v;}];
    },
    createElement:(type,props,...children)=>({type,props,children:children.flat(Infinity)})
  };
  const imports={react,'react-native':{View:'view',Text:'text',TextInput:'input',TouchableOpacity:'button',
    Keyboard:{dismiss(){}},Platform:{OS:'ios'},StyleSheet:{create:x=>x},Vibration:{vibrate(){}},
    Alert:{alert(title,body,options){if(title==='Finish?') finish=options[1].onPress;}}},
    '@react-navigation/native':{useFocusEffect(){}},'../data/database':db,'../utils/units':units};
  const mod={};
  new Function('require','exports',code)(id=>imports[id]||{},mod);
  const nodes=n=>n?.children?[n,...n.children.flatMap(nodes)]:[];
  cursor=0;
  const manual=nodes(mod.default({})).find(n=>n.type?.name==='ManualMode').type;
  const draw=()=>{cursor=0;return nodes(manual({onSaved(){},recentSessions:[]}));};
  const tap=label=>draw().find(n=>n.type==='button'&&nodes(n).some(t=>t.children.includes(label))).props.onPress();
  const input=(i,text)=>draw().filter(n=>n.type==='input')[i].props.onChangeText(text);
  for(const [unit,weight,expected] of [['imperial','125.5',125.5],['metric','56,7',125]]) {
    await units.setUnits(unit);
    hooks.length=0;
    tap('START WORKOUT');
    tap('+ ADD EXERCISE');
    draw().find(n=>n.type?.name==='ExercisePicker').props.onAdd('Bench Press','bench_press','chest');
    check('Track input unit '+unit,draw().some(n=>n.children.includes(unit==='metric'?'KG':'LB')),true);
    input(0,weight); input(1,'10');
    tap('+ SET'); input(2,'250'); input(3,'0');
    tap('+ SET'); input(4,'300'); input(5,'');
    await units.setUnits(unit==='metric'?'imperial':'metric');
    tap('FINISH'); await finish();
    const session=(await db.getCustomSessions())[0];
    check('Track positive reps only '+unit,session.entries.map(e=>[e.weight_lbs,e.reps]),[[expected,'10,0']]);
    check('Track PR '+unit,(await db.getUnifiedPersonalRecords()).map(r=>r.best_weight),[expected]);
    await units.setUnits(unit);
    const result=await load('../src/core/coachHistory').personalRecordReply('What is my bench PR?');
    check('Track Charlie '+unit,result.includes(unit==='metric'?'56.7 kg':'125.5 lb'),true);
    await db.deleteCustomSession(session.id);
  }
}

async function main() {
  for(const [id,base] of [['bench_press',95],['bench_press',150],['bench_press',315],['db_bench_press',20],['db_bench_press',35]]) {
    for(const cap of [base,base+30]) for (const units of ['imperial','metric'])
      await account('weighted cycles',ctx=>liftCycle(ctx,id,base,cap,units));
  }
  await account('history',history);
  await account('bodyweight',bodyweight);
  await account('runs',runs);
  await account('WODs',wods);
  await account('corrections and isolation',corrections);
  await account('record times',recordTimes);
  await account('manual Track controls',track);
  await account('clean account',async ({db,load})=>{
    check('no inherited records',await db.getUnifiedPersonalRecords(),[]);
    check('no inherited runs',await db.getRunHistory(),[]);
    check('no inherited WODs',await db.getPlanWodRecords(),[]);
    check('no inherited replies',(await load('../src/core/coachHistory').personalRecordReply('My latest PR?')).includes('matching result'),true);
  });
  report.seconds=Number(((performance.now()-start)/1000).toFixed(2));
  fs.mkdirSync('.expo/logging-sweep',{recursive:true});
  fs.writeFileSync('.expo/logging-sweep/results.json',JSON.stringify(report,null,2)+'\n');
  print(report);
  if(report.failed) process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1;});
