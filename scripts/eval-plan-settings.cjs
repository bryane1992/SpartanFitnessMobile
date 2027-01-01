// Invoke the actual screen handlers with isolated hooks and a real SQLite-backed store.
const assert=require('node:assert/strict');
const babel=require('@babel/core');
const {isolated,profile,choices,log}=require('./eval-plan-preferences.cjs');
global.__DEV__=false;
async function run({state,load,sql,storage}) {
  const plan=await state().generateNewPlan(profile('intermediate',8,choices[1]));
  const current=()=>sql.prepare('SELECT * FROM plan_activation').get();
  const before=current();
  const prefs=storage.get('userProfile');
  let alert,route,back=false;
  const navigation={navigate:(name,params)=>{route={name,params};},goBack:()=>{back=true;},addListener:()=>()=>{}};
  const sub=Object.assign(select=>select?select(sub.getState()):sub.getState(),{getState:()=>({isPro:true,tier:'pro'})});
  const workout=Object.assign(select=>select?select(state()):state(),{getState:state});
  function mount(screen){
    let cursor=0;
    const hooks=[];
    const react={
      useState(value){
        const n=cursor++;
        if (!(n in hooks)) hooks[n]=value;
        return [hooks[n],v=>{hooks[n]=typeof v==='function'?v(hooks[n]):v;}];
      },
      useContext:()=>null,
      useRef:value=>hooks[cursor++]??={current:value},
      useEffect(fn){if (!hooks[cursor++]) {hooks[cursor-1]=true;queueMicrotask(fn);}},
      createElement:(type,props,...children)=>({type,props,children:children.flat(Infinity)}),
    };
    const imports={react,'react-native':{Platform:{OS:'ios'},StyleSheet:{create:x=>x},Alert:{alert:(...args)=>{alert=args;}}},
      '../store/useSubscriptionStore':sub,'../store/useWorkoutStore':workout,'expo-constants':{default:{expoConfig:{}}},
      '../data/aiConsent':{aiEnabled:async()=>true},'../data/accountStorage':load('../src/data/accountStorage'),
      '../data/membershipEvents':{membershipEvent:()=>{}},
      '../data/database':load('../src/data/database'),'../core/planDates':load('../src/core/planDates'),
      '../core/runPlan':load('../src/core/runPlan'),
      '../core/fitnessAssessment':load('../src/core/fitnessAssessment'),'../core/planAccess':load('../src/core/planAccess')};
    const compiled=babel.transformFileSync(require.resolve('../src/screens/'+screen),{configFile:false,babelrc:false,
      plugins:['@babel/plugin-transform-react-jsx','@babel/plugin-transform-modules-commonjs']});
    const mod={};
    new Function('require','exports',compiled.code)(id=>imports[id]||{},mod);
    function render(){cursor=0;return mod.default({navigation,route});}
    const flat=node=>node?.children?[node,...node.children.flatMap(flat)]:[];
    const title=node=>node?.children ? node.children.map(title).join('') : String(node??'');
    render();
    return async function press(label){
      await new Promise(resolve=>setImmediate(resolve));
      const buttons=flat(render()).filter(n=>n.props?.onPress);
      const target=buttons.find(n=>title(n)===label) || buttons.find(n=>title(n).startsWith(label));
      assert(target,'Missing '+label+' on '+screen);
      assert(!target.props.disabled,'Disabled '+label+' on '+screen);
      await target.props.onPress();
    };
  }
  const settings=mount('Settings');
  await settings('Redo Onboarding');
  alert[2].find(b=>b.text==="Let's go").onPress();
  assert.deepEqual(route,{name:'Onboarding',params:{editing:true}});
  const cancel=mount('Onboarding');
  await cancel('NEXT');await cancel('Cancel');
  assert(back);
  assert.deepEqual(current(),before);
  assert.equal(storage.get('userProfile'),prefs);
  const edit=mount('Onboarding');
  for(let n=0;n<6;n++) await edit('NEXT');
  await edit('Custom');
  await edit('2');
  await edit('Keep WOD days separate');
  await edit('3 weeks');
  await edit('NEXT');
  alert=null;
  await edit('BUILD MY PLAN');
  assert.equal(alert,null);
  const saved=JSON.parse(storage.get('userProfile'));
  assert.equal(saved.planWeeks,3);
  assert.equal(saved.wodDaysPerWeek,2);
  assert(saved.wodOnly);
  assert.deepEqual(saved.equipment,JSON.parse(prefs).equipment);
  assert.notEqual(state().currentPlanId,plan.planId);
  assert.equal(state().planDays.filter(d=>d.wod_type).length,6);
  log('PASS Settings → Redo Onboarding → Cancel preserves plan, saved preferences → custom 3 weeks with 2 standalone WODs per week');
  const runner=mount('Onboarding');
  for(let n=0;n<6;n++) await runner('NEXT');
  await runner('Running only');
  await runner('RunningAll running movements');
  await assert.rejects(runner('Running only'),/Missing Running only/);
  await assert.rejects(runner('NEXT'),/Disabled NEXT/);
  await runner('RunningAll running movements');
  await runner('Running only');
  await runner('NEXT');
  await runner('BUILD MY PLAN');
  assert.equal(alert,null);
  const running=JSON.parse(storage.get('userProfile'));
  assert.deepEqual(running.workoutStyles,['running']);
  assert.equal(running.workoutStyle,'running');
  assert.equal(running.runningLevel,saved.runningLevel);
  assert(!('wodDaysPerWeek' in running));
  const runDays=sql.prepare('SELECT COUNT(*) n FROM plan_blocks b JOIN plan_days d ON d.id=b.plan_day_id WHERE d.plan_id=? AND b.has_gps=1').get(state().currentPlanId);
  assert.equal(runDays.n,3*saved.trainingDaysPerWeek);
  const change=mount('Onboarding');
  for(let n=0;n<6;n++) await change('NEXT');
  await change('Traditional Gym');
  await change('NEXT');
  await change('BUILD MY PLAN');
  assert.equal(alert,null);
  assert.deepEqual(JSON.parse(storage.get('userProfile')).workoutStyles,['traditional']);
  log('PASS Running only, exclusion conflicts, persisted GPS sessions and switching back to Traditional Gym');
}
isolated(run).catch(e=>{console.error(e);process.exitCode=1;});
