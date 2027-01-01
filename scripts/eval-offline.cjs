// Node 22.13+; no network, accounts, API keys, or device database.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const babel = require('@babel/core');
const {load,sql,storage} = require('./offline-runtime.cjs')();
const log = console.log;
console.log = () => {};
let seed=42;
Math.random = () => (seed=seed*16807%2147483647)/2147483647;
let planRequests=0;
global.fetch=async()=>{planRequests++;throw new Error('Unexpected network request during local generation');};
// Run the real timer callbacks with a simulated clock and lightweight hook state.
function testTimer(finisher) {
  const source=babel.transformFileSync(path.resolve(__dirname,'../src/components/WodTimer.js'),{
    configFile:false,babelrc:false,plugins:['@babel/plugin-transform-react-jsx','@babel/plugin-transform-modules-commonjs']
  }).code;
  const native={StyleSheet:{create:x=>x},Vibration:{vibrate(){}},TouchableOpacity:'button',Text:'text',View:'view'};
  let slots=[],index=0,clock=0,tick;
  const react={
    createElement:(type,props,...children)=>({type,props,children}),
    useRef(value){const i=index++;return slots[i]??={current:value};},
    useState(value){const i=index++;slots[i]??=value;return [slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v;}];},
    useEffect(){}
  };
  const mod={};
  new Function('require','exports','Date','setInterval','clearInterval',source)(
    id=>id==='react'?react:native,mod,{now:()=>clock},f=>{tick=f;return 1;},()=>{tick=null;});
  const cases=finisher ? [[finisher.type,finisher.timeCap,0,900,0]] :
    [['AMRAP','20 min',0,1200,8],['FOR TIME','3 rounds · 20 min cap',3,1200,2],['EMOM','45 min',0,2700,0]];
  for(const [type,timeCap,targetRounds,seconds,rounds] of cases) {
    slots=[];clock=0;
    const scores=[];
    const render=()=>{
      index=0;
      return mod.default({type,timeCap,targetRounds,stations:finisher?.stations,onComplete:r=>scores.push(r)});
    };
    const press=label=>{
      const root=render();
      function visit(node) {
        if (node?.type==='button' && JSON.stringify(node.children).includes(label)) {
          node.props.onPress();return true;
        }
        return node?.children?.some(visit);
      }
      assert(visit(root),label);
    };
    press('START');
    if (finisher) {
      const order=['Dead Bug · 4 total','Plank · 10s','RECOVERY MINUTE'];
      for(let i=0;i<15;i++) {
        clock=i*60000;
        tick();
        assert(render().children.some(child=>child?.children?.includes(order[i%3])),order[i%3]);
      }
    }
    for(let i=0;i<rounds;i++){clock+=10000;tick();press(type==='AMRAP'?'ROUND':'COMPLETE ROUND');}
    clock=seconds*1000+6000;tick();
    assert.deepEqual(scores,[{elapsed:seconds,rounds}]);
    assert.equal(tick,null);
  }
  log(finisher?'PASS saved Belly Burner on Today, 15 station prompts with 5 recovery minutes and a 900-second cap':
    'PASS timer captures live rounds, clamps delayed ticks and stops at AMRAP, EMOM and for-time limits');
}
// Render the workout screen and its exercise rows with simulated hooks. A plan
// row's numeric ID is distinct from the exercise ID used by the media player.
function testWorkoutDemos(library, animatedGuides, recoveryDay=null) {
  const {code}=babel.transformFileSync(path.resolve(__dirname,'../src/screens/TodayWorkout.js'),{
    configFile:false,babelrc:false,plugins:['@babel/plugin-transform-react-jsx','@babel/plugin-transform-modules-commonjs']
  });
  const exercises=library.map((e,i)=>({ ...e, id:i+1, exercise_id:e.id }));
  exercises.push({id:1000,exercise_id:'remote',name:'Imported',gif_url:'https://fixture.invalid/demo.gif'});
  const workout=recoveryDay || {id:1,blocks:[
    {id:1,name:'WARM-UP',exercises:exercises.filter(e=>['inchworm','wall_angels','arm_circles'].includes(e.exercise_id))},
    {id:2,name:'Strength',exercises:exercises.slice(0,70)},
    {id:3,name:'WOD',is_amrap:1,exercises:exercises.slice(70)},
    {id:4,name:'COOLDOWN',exercises:exercises.filter(e=>['pigeon_pose','thoracic_rotation','shoulder_stretch'].includes(e.exercise_id))},
  ]};
  const slots=[];
  let index=0;
  const react={
    createElement:(type,props,...children)=>({type,props,children:children.flat(Infinity)}),
    useState(start){
      const i=index++;
      if (!(i in slots)) slots[i]=typeof start==='function'?start():start;
      return [slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v;}];
    },
    useRef:current=>({current}),useEffect:fn=>fn(),useCallback:fn=>fn,
  };
  let paid=true,displayed=workout;
  const imports={
    react,'react-native':{StyleSheet:{create:x=>x},PanResponder:{create:()=>({})},TouchableOpacity:'button',Text:'text'},
    '@react-navigation/native':{useFocusEffect(){}},
    '../core/planAccess':load('../src/core/planAccess'),
    '../core/conditioning':load('../src/core/conditioning'),
    '../core/loadFeedback':load('../src/core/loadFeedback'),
    '../store/useSubscriptionStore':selector=>selector({isPro:paid,canUse:()=>paid}),
    '../store/useWorkoutStore':()=>({todayWorkout:displayed,previewStart:'2026-12-07',selectedDate:'2026-12-14',
      requestActiveRecovery:()=>load('../src/store/useWorkoutStore').default.getState().requestActiveRecovery()}),
    '../utils/units':{contentWidth:()=>390,displayWeight:x=>x,convertDistanceText:x=>x},
    '../core/planDates':{localDay:()=> '2026-12-14'},
    '../core/phaseCalculator':load('../src/core/phaseCalculator'),
    '../data/animatedGuides':{animatedGuides},'../components/ExerciseDetailModal':'detail',
  };
  const mod={};
  new Function('require','exports',code)(id=>imports[id]||{},mod);
  function nodes(node){
    return node?.children ? [node,...node.children.flatMap(nodes)] : [];
  }
  function screen(){
    index=0;
    return nodes(mod.default({}));
  }
  if (!recoveryDay) {
    paid=false;
    displayed={...workout,date:'2026-12-14'};
    const labels=()=>screen().filter(n=>n.type==='text').map(n=>n.children.join('')).join(' ');
    assert.match(labels(),/Continue your training plan/);
    assert(!screen().some(n=>n.props?.exercise));
    displayed={...displayed,blocks:[{id:1,name:'Strength',exercises:[{name:'Bench press',actual_reps:'7'},{name:'Hidden exercise'}]}]};
    const history=labels();
    assert.match(history,/Bench press/);assert(!history.includes('Hidden exercise'));
    paid=true;displayed=workout;
    log('PASS Today hides day eight, exposes read-only actuals after expiry and restores subscribed workouts');
  }
  screen(); // expand workout blocks
  if (workout.is_rest_day) {
    const button=screen().find(n=>n.type==='button' && JSON.stringify(n.children).includes('Choose active recovery'));
    assert(button);
    button.props.onPress();
    return;
  }
  const rows=screen().filter(node=>node.props?.exercise);
  if (workout.focus==='hybrid') {
    const timer=screen().find(n=>n.props?.stations);
    assert.equal(timer?.props.type,'EMOM');
    assert.equal(rows.length,6);
    assert(screen().some(n=>n.type==='text' && n.children.join('').includes('Minute 3, rest')));
    testTimer(timer.props);
  } else if (recoveryDay) {
    assert.equal(rows.length,5);
    const text=screen().filter(n=>n.type==='text').map(n=>n.children.join('')).join(' ');
    assert.match(text,/Active recovery · 10 min/);
    assert.match(text,/COMPLETE WORKOUT/);
    assert.doesNotMatch(text,/REST DAY/);
    assert(rows.every(n=>n.props.recovery));
  } else assert.equal(rows.length,exercises.length+6);
  for(const row of rows){
    const {exercise}=row.props;
    const id=exercise.exercise_id;
    const button=nodes(row.type(row.props)).find(n=>n.type==='button'&&n.children.some(c=>c?.children?.includes('GIF')));
    assert.equal(!!button,!!animatedGuides[id],id);
    if(recoveryDay) assert(button,id);
    if(!button)continue;
    button.props.onPress();
    const detail=screen().find(node=>node.type==='detail');
    assert(detail.props.visible && detail.props.exerciseId===id,id);
    detail.props.onClose();
  }
  if (recoveryDay) return;
  log('PASS warm-up, workout, WOD and cooldown GIF buttons open matching exercise IDs, without surfacing imported provider media');
}
// Exercise the chat handlers and persisted options against the same SQLite fixture.
// Mock native controls and the date, keeping real scheduling, save and undo logic.
async function testChatSwap({day,message,original,tomorrow,later,blocked=false}) {
  const {date:tuesday,plan_id:followPlan}=original;
  const {date:wednesday}=tomorrow;
  const {date:friday}=later;
  const {code}=babel.transformFileSync(path.resolve(__dirname,'../src/components/CoachChat.js'),{
    configFile:false,babelrc:false,plugins:['@babel/plugin-transform-react-jsx','@babel/plugin-transform-modules-commonjs']
  });
  let dialog,shared;
  const reports=[];
  const native={StyleSheet:{create:x=>x},TouchableOpacity:'button',TextInput:'input',Text:'text',Platform:{OS:'ios'},
    Keyboard:{dismiss(){},addListener:()=>({remove(){}})},
    Switch:'switch',Share:{share:async({message})=>{shared=message;}},
    Alert:{alert:(title,body,buttons)=>{dialog={title,body,buttons};}}};
  let index=0,slots=[],workout=original,refresh=0,calls=0;
  const effects=[];
  const react={
    createElement:(type,props,...children)=>({type,props,children}),
    useRef(value){const i=index++;return slots[i]??={current:value};},
    useState(value){const i=index++;slots[i]??=value;return [slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v;}];},
    useEffect(f,deps){
      const i=index++,previous=slots[i];
      slots[i]=deps;
      if (!previous || deps.some((v,j)=>v!==previous[j])) effects.push(f);
    }
  };
  const {coachFocus,coachThread,readCoachDay,asksForWorkout,directSessionRequest,missingCoachDay,workoutBrief}=load('../src/core/coachDay');
  let focus={date:tuesday,today:tuesday},sessionId='chat-swap-screen';
  const state={currentPlanId:followPlan,selectedDate:tuesday,todayWorkout:original,
    loadTodayWorkout:async()=>{workout=state.todayWorkout=await day(state.selectedDate);},loadPlanOverview:async()=>{refresh++;},
    clearPendingCoachMessage:()=>{state.pendingCoachMessage=null;}};
  class Tuesday extends Date {constructor(...args){super(...(args.length?args:[tuesday+'T12:00:00']));}}
  const deps={
    'react':react,'react-native':native,'react-native-safe-area-context':native,
    '../store/useSubscriptionStore':{default:selector=>selector({tier:'pro'})},
    '../store/useWorkoutStore':{__esModule:true,default:{getState:()=>state}},
    '../data/coachReports':{sendCoachReport:async(preview,includeText)=>{
      reports.push({preview,includeText});
      if (reports.length===1) throw Error('offline');
      return 'fixture-reference';
    }},
    '../data/coachApi':{requestCoachIntent(history){
      calls++;
      const text=history.at(-1).content;
      if (text.includes('uppser')) return {intent:'clarify',reason:'exercise'};
      if (/The whole day|Chain my/.test(text)) return {intent:'clarify',reason:'request'};
      if (history.at(-1).content==='Those stairs won this round.')
        return {intent:'fatigue',region:'lower',severity:'moderate'};
      throw Error('Network unavailable');
    }},
    '../core/planDates':{...load('../src/core/planDates'),localDay:()=>tuesday}
  };
  const mod={};
  new Function('require','exports','Date',code)(id=>deps[id]||load(id.replace(/^\.\.\//,'../src/')),mod,Tuesday);
  const render=(visible=true)=>{
    index=0;
    const root=mod.default({visible,planId:followPlan,focus,sessionId,
      onChangeDay(date,turn){
        focus={...focus,date,turn:turn && {...turn,planId:followPlan}};
        sessionId=coachThread(followPlan,date);
      },
      onConsumeTurn(){focus={...focus,turn:null};}});
    for (const effect of effects.splice(0)) effect();
    const nodes=[];
    function visit(v){if(Array.isArray(v))v.forEach(visit);else if(v?.children){nodes.push(v);visit(v.children);}}
    visit(root);
    return nodes;
  };
  const remount=async()=>{slots=[];render();await new Promise(r=>setImmediate(r));};
  const press=async label=>{
    const button=render().find(n=>n.type==='button' && JSON.stringify(n.children).includes(label));
    assert(button && !button.props.disabled,label);
    await button.props.onPress();
  };
  const send=async text=>{
    render().find(n=>n.type==='input').props.onChangeText(text);
    await press('SEND');
  };
  const screen=()=>render().filter(n=>n.type==='text').map(n=>n.children.join('')).join('\n');
  if (!blocked) {
    // Settings opens while the Workout tab is looking at another day or has no cached row.
    const open=async route=>{
      focus=coachFocus(state,route,null,tuesday);
      sessionId=coachThread(followPlan,focus.date);
      await remount();
    };
    state.selectedDate=wednesday;
    state.todayWorkout=null;
    assert.equal(await readCoachDay(null,tuesday),null);
    assert.equal(await readCoachDay('other-plan',tuesday),null);
    assert(!asksForWorkout('What is my workout for today if my knee hurts?'));
    assert(!directSessionRequest('Change my workout for today because my knee hurts'));
    assert(!directSessionRequest('Give me a recovery workout today with no leg exercises'));
    assert.match(missingCoachDay({...state,planStartDate:wednesday},tuesday,tuesday),/plan starts/);
    assert.match(workoutBrief({...original,is_rest_day:1},tuesday),/Rest day/);
    assert.match(workoutBrief({...original,is_completed:1},tuesday),/Completed/);
    await open('Settings');
    const thread=sessionId;
    assert.equal(thread,'coach-'+followPlan+'-'+tuesday);
    await send('What is my workout for today?');
    assert.match(screen(),/Today · QUAD DESTROYER\n\nMAIN LIFTS/);
    assert.doesNotMatch(screen(),/PULL NATION/);
    state.todayWorkout=tomorrow;
    for (const route of ['Track','Stats','Progress','Workout','Settings']) {
      await open(route);
      assert.equal(sessionId,thread);
      assert.match(screen(),/What is my workout for today\?/);
      assert.equal(focus.other,route==='Workout'?wednesday:null);
    }
    await send('Can you give me a recovery workout for today?');
    assert.match(screen(),/Active recovery · 10 min/);
    assert.deepEqual(await day(tuesday),original);
    await open('Workout');
    assert.match(screen(),/Can you give me a recovery workout for today\?/);
    await press('Let Charlie decide');
    assert.equal((await day(tuesday)).focus,'mobility');
    assert.deepEqual(await day(wednesday),tomorrow);
    assert.equal(state.selectedDate,wednesday);
    await press('Today’s workout');
    assert.match(screen(),/Today · Active recovery/);
    await press('UNDO');
    assert.deepEqual(await day(tuesday),original);
    await send('Change my workout for today');
    assert.match(screen(),/Only this workout would change/);
    await press('Keep my workout');
    await press('Use Wednesday');
    await remount();
    assert.match(screen(),/Wednesday, Dec 16 · PULL NATION/);
    assert.doesNotMatch(screen(),/QUAD DESTROYER/);
    await send('What’s my workout today?');
    assert.equal(sessionId,thread);
    await remount();
    render();
    await new Promise(r=>setImmediate(r));
    assert.match(screen(),/What’s my workout today\?\nToday · QUAD DESTROYER/);
    assert.equal(calls,0);
    const rest={...state,todayWorkout:{...tomorrow,is_rest_day:1}};
    assert.equal(coachFocus(rest,'Workout',{dayId:tomorrow.id},tuesday).date,wednesday);
    assert.equal(coachFocus(rest,'Workout',{dayId:original.id},tuesday),null);
    assert.equal(coachFocus(state,'Settings',null,wednesday).date,wednesday);
    assert.notEqual(coachThread(followPlan,wednesday),thread);
    assert.notEqual(coachThread('new-plan',tuesday),thread);
    log('PASS Charlie across all tabs, uncached and off-date workouts, saved thread, today read, recovery, change, undo and explicit date routing');
    // Reopening hides older actionable contexts. The latest checked preview
    // must still carry the time limit, return dose, and upper-body focus.
    await open('Settings');
    await send("I took some time off it's been like 2 weeks can you schedule me in a upper body and belly burner workout for today I also only have 30 minutes");
    assert.match(screen(),/15 min of Belly Burner/);
    await open('Workout');
    await send("Change today's session for an uppser body and belly burner wod");
    await open('Settings');
    await send('The whole day');
    assert.match(screen(),/would replace all of QUAD DESTROYER/);
    await remount();
    await send('Chain my main workout to a wod');
    const end=screen().split('Chain my main workout to a wod').at(-1);
    assert.match(end,/ease back in after your break.*one upper-body and core WOD/);
    assert.doesNotMatch(screen(),/Which exercise should I adjust|Would you like to adjust one exercise/);
    await press('Let Charlie decide');
    const current=await day(tuesday);
    assert.equal(current.focus,'wod');
    assert.equal(current.blocks[1].type,'EMOM');
    assert(current.blocks.reduce((n,b)=>n+parseInt(b.time_cap),0)<=30);
    assert.deepEqual(await day(wednesday),tomorrow);
    await press('UNDO');
    assert.deepEqual(await day(tuesday),original);
    log('PASS Charlie Settings to Workout through reopen, local fallback, three clarifications, WOD confirmation and Undo');
    sessionId='chat-swap-screen';
    state.selectedDate=tuesday;
    state.todayWorkout=workout=original;
    refresh=0;
    focus=coachFocus(state,'Workout',null,tuesday);
  }
  await remount();
  await send(message);
  assert.match(screen(),/Using local rules/);
  if (blocked) {
    const initialCalls=calls;
    await send('Those stairs won this round.');
    assert.equal(calls,initialCalls+1);
    assert(!screen().split('Those stairs won this round.').at(-1).includes('Using local rules'));
    assert.match(screen(),/Upper-body mobility instead of QUAD DESTROYER/);
    await remount();
    const reportLast=()=>render().filter(n=>n.type==='button' && JSON.stringify(n.children).includes('Report issue')).at(-1).props.onPress();
    const toggleReport=value=>render().find(n=>n.type==='switch').props.onValueChange(value);
    reportLast();
    assert.match(screen(),/model → fatigue → lower → moderate → preview/);
    assert.doesNotMatch(screen(),/Those stairs|QUAD DESTROYER|bench_press|weightCaps|profile/);
    toggleReport(true);
    assert.match(screen(),/Those stairs won this round/);
    assert(!screen().includes(message));
    await press('X');
    assert(!shared && !reports.length);
    reportLast();
    assert(!render().find(n=>n.type==='switch').props.value);
    render().find(n=>n.type==='input').props.onChangeText('Expected a stretch');
    await press('Copy or share');
    assert.match(shared,/Expected a stretch/);
    assert(!shared.includes('Those stairs') && !reports.length);
    await press('Send to GritOS');
    assert.match(dialog.title,/confirm delivery/);
    assert.deepEqual(reports,[{preview:shared,includeText:false}]);
    toggleReport(true);
    await press('Send to GritOS');
    assert(reports[1].includeText && reports[1].preview.includes('Those stairs'));
    assert.match(screen(),/fixture-reference/);
    await press('Back to Charlie');
    assert.deepEqual(await day(tuesday),original);
    log('PASS on-device decision record, preview, optional selected exchange, cancel, offline copy, simulated send and retry');
    await press('Recovery workout');
    assert.equal(calls,initialCalls+1);
    const last=screen().split('Build a recovery workout for today').at(-1);
    assert.match(last,/Upper-body mobility/);
    assert.match(last,/Gentle leg mobility/);
    await press('Keep my workout');
    assert.equal(calls,initialCalls+1);
    assert.deepEqual(workout,original);
    log('PASS actual chat with novel wording, one interpreter call, restored fatigue, local quick action and no write');
    await send('My legs are toasted today. Should I be doing a leg workout?');
    await send('My legs are tired');
    assert.match(screen(),/I’d skip QUAD DESTROYER today\.\n\n/);
    assert.match(screen(),/1\. Full rest · No exercises/);
    assert.match(screen(),/2\. Active recovery · 10 min\nUpper-body mobility instead of QUAD DESTROYER/);
    await remount();
    await press('Active recovery · 10 min');
    assert(!workout.is_rest_day && workout.blocks.some(b=>b.name==='MOBILITY'));
    assert.deepEqual(await day(wednesday),tomorrow);
    await press('UNDO');
    assert.deepEqual(workout,original);
    await send(message);
    await send('Why can’t we swap today with tomorrow’s pool?');
    assert.match(screen(),/Legs · Wednesday and Thursday/);
    await send('What do I do?');
    await remount();
    assert.match(screen(),/My pick is full rest today/);
    await press('Let Charlie decide');
    assert(workout.is_rest_day);
    assert.match(screen(),/is a rest day. No exercises scheduled/);
    const beforeRecovery=calls;
    render(false);
    state.pendingCoachMessage={kind:'mobility',dayId:workout.id};
    render();
    await new Promise(r=>setImmediate(r));
    render();
    await new Promise(r=>setImmediate(r));
    assert.equal(state.pendingCoachMessage,null);
    assert.equal(calls,beforeRecovery);
    assert.match(screen(),/Choose a 10-minute routine to add to Workout/);
    assert.match(screen(),/Upper-body mobility · 10 min/);
    assert.match(screen(),/Gentle leg mobility · 10 min/);
    assert(workout.is_rest_day && !workout.blocks.length);
    await press('Gentle leg mobility');
    assert.match(screen(),/Saved · Active recovery on Tuesday, Dec 15/);
    assert.equal(workout.focus,'mobility');
    assert(!workout.is_rest_day);
    assert.equal(workout.title,'GENTLE LEG MOBILITY');
    assert.deepEqual(workout.blocks.map(b=>b.name),['WARM-UP','MOBILITY','COOLDOWN']);
    assert.deepEqual(await day(tuesday),workout);
    assert.deepEqual(await day(wednesday),tomorrow);
    reportLast();
    assert.match(screen(),/Selected · restore-lower/);
    assert.match(screen(),/choice → saved/);
    assert.doesNotMatch(screen(),/Show recovery workouts for this rest day/);
    toggleReport(true);
    assert.match(screen(),/Show recovery workouts for this rest day/);
    assert.doesNotMatch(screen(),/Those stairs/);
    await press('X');
    await press('UNDO');
    assert(workout.is_rest_day && !workout.blocks.length);
    await press('UNDO');
    assert.deepEqual(workout,original);
    await send(message);
    await press('Skip QUAD DESTROYER this week');
    assert.equal(workout.title,'PULL NATION');
    assert((await day(wednesday)).is_rest_day);
    await press('UNDO');
    assert.deepEqual(workout,original);
    assert.deepEqual(await day(wednesday),tomorrow);
    const data=load('../src/data/database');
    const leg=sql.prepare("INSERT INTO plan_exercises(plan_block_id,exercise_id,sort_order) VALUES (?,'db_lunges',3)").run(tomorrow.blocks[0].id).lastInsertRowid;
    await data.saveInjury('shin','mild',null);
    const [flag]=await data.getActiveInjuries();
    await send('My legs are toasted today. Should I be doing a leg workout?');
    await send('My legs are tired');
    assert.match(screen(),/Active recovery unavailable\nAn active injury flag \(shin\)/);
    reportLast();
    assert.match(screen(),/Blocked by active_injury/);
    assert(!screen().includes('shin'));
    await press('X');
    const choices=()=>render().filter(n=>n.type==='button').map(n=>JSON.stringify(n.children)).join(' ');
    assert.doesNotMatch(choices(),/Let Charlie decide|Active recovery ·/);
    assert.match(choices(),/Full rest · No exercises/);
    await press('Full rest');
    assert(workout.is_rest_day);
    await press('Recovery workout');
    assert.doesNotMatch(screen().split('No exercises scheduled').at(-1),/(Upper-body|Gentle leg) mobility/);
    await press('Injury flags');
    assert.equal(dialog.title,'shin · mild');
    assert.deepEqual(await data.getActiveInjuries(),[flag]);
    await dialog.buttons.find(b=>b.text==='Mark recovered').onPress();
    assert.deepEqual(await data.getActiveInjuries(),[]);
    await press('Recovery workout');
    assert.match(screen().split('Marked shin recovered').at(-1),/Upper-body mobility/);
    await press('Keep full rest');
    assert(workout.is_rest_day);
    await press('UNDO');
    assert.deepEqual(await data.getActiveInjuries(),[flag]);
    await press('UNDO');
    assert.deepEqual(workout,original);
    sql.prepare('DELETE FROM injuries WHERE id=?').run(flag.id);
    sql.prepare('DELETE FROM plan_exercises WHERE id=?').run(leg);
    assert.deepEqual(await day(wednesday),tomorrow);
    assert(calls>0);
    log('PASS toasted legs, guided recovery vs rest, scheduled mobility, blocked shin flag, individual review and undo');
    log('PASS CoachChat blocked day conversation, restored buttons, rest, move with skip, undo and refresh');
    return;
  }
  assert.match(screen(),/1\. Tuesday, Dec 15 → PULL NATION\nWednesday, Dec 16 → QUAD DESTROYER/);
  await remount();
  assert.match(screen(),/Let Charlie decide/);
  const beforeYes=calls;
  await send('yup');
  assert.equal(calls,beforeYes);
  assert.match(screen(),/Saved · Tuesday, Dec 15 → PULL NATION/);
  assert.equal(workout.title,'PULL NATION');
  assert.equal((await day(wednesday)).title,'QUAD DESTROYER');
  assert.deepEqual(await day(friday),later);
  await press('UNDO');
  assert.match(screen(),/Restored · Tuesday, Dec 15 → QUAD DESTROYER/);
  assert.deepEqual(workout,original);
  assert.deepEqual(await day(wednesday),tomorrow);
  assert.equal(refresh,2);
  await send('swap today and tomorrow');
  await press('Keep my workout');
  assert.deepEqual(workout,original);
  await send(message);
  await press('Let Charlie decide');
  assert.equal(workout.title,'PULL NATION');
  await press('UNDO');
  assert.deepEqual(workout,original);
  await press('Recovery workout');
  assert.match(screen(),/Active recovery · 10 min/);
  await remount();
  await press('Let Charlie decide');
  assert(workout.blocks.some(b=>b.name==='MOBILITY'));
  await press('UNDO');
  assert.deepEqual(workout,original);
  await press('New workout');
  assert.match(screen(),/Only this workout would change/);
  await press('Keep my workout');
  assert.deepEqual(workout,original);
  assert(calls>0);
  log('PASS CoachChat Send, preview, remount, yup, save, refresh, Keep, delegation and Undo without network');
}

async function run() {
  testTimer();
  const {supabase}=load('../src/data/supabase');
  await require('./eval-coach-reports.cjs')({load,log});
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
  const {animatedGuides}=load('../src/data/animatedGuides');
  testWorkoutDemos(library,animatedGuides);
  const {setupGuide,controlGuide}=load('../src/core/guidePlayback');
  const player={playing:false,currentTime:1,playbackRate:1,play(){this.playing=true;},pause(){this.playing=false;}};
  setupGuide(player);
  assert(player.loop && player.muted && !player.playing);
  controlGuide(player,'toggle');
  assert(player.playing);
  controlGuide(player,'toggle');
  assert(!player.playing && player.currentTime===1);
  assert.equal(controlGuide(player,'speed'),.5);
  controlGuide(player,'replay');
  assert(player.playing && player.currentTime===0 && player.playbackRate===.5);
  assert.equal(controlGuide(player,'speed'),1);
  log('PASS guide loop, pause, replay and half speed with simulated player');
  // Every exercise in the bundled catalog must have a working demo except the one excluded event.
  assert.deepEqual(library.filter(e=>!animatedGuides[e.id]).map(e=>e.id),['spear_throw']);
  log('PASS',require('./motion/check.cjs')(animatedGuides),'generated poses, joint reach, floor clearance and labels');
  const videoHashes = new Set();
  const gifHashes = new Set();
  const digest = bytes => require('node:crypto').createHash('sha256').update(bytes).digest('hex');
  for (const [id,demo] of Object.entries(animatedGuides)) {
    assert(library.some(e=>e.id===id),id);
    assert.equal(path.basename(demo.video),id+'.mp4');
    const video=fs.readFileSync(demo.video);
    assert.equal(video.toString('ascii',4,8),'ftyp');
    for(const box of ['moov','mdat','avc1']) assert(video.includes(Buffer.from(box)),id);
    const gif=fs.readFileSync(path.resolve(__dirname,'../docs/demos',id+'.gif'));
    videoHashes.add(digest(video));
    gifHashes.add(digest(gif));
    assert.equal(path.basename(demo.still),id+'.jpg');
    assert.equal(gif.toString('ascii',0,6),'GIF89a');
    assert(gif.includes(Buffer.from('NETSCAPE2.0')));
    assert(gif.toString('latin1').split('\x21\xf9\x04').length>20);
    assert(fs.readFileSync(demo.still).readUInt16BE(0)===0xffd8);
    assert(demo.instructions.length && demo.targets.length && demo.description);
  }
  assert.equal(videoHashes.size,Object.keys(animatedGuides).length);
  assert.equal(gifHashes.size,videoHashes.size);
  log('PASS',Object.keys(animatedGuides).length,'bundled animation, still frame and muscle labels');
  const missing=library.filter(e=>!offlineGuides[e.id] && !animatedGuides[e.id]);
  for (const [id,guide] of Object.entries(offlineGuides)) {
    assert(library.some(e=>e.id===id),id);
    assert(guide.source && guide.instructions.length && guide.instructions.every(x=>x.trim()),id);
    assert(animatedGuides[id],id);
    assert.equal(guide.frames.length,2);
    guide.frames.forEach((file,index)=>assert.equal(path.resolve(file),path.resolve(__dirname,'../assets/positions',id+'-'+index+'.jpg')));
    const photos=guide.frames.map(p=>fs.readFileSync(p));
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
  log('PASS',Object.keys(offlineGuides).length,'local video frame pairs and instructions of',library.length);
  if(process.argv.includes('--media-report')) fs.writeFileSync(path.join(__dirname,'../docs/EXERCISE_MEDIA.md'),
    ['# Exercise media audit','','Run node scripts/eval-offline.cjs --media-report to refresh.','',
     Object.keys(offlineGuides).length+' of '+library.length+' seeded exercises have paired stills from GritOS videos and written instructions. The test checks source IDs, distinct JPEG files and nonempty instructions. It cannot assess form quality.',
     '', Object.keys(demoPages).length+' external CrossFit demo pages had matching titles and embedded video players on 2026-12-14. Playback requires a connection. '+Object.keys(animatedGuides).length+' bundled MP4 loops with still frames and written instructions. The controls are tested with a simulated player. Movement quality and device playback need human review. Imported thumbnails and GIFs are excluded.','',
     '## Original movement guides','','[Browse all local clips](demos/gallery.html) by exercise, equipment or muscle.','',
     'Red marks primary targets and orange marks selected supporting muscles. The highlights are illustrations and do not measure muscle activation.','',
     ...Object.keys(animatedGuides).map(id=>'- '+library.find(e=>e.id===id).name+' · [GIF](demos/'+id+'.gif) · [MP4](../assets/demos/'+id+'.mp4)'),'',
     'See [production instructions and references](FORM_GUIDES.md).','',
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
  await require('./eval-training.cjs')({load,sql,storage,profiles:TEST_PROFILES,profile,log});
  await require('./eval-short-session.cjs')({load,sql,storage,log,render:day=>testWorkoutDemos(library,animatedGuides,day)});
  for(let i=0;i<30;i++) await data.saveCoachMessage('test','user',String(i));
  assert.deepEqual((await data.getCoachMessages('test')).map(m=>m.content),Array.from({length:20},(_,i)=>String(i+10)));
  assert.deepEqual(await data.getCoachMessages('different-date'),[]);
  log('PASS latest 20 messages in chronological order and session isolation');
  const {isDeloadWeek,weekPhaseLabel,workoutFocus}=load('../src/core/phaseCalculator');
  const {calculateWeight,calculateSetsReps,calculateRunParams}=load('../src/core/progressionRules');
  const bench=library.find(e=>e.id==='bench_press');
  const oldDay={week_number:4,phase:'build',title:'Lift — DELOAD',focus:'DELOAD WEEK • 2 sets • 70% weight • Week 4'};
  assert.equal(workoutFocus(oldDay),'BUILD • DELOAD • Week 4');
  assert.equal(weekPhaseLabel('BUILD',[oldDay,{is_rest_day:1}]),'BUILD · DELOAD');
  assert.equal(weekPhaseLabel('BUILD',[oldDay,{title:'Regular day'}]),'BUILD');
  assert.equal(weekPhaseLabel('BUILD',[{is_rest_day:1}]),'BUILD');
  for(const weeks of [4,5,6,7,8,9,12,16]){
    const deload=weeks>=6;
    assert.equal(isDeloadWeek(4,weeks),deload);
    const weight=week=>parseFloat(calculateWeight(bench,week,'build','maintain','intermediate',{}, {bench:'110'},'male',weeks));
    assert.equal(weight(4)<weight(3),deload);
    const sets=calculateSetsReps(bench,4,'build','maintain',60,3,weeks);
    assert.equal(sets.sets,deload?'2':'3');
    assert.equal(calculateRunParams(4,'build',weeks,10).intervals,deload?2:4);
  }
  assert.equal(calculateSetsReps(bench,8,'race_prep','maintain',60,3,8).sets,'2');
  log('PASS deload labels, saved sessions, mixed weeks, short plans, lifting loads and running intervals');
  const prepIds=new Set(),cooldownIds=new Set();
  let result;
  for(const [name,item] of Object.entries(TEST_PROFILES)) {
    if(!item.profile) continue;
    const weeks=item.profile._shortPlanWeeks || [4,8,12,16][Object.keys(TEST_PROFILES).indexOf(name)%4];
    const race=!!item.profile.hasRaceDate || weeks===6;
    const event=new Date();
    event.setDate(event.getDate()+7*weeks);
    const eventDate=new Date(event.getTime()-event.getTimezoneOffset()*60000).toISOString().slice(0,10);
    const p={...item.profile,hasRaceDate:race,eventDate,planWeeks:weeks};
    result=await generateAIPlan(p,null,null,result?.planId);
    assert.equal((await data.getPlanOverview(result.planId)).length,7*weeks);
    assert.equal(sql.prepare("SELECT COUNT(*) n FROM plan_exercises WHERE exercise_id='invalid_id'").get().n,0);
    const prescribed=sql.prepare(`SELECT d.week_number, d.title, d.focus, b.name, pe.exercise_id, pe.sets
      FROM plan_days d JOIN plan_blocks b ON b.plan_day_id=d.id LEFT JOIN plan_exercises pe ON pe.plan_block_id=b.id
      WHERE d.plan_id=? AND b.name IN ('WARM-UP','COOLDOWN','MAIN LIFTS','ACCESSORIES','ARM BLASTER')`).all(result.planId);
    for(const row of prescribed){
      const recovery=isDeloadWeek(row.week_number,weeks);
      assert.equal(/DELOAD/.test(row.title),recovery);
      if(recovery)assert(row.focus.includes('DELOAD')&&!row.focus.includes('%'));
      if(['WARM-UP','COOLDOWN'].includes(row.name)){
        assert(animatedGuides[row.exercise_id],name+' '+row.name+' missing '+row.exercise_id);
        (row.name==='WARM-UP'?prepIds:cooldownIds).add(row.exercise_id);
      }else if(recovery && row.exercise_id)assert.match(row.sets,/^2x/,name+' '+row.exercise_id);
    }
    log('PASS',name,weeks,race?'race':'fixed');
  }
  assert(prepIds.has('inchworm') && cooldownIds.has('shoulder_stretch'));
  log('PASS generated demo coverage for',prepIds.size,'warm-up and',cooldownIds.size,'cooldown movements');
  const {conditioningMode}=load('../src/core/conditioning');
  assert.equal(conditioningMode({...profile,additionalNotes:'No CrossFit please'},detectArchetype(profile)),'off');
  const {localDay, addDays, weekday, validateStart}=load('../src/core/planDates');
  const {moveUnstartedPlan}=load('../src/core/movePlan');
  const today=localDay(), tomorrow=addDays(today,1);
  const monday=addDays(today,(7-weekday(today))%7);
  assert.equal(localDay(new Date(2026,11,14,23,59)), '2026-12-14');
  assert.equal(addDays('2028-02-28',1),'2028-02-29');
  assert.equal(addDays('2026-12-31',1),'2027-01-01');
  assert.throws(()=>validateStart('2027-02-30'));
  assert.throws(()=>validateStart(addDays(today,-1)));
  assert.throws(()=>validateStart(tomorrow,addDays(today,28)));
  assert.equal(validateStart(tomorrow,addDays(tomorrow,28)),tomorrow);

  // The model fixture deliberately offers no WODs. Check the resulting SQLite schedule.
  const inspectMix=async (plan,needed,minutes)=>{
    const days=await data.getPlanOverview(plan.planId);
    const formats=new Set();
    for(let week=1;week<=plan.totalWeeks;week++){
      const weekDays=days.filter(d=>d.week_number===week);
      const mixed=weekDays.filter(d=>d.wod_type);
      assert(mixed.length>=needed,'Conditioning missing in week '+week);
      for(const day of mixed){
        const {blocks}=await data.getWorkoutForDate(day.date,plan.planId);
        const wod=blocks.find(b=>b.is_amrap && b.type===day.wod_type);
        assert(!blocks.some(b=>b.has_gps),'Stacked WOD and dedicated run');
        const dedicated=/^(BENCHMARK|RETEST) · |^WOD · ENDURANCE/.test(wod.name);
        assert(new Set(wod.exercises.map(e=>e.exercise_id)).size>=2 || /KAREN/.test(wod.name));
        if (dedicated) {
          assert.equal(day.wod_name,wod.name);
          assert.equal(day.wod_cap,wod.time_cap);
          assert.deepEqual(blocks.map(b=>b.name),['WARM-UP',wod.name,'COOLDOWN']);
          const limits=blocks.map(b=>load('../src/core/benchmarkPlan').wodMinutes(b.time_cap));
          assert(limits.every(v=>v>0) && limits.reduce((a,b)=>a+b,0)<=minutes);
        }
        assert(wod.exercises.every(e=>e.reps && e.weight));
        if (['AMRAP','EMOM'].includes(wod.type)) {
          assert(parseInt(wod.time_cap)>0 && parseInt(wod.time_cap)<=(dedicated?minutes-10:minutes===30?8:10));
          if (wod.name.startsWith('WOD · '+wod.type)) assert(wod.exercises[0].notes);
        }
        formats.add(wod.type);
      }
    }
    assert(formats.has('AMRAP') && formats.has('EMOM'));
  };
  const shortMix={...profile,planWeeks:4,trainingDaysPerWeek:4,trainingDays:[0,2,4,6],sessionDuration:30,
    goals:['build_muscle'],bodyCompGoals:['bulk'],additionalNotes:"I don't like traditional. I want a mix of everything.",
    workoutStyles:['traditional'],equipment:['dumbbells','medicine_ball'],planStartDate:monday};
  result=await generateAIPlan(shortMix,null,null,result.planId);
  assert.equal(result.startDate,monday);
  assert.equal((await data.getPlanOverview(result.planId))[0].is_rest_day,0);
  await inspectMix(result,2,30);
  const gear=sql.prepare("SELECT DISTINCT e.exercise_id FROM plan_exercises e JOIN plan_blocks b ON b.id=e.plan_block_id WHERE b.is_amrap=1").all().map(e=>e.exercise_id);
  assert(gear.includes('ball_slams'));
  assert(!gear.some(id=>['wall_balls','kb_swings','box_step_ups','jump_rope','pull_ups'].includes(id)));
  log('PASS no-traditional notes, 30-minute mix, empty WOD pool, gear and Monday start');
  const traditional={...shortMix,additionalNotes:'Traditional strength only',planStartDate:tomorrow};
  result=await generateAIPlan(traditional,null,null,result.planId);
  assert(!(await data.getPlanOverview(result.planId)).some(d=>d.wod_type));
  assert.equal(result.startDate,tomorrow);
  const rowsBefore=await data.getPlanOverview(result.planId);
  assert(!rowsBefore[0].is_rest_day);
  const first=sql.prepare('SELECT id FROM plan_exercises ORDER BY id LIMIT 1').get().id;
  sql.prepare("UPDATE plan_exercises SET actual_reps='8' WHERE id=?").run(first);
  const loggedRows=await data.getPlanOverview(result.planId);
  assert.equal(rowsBefore[0].has_log,0);
  assert.equal(loggedRows[0].has_log,1);
  await assert.rejects(moveUnstartedPlan(result.planId,tomorrow,today),/logs/);
  assert.deepEqual(await data.getPlanOverview(result.planId),loggedRows);
  sql.prepare('UPDATE plan_exercises SET actual_reps=NULL WHERE id=?').run(first);
  const shifted=await moveUnstartedPlan(result.planId,tomorrow,today);
  const newRows=await data.getPlanOverview(result.planId);
  assert.equal(shifted.startDate,today);
  assert.equal(shifted.eventDate,addDays(today,28));
  assert.equal(shifted.phases[0].startDate,today);
  assert(!newRows[0].is_rest_day);
  assert.deepEqual(newRows.map(d=>d.id).sort(),rowsBefore.map(d=>d.id).sort());
  newRows.forEach((d,i)=>{
    assert.equal(d.date,addDays(today,i));
    assert.equal(d.day_of_week,weekday(d.date));
    if(i>=7)assert.equal(!d.is_rest_day,traditional.trainingDays.includes(d.day_of_week));
  });
  log('PASS traditional opt-out, tomorrow, moving an unstarted plan and protecting partial logs');
  const custom={...shortMix,workoutStyles:['crossfit'],additionalNotes:'No running',trainingDays:[0,2,4],trainingDaysPerWeek:3,
    planStartDate:addDays(monday,5),sessionDuration:45};
  result=await generateAIPlan(custom,null,null,result.planId);
  const weekend=await data.getPlanOverview(result.planId);
  assert(!weekend[0].is_rest_day && weekend[7].is_rest_day);
  assert.equal(weekend.filter(d=>!d.is_rest_day).length,12);
  await inspectMix(result,1,45);
  log('PASS Saturday start, week-one substitution, regular weekdays thereafter');
  result=await generateAIPlan(profile,null,null,result.planId);
  assert.equal(result.startDate,today);
  await inspectMix(result,2,60);
  assert(sql.prepare("SELECT count(*) n FROM plan_blocks WHERE has_gps=1").get().n>0);
  assert(sql.prepare("SELECT count(*) n FROM plan_blocks WHERE name='MAIN LIFTS'").get().n>0);
  {
    const {standaloneWod,getBenchmarks}=load('../src/core/benchmarkPlan');
    const overview=await data.getPlanOverview(result.planId);
    // Probe every unstarted training day of an actual hybrid generation, not just ideal pairs.
    const {prepareCoachReply}=load('../src/core/coachTurn');
    const {resolveChoice}=load('../src/core/coachFollowup');
    const fullPlanContext=await data.getFullPlanContext(result.planId);
    let exchanges=0,restDays=0,mobility=0,protectedDays=0;
    for (const d of overview.filter(d=>!d.is_rest_day)) {
      const workout=await data.getWorkoutForDate(d.date,result.planId);
      const response=await prepareCoachReply({today:d.date,workout,fullPlanContext,profile},
        'My legs are toasted today. Should I be doing a leg workout?',[],()=>assert.fail('Recovery should be local'));
      const pick=resolveChoice(response,'you decide')?.actions[0];
      assert(pick && !response.content.includes('find a clear swap'),d.date);
      if (pick.type==='restToday' || response.context.swapTargets?.[pick.date2]?.is_rest_day) {
        if (workout.blocks.some(b=>/^(BENCHMARK|RETEST)\b/i.test(b.name))) {
          assert.match(response.content,/Active recovery unavailable\nThis is a benchmark/);
          protectedDays++;
        } else {
          const option=resolveChoice(response,'choose active recovery');
          assert.equal(option?.actions[0].candidateId,'restore-upper',d.date+' · '+response.content);
          mobility++;
        }
      }
      if (pick.type==='swapDay') {
        exchanges++;
        assert.equal(pick.date1,d.date);
        assert(response.context.swapTargets[pick.date2]);
      } else {
        restDays++;
        assert.equal(pick.type,'restToday');
        assert.equal(pick.dayId,workout.id);
      }
      assert.deepEqual(await data.getWorkoutForDate(d.date,result.planId),workout);
    }
    assert(exchanges && restDays && exchanges+restDays===overview.filter(d=>!d.is_rest_day).length);
    assert(mobility>0);
    log('PASS hybrid recovery across every training day',exchanges,'exchanges,',restDays,'rest suggestions,',mobility,'guided alternatives and',protectedDays,'protected days');
    const week4=overview.filter(d=>d.week_number===4);
    assert.equal(weekPhaseLabel('BUILD',week4),'BUILD · DELOAD');
    const combinations=new Set(),circuits=new Set();
    for(const day of overview.filter(d=>!d.is_rest_day)){
      const {blocks}=await data.getWorkoutForDate(day.date,result.planId);
      const work=blocks.filter(b=>!['WARM-UP','COOLDOWN'].includes(b.name));
      const signature=parts=>parts.flatMap(b=>b.exercises.map(e=>e.exercise_id)).sort().join(',');
      combinations.add(signature(work));
      for(const block of work.filter(b=>b.is_amrap))circuits.add(signature([block]));
    }
    // Ignore reordered rows, titles, rep changes and warm-ups when measuring repetition.
    assert(combinations.size>=30 && circuits.size>=12,'Hybrid fixture lost most of its rotation');
    log('PASS hybrid rotation',combinations.size,'unique exercise lineups and',circuits.size,'WOD combinations');
    const named=overview.filter(d=>/^(BENCHMARK|RETEST) · /.test(d.wod_name));
    assert.deepEqual(named.map(d=>[d.week_number,d.wod_name]),[
      [2,'BENCHMARK · CINDY'],[5,'BENCHMARK · HELEN · SCALED'],
      [9,'RETEST · CINDY'],[11,'RETEST · HELEN · SCALED']]);
    const days=await Promise.all(named.map(d=>data.getWorkoutForDate(d.date,result.planId)));
    const [c,h,c2,h2]=days.map(day=>day.blocks.find(b=>b.is_amrap));
    const prescription=b=>b.exercises.map(e=>[e.exercise_id,e.reps,e.weight]);
    assert.deepEqual(prescription(c),[['pull_ups','5','BW'],['push_ups','10','BW'],['air_squats','15','BW']]);
    assert.equal(c.time_cap,'20 min');
    assert.deepEqual(prescription(c),prescription(c2));
    assert.deepEqual(prescription(h),prescription(h2));
    assert.equal(h.time_cap,'3 rounds · 20 min cap');
    assert.deepEqual(h.exercises.map(e=>e.reps),['400m','21','12']);
    await data.saveAmrapRounds(c.id,'8+3',1200);
    assert.match(await data.previousBenchmark(days[2],c2),/8 rounds \+ 3 reps/);
    await data.saveAmrapRounds(h.id,'2',1200);
    assert.equal(await data.previousBenchmark(days[3],h2),null);
    await data.saveAmrapRounds(h.id,'3',687);
    assert.match(await data.previousBenchmark(days[3],h2),/11:27/);
    h2.exercises[1].weight='different';
    assert.equal(await data.previousBenchmark(days[3],h2),null);
    sql.prepare('UPDATE plan_blocks SET amrap_rounds=NULL,wod_elapsed=NULL WHERE id IN (?,?)').run(c.id,h.id);
    const allowed=new Set(library.map(e=>e.id));
    const catalog=Object.fromEntries((await data.getWodsFromDb()).map(w=>[w.id,w]));
    const options={profile:{...profile,experience:'advanced',equipment:['jump_rope','wall_ball']},catalog,
      allowed,runs:false,menu:Object.values(catalog),minutes:45,build:load('../src/core/aiPlanGenerator').buildWodExercises};
    const variants=getBenchmarks(options);
    assert.deepEqual(variants.map(b=>b.id),['annie','karen']);
    assert.equal(variants[0].moves[0].reps,'50-40-30-20-10');
    assert.equal(variants[1].moves[0].reps,'150');
    assert.deepEqual(getBenchmarks({...options,menu:[]}),[]);
    assert.deepEqual(getBenchmarks({...options,profile:{...profile,experience:'beginner'}}),[]);
    log('PASS Cindy and Helen repeat identical prescriptions, cap vs finish, prior score, Annie and Karen standards');
    for (const [minutes,experience,expected] of [[30,'intermediate',20],[45,'intermediate',30],
      [60,'advanced',45],[90,'elite',60],[120,'elite',60]]) {
      const b=standaloneWod({minutes,experience,allowed,week:3,totalWeeks:12,offset:0,benchmarks:[]});
      assert.equal(b.minutes,expected);
      assert.equal(b.minutes%(b.moves.length+1),0);
      assert(b.minutes+10<=minutes);
    }
    log('PASS standalone WOD session budgets at 30, 45, 60, 90 and 120 minutes including preparation and cooldown');
  }
  log('PASS Spartan mix with two timed workouts weekly plus runs and strength');
  const count=id=>sql.prepare('SELECT COUNT(*) n FROM plan_exercises WHERE exercise_id=?').get(id).n;
  for(const id of ['wall_balls','ball_slams']) assert(count(id)>0,id);
  log('PASS hybrid gear rotation');
  storage.set('userProfile',JSON.stringify(profile));
  const {coachChoices,commitChoice,undoChoice,validAction}=load('../src/core/coachHarness');
  const {scaleWodWeight}=load('../src/core/aiPlanGenerator');
  // Tomorrow can be conditioning or recovery depending on the local calendar.
  const {date}=sql.prepare("SELECT d.date FROM plan_days d JOIN plan_blocks b ON d.id=b.plan_day_id WHERE d.plan_id=? AND b.name='MAIN LIFTS' AND EXISTS(SELECT 1 FROM plan_exercises e WHERE e.plan_block_id=b.id AND e.exercise_id='bench_press') AND NOT EXISTS(SELECT 1 FROM plan_blocks x JOIN plan_exercises e ON e.plan_block_id=x.id WHERE x.plan_day_id=d.id AND e.exercise_id IN ('push_ups','db_bench_press')) ORDER BY d.date LIMIT 1").get(result.planId);
  const workout=await data.getWorkoutForDate(date,result.planId);
  const row=workout.blocks.find(b=>b.name==='MAIN LIFTS').exercises.find(e=>e.exercise_id==='bench_press');
  const ctx={workout,today:date,alternatives:{[row.id]:[{id:'push_ups',name:'Push-ups'},{id:'db_bench_press',name:'DB Bench Press'}]},weightCaps:{[row.exercise_id]:155}};
  const swap={type:'swap',planExerciseId:row.id,newExerciseId:'push_ups'};
  const {requestCoachIntent}=load('../src/data/coachApi');
  const planFetch=global.fetch;
  let raw,body;
  global.fetch=async (url,opts)=>{
    assert.match(url,/claude-proxy-v2$/);
    body=JSON.parse(opts.body);
    return {ok:true,json:async()=>({content:[{text:raw}]})};
  };
  const history=Array.from({length:11},(_,i)=>({role:i%2?'assistant':'user',content:'swap exercise '+i}));
  const ask=()=>requestCoachIntent(history,{...ctx,profile},'elite');
  raw=JSON.stringify({intent:'exercise',row:row.id,change:'swap'});
  const answer=await ask();
  assert.equal(body.task,'coach');
  assert.equal(body.messages.length,8);
  assert(body.messages.some(m=>m.content.includes('SELECTED WORKOUT '+date)));
  assert.equal(body.messages.at(-1).content,'swap exercise 10');
  assert.deepEqual(answer,{intent:'exercise',row:row.id,change:'swap'});
  assert(!body.system && !body.model && !body.max_tokens);
  assert.match(load('../supabase/functions/_shared/aiPolicy').providerRequest(body).system,/fatigue/);
  const {prepareChatTurn}=load('../src/core/semanticCoach');
  const preview=await prepareChatTurn({...ctx,profile},'could we sub that out?',[],ask);
  assert.equal(preview.options[0].actions[0].newExerciseId,'push_ups');
  for (raw of ['{"message":"Truncated","actions":[', '{"message":5,"actions":[]}', '']) {
    const response=await ask();
    assert.equal(response,null);
    const fallback=await prepareChatTurn(ctx,'change workout',[],ask);
    assert.equal(fallback.options.length,0);
    assert(!fallback.content.includes('{'));
  }
  const wodCtx={...ctx,workout:{blocks:[{id:1,is_amrap:1,name:'WOD: FRAN'}]},availableWods:[{name:'FRAN',id:'fran'},{name:'CINDY',id:'cindy'},{name:'HELEN',id:'helen'}]};
  assert.deepEqual(coachChoices({},wodCtx,'change workout').slice(0,2).map(o=>o.actions[0].newWodId),['cindy','helen']);
  global.fetch=async()=>({ok:false,status:401,json:async()=>({error:'Claude API error: 401'})});
  assert.equal(await ask(),null);
  global.fetch=async()=>({ok:false,status:401,json:async()=>({error:'Invalid token'})});
  await assert.rejects(ask(),/401/);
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
  log('PASS coach buttons, IDs, limits, injury routing, stale edits, receipt, undo and batch rollback');
  await require('./eval-semantic.cjs')({load,sql,profile,data,log,storage});
  await require('./eval-rest-day.cjs')({load,sql,profile,data,log,storage,render:day=>testWorkoutDemos(library,animatedGuides,day)});
  let swapReport;
  {
    const {resolveChoice,historyText,loadChoices,upcomingLoads}=load('../src/core/coachFollowup');
    const {dayRequest,dayOptions,inspectSwap,muscleTargets,recoveryChoices}=load('../src/core/daySwaps');
    const followPlan='followups';
    const makeDay=(day,title,exercise,weight)=>{
      const id=sql.prepare('INSERT INTO plan_days(plan_id,date,title,day_of_week,week_number,phase,is_rest_day) VALUES (?,?,?,0,1,?,?)').run(followPlan,day,title,'build',exercise?0:1).lastInsertRowid;
      if (!exercise) return;
      const block=sql.prepare("INSERT INTO plan_blocks(plan_day_id,sort_order,name) VALUES (?,1,'MAIN LIFTS')").run(id).lastInsertRowid;
      return sql.prepare("INSERT INTO plan_exercises(plan_block_id,exercise_id,sort_order,sets,reps,weight) VALUES (?,?,1,'3','10',?)").run(block,exercise,weight).lastInsertRowid;
    };
    // Real chat routing with a synthetic Tuesday–Friday plan. A bare affirmative
    // may confirm one verified exchange, never dates guessed from prose.
    {
      const {prepareCoachReply,clarifyChoice}=load('../src/core/coachTurn');
      const {soreness}=load('../src/core/coachFollowup');
      const tuesday='2026-12-15',wednesday='2026-12-16',thursday='2026-12-17',friday='2026-12-18';
      const message='okay my legs are toast todsy im unsure if id be ane to fully do the leg exercise ehat should we do?';
      const prose='Option 2 is solid — swap today (Tuesday 2026-12-15) with tomorrow’s PULL NATION session. Come back to heavy leg work Friday on SQUAT HEAVY. That work for you?';
      const tueRow=makeDay(tuesday,'QUAD DESTROYER','back_squat','135 lb');
      makeDay(wednesday,'PULL NATION','pull_ups','BW');
      makeDay(friday,'SQUAT HEAVY','front_squat','115 lb');
      const day=d=>data.getWorkoutForDate(d,followPlan);
      const ctx=async()=>({today:tuesday,workout:await day(tuesday),fullPlanContext:await data.getFullPlanContext(followPlan)});
      const offline=()=>assert.fail('Verified local swap should not need the model');
      const offer=(input,history=[],ask=offline)=>ctx().then(context=>prepareCoachReply(context,input,history,ask));
      const original=await day(tuesday),tomorrow=await day(wednesday),later=await day(friday);
      await testChatSwap({day,message,original,tomorrow,later});
      assert(soreness(message));
      assert(soreness('My legs are toasted today. Should I be doing a leg workout?'));
      assert(!soreness("My legs aren’t toasted"));
      assert(!soreness("My legs are toasted and I have sharp pain"));
      assert(soreness('my quads are cooked'));
      assert(!soreness('toast for breakfast on leg day'));
      assert(!soreness('my legs are toast and I have sharp pain'));
      assert(!soreness("my legs aren't sore anymore"));
      assert(!soreness('I am tired of the same workouts'));
      const initial=await offer(message);
      assert.match(initial.content,/Reply “yes”/);
      assert.equal(initial.options[0].label,'Tuesday, Dec 15 → PULL NATION\nWednesday, Dec 16 → QUAD DESTROYER');
      assert(!initial.options[0].label.includes('Friday'));
      const old=[{role:'user',content:message},{role:'assistant',content:prose}];
      assert.equal(resolveChoice(old[1],'yup'),null);
      const refreshed=await offer('yup',old);
      assert.match(refreshed.content,/checked your schedule again/);
      assert.deepEqual(refreshed.options,initial.options);
      assert.deepEqual((await offer('your call',old)).options,initial.options);
      const failure={role:'assistant',content:'I couldn’t match that suggestion to unfinished work on 2026-12-15. Nothing changed. Try asking for a different workout or a specific exercise swap.'};
      assert.deepEqual((await offer('yup',[...old,{role:'user',content:'yup'},failure])).options,initial.options);
      const injury=await offer('My legs are toast and I have sharp pain',[],async()=>({message:prose,actions:initial.options[0].actions}));
      assert.equal(injury.options.length,0);
      assert(!injury.content.includes('PULL NATION'));
      const exercise=await offer('My legs are sore, swap this exercise',[],async()=>({message:'Which exercise should I replace today?'}));
      assert.equal(exercise.content,'Which exercise should I replace today?');
      const proseOnly=await offer('I need a different plan for today',[],async()=>({message:prose}));
      assert(proseOnly.options.length && !proseOnly.content.includes('SQUAT HEAVY'));
      assert.deepEqual(await day(tuesday),original);
      const explicit=await offer('swap today and tomorrow');
      assert.equal(explicit.options.length,3);
      assert.deepEqual(resolveChoice(explicit,'yes').actions,initial.options[0].actions);
      await data.saveCoachMessage('screenshot','assistant',initial.content,{version:1,context:initial.context,options:initial.options});
      const [stored]=await data.getCoachMessages('screenshot');
      const pending={content:stored.content,...JSON.parse(stored.actions)};
      for (const input of ['yup','Yep!','Yes, please','sure','go ahead','do it','sounds good','you decide']) {
        assert.deepEqual(resolveChoice(pending,input).actions,[{type:'swapDay',date1:tuesday,date2:wednesday}]);
      }
      assert.deepEqual(resolveChoice(pending,'no').actions,[]);
      for (const input of ['yup but my back hurts','yes?','no, wait','yup, instead swap Friday']) assert.equal(resolveChoice(pending,input),null);
      const changed=await commitChoice(resolveChoice(pending,'yup').actions,pending.context,'screenshot');
      assert.match(changed.content,/Saved · Tuesday, Dec 15 → PULL NATION/);
      assert.deepEqual((await day(tuesday)).blocks.map(b=>b.id),tomorrow.blocks.map(b=>b.id));
      assert.deepEqual((await day(wednesday)).blocks.map(b=>b.id),original.blocks.map(b=>b.id));
      assert.deepEqual(await day(friday),later);
      await assert.rejects(commitChoice(initial.options[0].actions,pending.context,'screenshot'),/Stale/);
      await undoChoice(changed,'screenshot');
      assert.match(changed.undoContent,/Tuesday, Dec 15 → QUAD DESTROYER/);
      assert.deepEqual(await day(tuesday),original);
      assert.deepEqual(await day(wednesday),tomorrow);
      sql.prepare("UPDATE plan_exercises SET actual_reps='5' WHERE id=?").run(tueRow);
      const logged=await offer(message);
      assert(!logged.options.length && /logged work/.test(logged.content));
      sql.prepare('UPDATE plan_exercises SET actual_reps=NULL WHERE id=?').run(tueRow);
      // A title alone must not qualify a session as leg-free.
      const pullBlock=tomorrow.blocks[0].id;
      const legRow=sql.prepare("INSERT INTO plan_exercises(plan_block_id,exercise_id,sort_order) VALUES (?,'db_lunges',2)").run(pullBlock).lastInsertRowid;
      const mixed=await offer("why can't we swap today with tomorrow's pull?",[{role:'user',content:message}]);
      assert.match(mixed.content,/PULL NATION includes .*Lunge/i);
      assert.deepEqual(mixed.options.slice(0,-2).map(o=>o.actions[0].type),['restToday']);
      sql.prepare('DELETE FROM plan_exercises WHERE id=?').run(legRow);
      const adjacent=makeDay(thursday,'LEGS','db_lunges','25 lb');
      // The original full exchange is blocked by Thursday legs. Check the entire
      // conversation, including old replies saved on the device before this fix.
      const tired='My legs are toast. What do you recommend I do?';
      const why='Why can’t we swap today with tomorrow’s pool?';
      const now='What do I do?';
      const turn=(text,reply)=>[{role:'user',content:text},{role:'assistant',...reply}];
      await testChatSwap({day,message:tired,original,tomorrow,later,blocked:true});
      const blocked=await offer(tired);
      assert.match(blocked.content,/back-to-back/i);
      assert(!blocked.options.some(o=>o.actions[0]?.type==='swapDay'));
      const explanation=await offer(why,turn(tired,blocked));
      assert.match(explanation.content,/QUAD DESTROYER and PULL NATION\.\nBack-to-back.*\n• Legs · Wednesday and Thursday/);
      const advice=await offer(now,[...turn(tired,blocked),...turn(why,explanation)]);
      assert.match(advice.content,/rest today.*Keep PULL NATION on Wednesday/);
      assert.equal(new Set([blocked.content,explanation.content,advice.content]).size,3);
      const oldError={content:'I couldn’t find a clear swap within a week of Tuesday, Dec 15. Your plan is unchanged.'};
      const legacy=await offer(now,[...turn(tired,oldError),...turn(why,oldError)]);
      assert.equal(legacy.content,advice.content);
      assert.match((await offer("why can't we swap today with tomorrow's pull?",turn(tired,oldError))).content,/Wednesday and Thursday/);
      assert.equal(resolveChoice(explanation,'yup'),null);
      assert.equal(resolveChoice(advice,'no').actions.length,0);
      const persisted=JSON.parse(JSON.stringify(advice));
      const restOnly=resolveChoice(persisted,'you decide');
      assert.equal(restOnly.actions[0].type,'restToday');
      assert.deepEqual(resolveChoice(persisted,'take today off').actions,restOnly.actions);
      const pullToday=resolveChoice(persisted,'option 2');
      assert.match(pullToday.label,/Tuesday, Dec 15 → PULL NATION\nWednesday, Dec 16 → REST DAY\nSkip QUAD DESTROYER/);
      assert.deepEqual(await day(tuesday),original);
      const untouched=await day(thursday);
      const verifyOriginal=async()=>{
        for (const fixture of [original,tomorrow,untouched,later]) assert.deepEqual(await day(fixture.date),fixture);
      };
      const restReceipt=await commitChoice(restOnly.actions,persisted.context,'rest');
      const recovery=await day(tuesday);
      assert(recovery.is_rest_day && !recovery.is_completed && !recovery.blocks.length);
      assert(!(await data.getFullPlanContext(followPlan)).find(d=>d.date===tuesday).summary);
      assert.deepEqual(await day(wednesday),tomorrow);
      await undoChoice(restReceipt,'rest');
      await verifyOriginal();
      const moved=await commitChoice(pullToday.actions,persisted.context,'move');
      assert.equal((await day(tuesday)).title,'PULL NATION');
      assert.deepEqual((await day(tuesday)).blocks.map(b=>b.id),tomorrow.blocks.map(b=>b.id));
      assert((await day(wednesday)).is_rest_day);
      assert.deepEqual(await day(thursday),untouched);
      assert.deepEqual(await day(friday),later);
      await undoChoice(moved,'move');
      await verifyOriginal();
      const fresh=await ctx();
      await assert.rejects(commitChoice(restOnly.actions,fresh,'forged'),/Invalid/);
      await assert.rejects(commitChoice(pullToday.actions,fresh,'forged'),/Invalid/);
      sql.prepare("UPDATE plan_exercises SET actual_reps='6' WHERE id=?").run(tueRow);
      await assert.rejects(commitChoice(restOnly.actions,persisted.context,'logged'),/Stale/);
      await assert.rejects(commitChoice(pullToday.actions,persisted.context,'logged'),/Stale/);
      sql.prepare('UPDATE plan_exercises SET actual_reps=NULL WHERE id=?').run(tueRow);
      const monday=makeDay('2026-12-14','PULL','pull_ups','BW');
      await assert.rejects(commitChoice(pullToday.actions,persisted.context,'neighbor'),/Stale/);
      const less=await offer(why,turn(tired,blocked));
      assert.deepEqual(less.options.slice(0,-2).map(o=>o.actions[0].type),['restToday']);
      assert.match(less.content,/Pulling · Monday and Tuesday/);
      sql.prepare("UPDATE plan_exercises SET exercise_id='back_squat' WHERE id=?").run(monday);
      const add=sql.prepare("INSERT INTO plan_exercises(plan_block_id,exercise_id,sort_order) VALUES (?,?,3)");
      const extraRows=[add.run(original.blocks[0].id,'pull_ups'),add.run(pullBlock,'db_lunges')];
      const many=await offer('Swap today and tomorrow');
      assert.match(many.content,/• Legs · Monday through Thursday \(4 days in a row\)\n• Pulling · Tuesday and Wednesday/);
      assert.equal(many.content.match(/• Legs/g).length,1);
      for (const r of extraRows) sql.prepare('DELETE FROM plan_exercises WHERE id=?').run(r.lastInsertRowid);
      sql.prepare("UPDATE plan_exercises SET exercise_id='bench_press' WHERE id=?").run(monday);
      const extra=await offer('My upper body is sore too.',turn(tired,blocked));
      assert.match(extra.content,/upper-body soreness/);
      assert.deepEqual(extra.options.slice(0,-2).map(o=>o.actions[0].type),['restToday']);
      await verifyOriginal();
      log('PASS blocked pull swap, legacy chat, follow-up advice, explicit move with rest, stale neighbors, actual sets and full undo');
      await assert.rejects(commitChoice(initial.options[0].actions,pending.context,'screenshot'),/Stale/);
      sql.prepare("UPDATE plan_exercises SET exercise_id='bench_press' WHERE id=?").run(adjacent);
      makeDay('2026-12-19','REST DAY');
      // Moving Tuesday's legs to Saturday would repeat Friday's leg work.
      assert.deepEqual((await offer(message)).options.slice(0,-2).map(o=>o.actions[0].date2),[wednesday]);
      const limited=await ctx();
      limited.fullPlanContext=limited.fullPlanContext.filter(d=>[tuesday,wednesday,'2026-12-19'].includes(d.date));
      const different=await prepareCoachReply(limited,'swap Tuesday and Saturday',[],offline);
      assert.match(different.content,/back-to-back/i);
      assert.equal(different.options.length,3);
      assert.equal(resolveChoice(different,'yup'),null);
      assert.equal(resolveChoice(different,'option 1').actions[0].date2,wednesday);
      makeDay('2026-12-20','REST DAY');
      const multiple=await offer(message);
      assert(multiple.options.length>3);
      assert.equal(resolveChoice(multiple,'yup'),null);
      assert.match(clarifyChoice(multiple,'yup'),/Which option/);
      assert.equal(resolveChoice(multiple,'your call').actions[0].date2,'2026-12-20');
      const upper=await offer(message,[{role:'user',content:'My upper body is sore after bench.'},{role:'assistant',content:'Understood.'}]);
      assert.deepEqual(upper.options.slice(0,-2).map(o=>o.actions[0].date2),['2026-12-20']);
      assert.deepEqual(await day(tuesday),original);
      log('PASS legs are toast, yup, restored chat, two-date preview, Friday untouched, ambiguity, logging, conflicts and undo');
    }
    const first='2040-01-01',pull='2040-01-02',rest='2040-01-03';
    makeDay(first,'QUAD DESTROYER','back_squat','135 lb');
    const pullRow=makeDay(pull,'PULL NATION','pull_ups','BW');
    makeDay(rest,'REST DAY');
    const getDay=d=>data.getWorkoutForDate(d,followPlan);
    const sore={workout:await getDay(first),today:first,fullPlanContext:await data.getFullPlanContext(followPlan),
      swapTargets:{[first]:await getDay(first),[pull]:await getDay(pull),[rest]:await getDay(rest)}};
    const recover=await recoveryChoices(sore,'my legs are sore');
    assert.equal(recover.length,2);
    sore.recoveryDates=recover.map(o=>o.action.date2);
    const shown=JSON.parse(JSON.stringify({content:'Choose',context:sore,options:coachChoices({options:recover},sore,'my legs are sore')}));
    assert.match(historyText(shown),/2\. .*→ PULL NATION/);
    const caveat='Maybe option 2? Even though my upper body is a little sore from the bench also';
    assert.equal(resolveChoice(shown,caveat),null);
    assert.deepEqual((await recoveryChoices(sore,caveat)).map(o=>o.action.date2),[rest]);
    assert.equal(resolveChoice(shown,'I don’t know, you decide which is the best option').actions[0].date2,rest);
    for (const input of ['option 9','don’t choose option 2','you decide but my knee hurts','maybe option 2?']) assert.equal(resolveChoice(shown,input),null);
    const selected=resolveChoice(shown,'option 2');
    const swapped=await commitChoice(selected.actions,shown.context,'sore');
    assert.equal((await getDay(first)).title,'PULL NATION');
    assert.equal((await getDay(pull)).title,'QUAD DESTROYER');
    await undoChoice(swapped,'sore');
    sql.prepare("UPDATE plan_exercises SET actual_reps='4' WHERE id=?").run(pullRow);
    await assert.rejects(commitChoice(selected.actions,shown.context,'sore'),/Stale/);
    assert.equal((await getDay(first)).title,'QUAD DESTROYER');
    const resting=await commitChoice(resolveChoice(shown,'you decide').actions,sore,'sore');
    assert.equal((await getDay(first)).is_rest_day,1);
    await undoChoice(resting,'sore');
    log('PASS leg soreness, option 2, upper-body caveat, delegated recovery day, partial logs and undo');
    const benchDay='2040-01-04';
    const logged=makeDay(benchDay,'PRESS','bench_press','130 lb');
    sql.prepare("UPDATE plan_exercises SET is_completed=1,actual_weight='125' WHERE id=?").run(logged);
    for(const [d,w] of [['05',135],['06',110],['07',140]]) makeDay('2040-01-'+d,'PRESS','bench_press',w+' lb');
    const benchCtx={workout:await getDay(benchDay),today:benchDay,weightCaps:{bench_press:155}};
    const loadOptions=await loadChoices(benchCtx,'What about bench?','Drop to 125, hit all 10 reps. Adjust the bench press for upcoming sessions or just next time?');
    const offer={context:benchCtx,options:coachChoices({options:loadOptions},benchCtx,'bench')};
    const loadsNow=async()=> (await upcomingLoads(benchCtx.workout,'bench_press')).map(r=>parseFloat(r.weight));
    assert.equal(resolveChoice(offer,'yup'),null);
    const pick=resolveChoice(offer,'Do what you think is best coach');
    const trial=await commitChoice(pick.actions,benchCtx,'bench');
    assert.deepEqual(await loadsNow(),[125,110,140]);
    assert.deepEqual(await getDay(benchDay),benchCtx.workout);
    await assert.rejects(commitChoice(pick.actions,benchCtx,'bench'),/Stale/);
    await undoChoice(trial,'bench');
    const capped=await commitChoice(resolveChoice(offer,'option two').actions,benchCtx,'bench');
    assert.deepEqual(await loadsNow(),[125,110,125]);
    await undoChoice(capped,'bench');
    assert.deepEqual(await loadsNow(),[135,110,140]);
    const {addDays,weekday}=load('../src/core/planDates');
    const mon='2040-01-16';
    assert.equal(weekday(mon),0);
    const [tu,we,th,fr,sa,su]=[1,2,3,4,5,6].map(i=>addDays(mon,i));
    const mondayRow=makeDay(mon,'PUSH','bench_press','135 lb');
    makeDay(tu,'LEGS','back_squat','130 lb');
    makeDay(we,'REST DAY');
    makeDay(th,'PULL','barbell_row','95 lb');
    makeDay(fr,'PUSH VARIANT','push_ups','BW');
    const saturdayRow=makeDay(sa,'LEGS','back_squat','105 lb');
    makeDay(su,'REST DAY');
    const tue=await getDay(tu);
    sql.prepare("INSERT INTO plan_blocks(plan_day_id,sort_order,name,type,is_amrap,time_cap) VALUES (?,2,'WOD','EMOM',1,'10 min')").run(tue.id);
    const planning={today:mon,workout:await getDay(mon),fullPlanContext:await data.getFullPlanContext(followPlan)};
    const request=dayRequest('swap Tuesdays for Fridays',planning);
    assert.deepEqual(request,{source:tu,target:fr});
    assert.equal(dayRequest('swap this exercise on Tuesday',planning),null);
    const blocked=await dayOptions(planning,request);
    assert.match(blocked.message,/Pushing · Monday and Tuesday/);
    assert.match(blocked.message,/Legs · Friday and Saturday/);
    assert(blocked.options.length && !blocked.options.some(o=>o.action.date2===fr));
    assert((await dayOptions(planning,dayRequest('swap full days',planning))).options.length);
    const changeMuscle=(id,ex)=>sql.prepare('UPDATE plan_exercises SET exercise_id=? WHERE id=?').run(ex,id);
    changeMuscle(mondayRow,'barbell_row');
    assert.deepEqual((await inspectSwap(followPlan,tu,fr)).conflicts,[{left:fr,right:sa,groups:['legs']}]);
    changeMuscle(saturdayRow,'pull_ups');
    planning.workout=await getDay(mon);
    const safe=await dayOptions(planning,request);
    assert.equal(safe.options[0].action.date2,fr);
    swapReport={reason:blocked.message,alternatives:coachChoices(blocked,planning,'').slice(0,-2).map(o=>o.label)};
    const beforeTu=await getDay(tu),beforeFr=await getDay(fr);
    planning.swapTargets={[tu]:beforeTu,[fr]:beforeFr};
    const choice=coachChoices(safe,planning,'')[0];
    changeMuscle(saturdayRow,'back_squat');
    await assert.rejects(commitChoice(choice.actions,planning,'days'),/Stale/);
    changeMuscle(saturdayRow,'pull_ups');
    const exchange=await commitChoice(choice.actions,planning,'days');
    for (const [old,other] of [[beforeTu,beforeFr],[beforeFr,beforeTu]]) {
      const current=await getDay(old.date);
      assert.equal(current.title,other.title);
      for (const k of ['id','date','week_number','day_of_week']) assert.equal(current[k],old[k]);
      assert.deepEqual(current.blocks.map(b=>({...b})),other.blocks.map(b=>({...b,plan_day_id:old.id})));
    }
    await undoChoice(exchange,'days');
    assert.deepEqual(await getDay(tu),beforeTu);
    assert.deepEqual(await getDay(fr),beforeFr);
    assert.deepEqual([...muscleTargets({blocks:[{name:'WARM-UP',exercises:[{muscle_group:'back'}]},
      {name:'WOD',exercises:[{exercise_id:'wall_balls',muscle_group:'full_body',secondary_muscles:'["legs","shoulders"]'}]}]})],['legs','push']);
    assert.deepEqual([...muscleTargets({blocks:[{name:'CORE',exercises:[{exercise_id:'crunch',muscle_group:'core'}]}]})],['core']);
    assert.deepEqual([...muscleTargets({blocks:[{name:'Intervals',has_gps:1,exercises:[]}]})],['legs']);
    log('PASS Tuesday/Friday full-day exchange, both neighbor conflicts, alternative, stale neighbor, WOD, run, calendar and undo');
    await data.deletePlan(followPlan);
    log('PASS delegated 125 lb bench, one session, upcoming cap, deload, history, stale loads and undo');
  }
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
  const {catalogSlot}=load('../src/core/benchmarkPlan');
  const fits=w=>catalogSlot(w,conditioning.blocks,conditioning.blocks.find(b=>b.is_amrap).id,profile.sessionDuration);
  assert(!fits({type:'AMRAP',time_cap:'60 min'}));
  const timedContext={workout:conditioning,today:timed.date,availableWods:eligible.filter(fits)};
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
    Date.now=()=>Date.parse(result.eventDate+'T12:00:00')-15*86400000;
    assert(await store.getState().loadPlanMeta());
    assert.equal(store.getState().totalWeeks,12);
    for(let i=1;i<13;i++){
      const boundary=Date.parse(result.eventDate+'T12:00:00')-14*86400000;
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
  for (let w=1;w<=156;w++)assert(rows.filter(d=>d.week_number===w && d.wod_type).length>=2,'WOD rollover week '+w);
  assert.equal(new Set(rows.map(r=>r.date)).size,rows.length);
  assert.equal(result.phases.at(-1).endWeek,156);
  assert(!rows.some(r=>r.phase==='race_prep'));
  assert.equal(rows.filter(d=>/^BENCHMARK · CINDY/.test(d.wod_name)).length,13);
  assert.equal(rows.filter(d=>/^RETEST · HELEN/.test(d.wod_name)).length,13);
  log('PASS 156 weeks, unique dates, no artificial race taper');
  assert.equal(planRequests,0);
  sql.exec("CREATE TRIGGER fail_build BEFORE INSERT ON plan_exercises BEGIN SELECT RAISE(ABORT,'test failure'); END");
  await assert.rejects(generateAIPlan(profile,null,null,original),/test failure/);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM plan_days').get().n,rows.length);
  assert.equal(JSON.parse(sql.prepare('SELECT metadata FROM plan_activation').get().metadata).planId,original);
  log('PASS generation has zero network calls and mid-write rollback preserves active plan');
  if(process.argv.includes('--visual')) {
    const output=path.join(__dirname,'../.expo/coach-report.html');
    fs.mkdirSync(path.dirname(output),{recursive:true});
    const sample=[];
    for(const day of rows.slice(0,7)) {
      const {blocks}=await data.getWorkoutForDate(day.date,original);
      const work=blocks.filter(b=>!(/warm|cool/i.test(b.name)));
      sample.push({date:day.date,label:['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][day.day_of_week],
        format:day.wod_type || (day.is_rest_day?'Rest':work.some(b=>b.has_gps)?'Run':'Strength'),
        blocks:work.map(b=>({name:b.name,cap:b.time_cap,items:b.exercises.map(e=>[e.name,e.sets,e.weight].filter(Boolean).join(' · '))}))});
    }
    const sessions=rows.slice(0,84).filter(d=>/^(BENCHMARK|RETEST|WOD · ENDURANCE)/.test(d.wod_name))
      .map(d=>[d.week_number,d.wod_name,d.wod_cap]);
    const report={sessions,swapReport,sample,examples,initial:conditioning.blocks.find(b=>b.is_amrap).name,
      guides:Object.keys(offlineGuides).length, videos:Object.keys(demoPages).length, count:library.length,
      weeks:result.totalWeeks,days:rows.length,eligible:eligible.length,
      loads:['beginner','intermediate','advanced','elite'].map(level=>[level,scaleWodWeight('225 lb','deadlift',{barbell:{maxWeight:155}}, {},level)])};
    const template=fs.readFileSync(path.join(__dirname,'coach-report.html'),'utf8');
    fs.writeFileSync(output,template.replace('/*RESULTS*/null',JSON.stringify(report).replaceAll('<','\\u003c')));
    log('Visual report',output);
  }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
