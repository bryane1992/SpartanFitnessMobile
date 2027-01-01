// Offline callbacks through real JSX components, using a minimal hooks host, not a device.
const path=require('node:path'),babel=require('@babel/core'),assert=require('node:assert/strict');
process.env.TZ='America/New_York';
const profile=require('./morgan.json');
let seed=124;
const NativeDate=Date; let now=NativeDate.parse(profile.createdAt);
global.Date=class extends NativeDate {
  constructor(...args){super(...(args.length?args:[now]));}
  static now(){return now}
};
const tick=(seconds=1)=>{now+=seconds*1000};
const setTime=time=>{now=NativeDate.parse(time)};
const log=process.env.JOURNEY_DEBUG ? console.log : ()=>{};
console.log=()=>{};
const payloads=[];
let fixtures=[];
global.fetch=async(_,options)=>{
  assert.equal(options.headers['x-gritos-coach'],'goals-v2');
  const msg=JSON.parse(options.body).messages;
  payloads.push(msg);
  if(fixtures.length) {
    const fixture=fixtures.shift();
    if(fixture!==null)return {ok:true,json:async()=>({content:[{text:JSON.stringify(fixture)}]})};
  }
  throw Error('Offline / no network');
};
const runtime=require('../offline-runtime.cjs')();
const {load,sql,storage}=runtime;
const db=load('../src/data/database');
const store=load('../src/store/useWorkoutStore').default;
const performance=load('../src/store/usePerformanceStore').default;
const {coachFocus,coachThread}=load('../src/core/coachDay');
const state=()=>store.getState();
const day=()=>state().todayWorkout;
const rows=()=>day().blocks.flatMap(b=>b.exercises);
const work=()=>day().blocks.filter(b=>!/warm|cool/i.test(b.name)).flatMap(b=>b.exercises);
const summary=(d=day())=>[d.date,d.title,d.is_completed?'[done]':'',...d.blocks.map(b=>'\n '+b.name+' '+(b.time_cap||'')+': '+
  b.exercises.map(e=>e.name+' '+e.sets+' '+e.weight+(e.actual_reps?' ('+e.actual_reps+' @'+e.actual_weight+')':'')+(e.is_completed?' ✓':'')).join(' | '))].join(' ');

const settle=()=>new Promise(done=>setImmediate(done));
let owner;
const React={
  createElement:(type,props,...children)=>({type,props:props||{},children:children.flat(Infinity).filter(c=>typeof c==='object'?!!c:typeof c==='string'||typeof c==='number')}),
  Fragment:'fragment',
  useContext:()=>{},
  useCallback:fn=>fn,
  useState:initial=>{
    const screen=owner,i=screen.cursor++,prev=screen.hooks;
    if(!(i in prev))prev[i]=typeof initial==='function'?initial():initial;
    return [prev[i],v=>{prev[i]=typeof v==='function'?v(prev[i]):v}];
  },
  useRef:initial=>React.useState(()=>({current:initial}))[0],
  useEffect:(fn,deps)=>{
    const screen=owner,i=screen.cursor++,prev=screen.hooks;
    if(i in prev&&deps?.length===prev[i].deps?.length&&deps.every((v,j)=>v===prev[i].deps[j]))return;
    screen.effects.push(()=>{prev[i]?.cleanup?.();prev[i]={cleanup:fn(),deps}});
  },
};
const keyboard={
  events:new Map(),dismissals:0,
  addListener(event,cb){this.events.set(event,cb);return {remove:()=>this.events.delete(event)};},
  dismiss(){this.dismissals++;this.events.get('keyboardWillHide')?.();},
};
const native=new Proxy({__esModule:true,Keyboard:keyboard,Dimensions:{get:()=>({width:375,height:800})},StyleSheet:{create:o=>o},Platform:{OS:'ios'},
  PanResponder:{create:opts=>({panHandlers:opts})},AppState:{addEventListener:()=>({remove(){}})},Alert:{alert:(...args)=>log('ALERT',...args)}},
  {get:(obj,k)=>k in obj?obj[k]:k});
const mod=def=>({__esModule:true,default:def});
const readStore=Object.assign((sel=x=>x)=>sel(state()),store);
const modules={
  react:React,'react-native':native,'react-native-safe-area-context':native,'@react-navigation/native':{useFocusEffect:fn=>React.useEffect(fn,[])},
  '../store/useSubscriptionStore':mod(sel=>sel({tier:'pro',isPro:true,canUse:()=>true})),
  '../store/useWorkoutStore':mod(readStore),'../store/usePerformanceStore':mod(()=>performance.getState()),
  '../data/accountLifecycle':{},'../data/membershipEvents':{membershipEvent:()=>{}},'expo-constants':{},
  '../data/animatedGuides':{animatedGuides:{}},'../data/coachReports':{},'../components/PlanStartPicker':mod('PlanStartPicker'),
  '../components/ExerciseDetailModal':mod('ExerciseDetailModal'),'../components/WodTimer':mod('WodTimer'),
  './ExerciseSwapModal':mod('ExerciseSwapModal'),
};
function component(name) {
  const file=path.resolve(__dirname,'../../src',name+'.js');
  const code=babel.transformFileSync(file,{configFile:false,babelrc:false,plugins:['@babel/plugin-transform-react-jsx','@babel/plugin-transform-modules-commonjs']}).code;
  const mod={};
  new Function('require','exports',code)(id=>modules[id]||load(path.resolve(path.dirname(file),id)),mod);
  return mod;
}
modules['../utils/units']=component('utils/units');
modules['../data/coachApi']=component('data/coachApi');
const onboard=component('screens/Onboarding').default;
const coach=component('components/CoachChat').default;
const today=component('screens/TodayWorkout').default;
const swap=component('screens/ExerciseSwapModal').default;
const tracker=component('screens/PerformanceTracker').default;
const text=node=>typeof node==='object'?node?.children?.map(text).join(' ').trim().replace(/ +/g,' ')||'':String(node);
const flatten=node=>node&&typeof node==='object'?[node,...node.children.flatMap(flatten)]:[];
class Host{
  constructor(fn,props){this.fn=fn;this.props=props;this.hooks=[]}
  draw(){
    this.cursor=0;this.effects=[];owner=this;
    this.tree=this.fn(this.props);this.nodes=flatten(this.tree);
    owner=null;
    this.effects.forEach(f=>f());
    return this;
  }
  items(type){return this.nodes.filter(n=>n.type===type||n.type.name===type)}
  async mount(){this.draw();await settle();this.draw();await settle();return this.draw()}
  async tap(match){
    const buttons=this.draw().items('TouchableOpacity');
    const target=buttons.find(n=>typeof match==='string'?text(n)===match:match.test(text(n)));
    if(!target)throw Error('No button '+match+' in '+buttons.map(text).join(' | '));
    if(target.props.disabled)throw Error('Disabled '+match);
    await target.props.onPress(); await settle();this.draw();
  }
  input(i,value){this.draw().items('TextInput')[i].props.onChangeText(value);this.draw()}
  end(i,value){this.draw().items('TextInput')[i].props.onEndEditing({nativeEvent:{text:value}});this.draw()}
  close(){this.hooks.forEach(h=>h?.cleanup?.())}
}
async function start(){
  Math.random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
  const setup=await new Host(onboard,{navigation:{replace:dest=>log('Open',dest)}}).mount();
  for(const choice of [/^Get Stronger/,'NEXT','Female',['5','7','148'],/^Non-runner/,'NEXT',
    /^Intermediate/,'11+ regular','Comfortable','Yes','1–4','30+ min','Within a month',['85','135','165'],'NEXT',
    /^Full Gym/,'NEXT','NEXT','3 days','Tue','Thu','Sat','45 min','NEXT',/^Traditional Gym/,/^Maintain/,'8 weeks','NEXT',
    [profile.additionalNotes],'BUILD MY PLAN']){
    if(Array.isArray(choice))choice.forEach((v,i)=>setup.input(i,v));
    else await setup.tap(choice);
  }
  const saved=JSON.parse(storage.get('userProfile'));
  assert.deepEqual(saved,profile);
  assert.match(text(setup.tree),/Weeks? [1-8]–8/);
  assert.doesNotMatch(text(setup.tree),/Weeks 9-12/);
  await setup.tap('OPEN MY PLAN');setup.close();
  tick(60);
}
async function chat(){
  const focus=coachFocus(state(),'Workout'),planId=state().currentPlanId,sessionId=coachThread(planId,focus.date);
  const screen=await new Host(coach,{focus,planId,sessionId,visible:true,onClose:()=>{},onOpenWorkout:async()=>state().loadWorkoutForDate(focus.date)}).mount();
  const latest=()=>screen.hooks[1].at(-1);
  async function send(msg,isTap=false){
    tick(18);
    if(!isTap)screen.input(0,msg);
    await screen.tap(isTap?msg:'SEND');
    const reply=latest();
    log('\n'+(isTap?'Tap':'Morgan'),msg,'\nCharlie',reply.fallback?'[Using local rules]':'',reply.content);
    for(const o of reply.options||[])log(' ',o.label,o.description||'');
    return reply;
  }
  return {sessionId,screen,latest,send,tap:btn=>send(btn,true)};
}
const workout=async()=>new Host(today,{navigation:{}}).mount();
const stats=async()=>new Host(tracker,{}).mount();
async function lift(view,id){
  view.draw();
  const n=view.items('ExerciseRow').find(n=>n.props.exercise.id===id);
  if(!n)throw Error('No exercise '+id);
  const h=await new Host(n.type,n.props).mount();
  h.items('TouchableOpacity')[0].props.onPress();h.draw();
  return h;
}
async function alternatives(view,id){
  const h=await lift(view,id);
  h.items('TouchableOpacity')[0].props.onLongPress();view.draw();
  if(!view.items('ExerciseSwapModal').length)return {names:[]};
  const modal=await new Host(swap,view.items('ExerciseSwapModal')[0].props).mount();
  const list=modal.items('FlatList')[0]?.props;
  if(!list)return{names:[]};
  return {names:list.data.map(x=>x.name),choose:async name=>{
    const item=list.data.find(x=>x.name===name);
    assert(item,'No choice '+name);
    await flatten(list.renderItem({item})).find(n=>n.type==='TouchableOpacity'&&text(n).startsWith(name)).props.onPress();await settle();view.draw();
  }};
}
module.exports={start,chat,workout,stats,lift,alternatives,db,sql,storage,state,day,work,rows,summary,load,log,settle,text,tick,setTime,assert,payloads,fixtures,keyboard};
