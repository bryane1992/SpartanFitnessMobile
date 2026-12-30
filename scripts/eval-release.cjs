const assert=require('node:assert/strict');
const babel=require('@babel/core');
const path=require('node:path');

function load(file,stubs={}) {
  const {code}=babel.transformFileSync(path.resolve(__dirname,'..',file+'.js'),{
    configFile:false,babelrc:false,plugins:['@babel/plugin-transform-modules-commonjs']
  });
  const exports={};
  new Function('exports','require','__DEV__',code)(exports,id=>{
    if (!(id in stubs)) throw Error('Missing test dependency '+id);
    return stubs[id];
  },false);
  return exports;
}
const policy=load('supabase/functions/_shared/aiPolicy');
const shared={'../../supabase/functions/_shared/aiPolicy':policy};
const subscriptions=load('src/core/subscriptions',shared);
const {handleAI}=load('supabase/functions/_shared/handleAI',{'./aiPolicy.js':policy});

function device(initial={}) {
  const map=new Map(Object.entries(initial));
  const data={
    getItem:async k=>map.get(k)??null,
    setItem:async(k,v)=>map.set(k,v),
    removeItem:async k=>map.delete(k),
    multiSet:async pairs=>pairs.forEach(([k,v])=>map.set(k,v)),
    multiGet:async keys=>keys.map(k=>[k,map.get(k)??null]),
    multiRemove:async keys=>keys.forEach(k=>map.delete(k))
  };
  const stubs={'@react-native-async-storage/async-storage':data};
  return {map,stubs,boot:()=>load('src/data/accountStorage',stubs)};
}

// Run the actual global launcher with no mounted Workout screen. A tab switch
// may change the viewed date but must not change today's thread.
async function globalCoach(code) {
  const today='2026-12-17',later='2026-12-19';
  const dates={localDay:()=>today};
  const day=load('src/core/coachDay',{'./planDates':dates,'../data/database':{}});
  const slots=[],events=[];
  let index,route='Settings';
  const state={currentPlanId:'alpha',selectedDate:later,todayWorkout:null,
    loadWorkoutForDate:async date=>events.push(date)};
  const store=Object.assign(select=>select(state),{getState:()=>state});
  const nav={getCurrentRoute:()=>({name:route}),navigate:(...args)=>events.push(args)};
  const deps={
    react:{useState(value){
      const i=index++;
      if(i>=slots.length) slots.push(value);
      return [slots[i],next=>{slots[i]=typeof next==='function'?next(slots[i]):next;}];
    },createElement:(type,props,...children)=>({type,props,children}),useEffect:()=>{}},
    'react-native':{StyleSheet:{create:s=>s},TouchableOpacity:'button'},
    '@react-navigation/bottom-tabs':{createBottomTabNavigator:()=>({})},
    '@react-navigation/stack':{createStackNavigator:()=>({})},
    '@sentry/react-native':{init(){},wrap:x=>x},
    './src/navigation/navigationRef':{navigationRef:{current:nav}},
    './src/core/planDates':dates,'./src/core/coachDay':day,
    './src/store/useWorkoutStore':store,
    './src/store/useSubscriptionStore':selector=>selector({canUse:()=>true,isPro:true}),
    './src/components/CoachChat':'chat'
  };
  const launcher=new Function('exports','require',code+'\nreturn CoachLauncher;')({},id=>deps[id]||{});
  const render=()=>{index=0;return launcher({routeName:route,children:'stack'}).children;};
  const press=()=>render().find(v=>v?.type==='button').props.onPress();
  const chat=()=>render().find(v=>v?.type==='chat').props;
  press();
  assert.equal(chat().focus.date,today);
  assert.equal(chat().sessionId,'coach-alpha-'+today);
  const key=chat().key;
  chat().onClose();
  state.todayWorkout={plan_id:'alpha',date:later};
  for (route of ['Track','Progress','Stats','ExerciseLibrary','WodLibrary','GpsRunTracker']) {
    press();
    assert.equal(chat().key,key);
    assert.equal(chat().focus.date,today);
    assert.equal(!!chat().onOpenWorkout,route!=='GpsRunTracker');
    chat().onClose();
  }
  for (route of ['Paywall','Onboarding']) assert(!render().some(v=>v?.type==='button'));
  route='Workout';
  press();
  assert.equal(chat().key,key);
  assert.equal(chat().focus.other,later);
  await chat().onOpenWorkout();
  assert.deepEqual(events,[today,['Main',{screen:'Workout'},{pop:true}]]);
  assert.equal(chat().visible,false);
  console.log('PASS global Charlie launcher, Settings to Workout thread and direct link to the correct date');
}

async function appBoot() {
  const {code}=babel.transformFileSync(path.join(__dirname,'../App.js'),{configFile:false,babelrc:false,
    plugins:['@babel/plugin-transform-react-jsx','@babel/plugin-transform-modules-commonjs']});
  await globalCoach(code);
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  const session={user:{id:'fixture',email:'sensitive@email.invalid'}};
  for (const mode of ['login','restored','reset','confirm','failure']){
    let onAuth,onLink,config,stop,cleanup,exchanges=0;
    const events=[],state=[];
    const react={
      useState:v=>{const i=state.push(v)-1;return [v,x=>{state[i]=x;}];},
      useRef:current=>({current}),createElement:()=>({}),useEffect:fn=>{stop=fn;}
    };
    const auth={
      getSession:async()=>({data:{session:mode==='restored'?session:null},error:mode==='failure'}),
      onAuthStateChange:fn=>{onAuth=fn;return {data:{subscription:{unsubscribe(){}}}};},
      exchangeCodeForSession:async code=>{
        assert.equal(code,'valid');exchanges++;
        onAuth(mode==='reset'?'PASSWORD_RECOVERY':'SIGNED_IN',session);
        return {data:{session,redirectType:mode==='reset'?'recovery':null}};
      }
    };
    const nav=()=>({});
    const sub={remove(){}};
    const deps={
      react,'react-native':{StyleSheet:{create:x=>x},Alert:{alert(){}},AppState:{addEventListener:()=>sub},
        Linking:{addEventListener:(_,fn)=>{onLink=fn;return sub;},getInitialURL:async()=>mode==='reset'?'gritos://auth/reset?code=valid':null}},
      '@react-navigation/bottom-tabs':{createBottomTabNavigator:nav},'@react-navigation/stack':{createStackNavigator:nav},
      '@sentry/react-native':{init:opts=>{config=opts;},wrap:fn=>fn},
      './src/data/supabase':{supabase:{auth}},'expo-file-system/legacy':{deleteAsync:async()=>{}},
      './src/data/accountStorage':{__esModule:true,default:{getItem:async()=>'true'},
        activateAccount:async id=>events.push('bind '+id),pinLegacyOwner:async id=>events.push('pin '+(id||'none'))},
      './src/data/accountLifecycle':{sealAccount:async()=>events.push('seal'),stopTracking:async()=>{},finishDeletion:async()=>false},
      './src/data/database':{initDatabase:async()=>events.push('db')},'./src/utils/units':{loadUnits:async()=>events.push('units')},
      './src/store/useWorkoutStore':{getState:()=>({loadPlanMeta:async()=>events.push('plan'),loadTodayWorkout:async()=>events.push('workout')})},
      './src/store/useSubscriptionStore':{getState:()=>({initialize:async id=>events.push('pay '+id)})},
      expo:{reloadAppAsync:async()=>events.push('reload')}
    };
    const app={};
    new Function('exports','require',code)(app,id=>deps[id]||{});
    app.default();cleanup=stop();await tick();
    const redacted=config.beforeSend({message:'sensitive',user:session.user,extra:{text:'sensitive'},breadcrumbs:['sensitive'],
      exception:{values:[{type:'sensitive',value:'sensitive',stacktrace:{frames:[{filename:'sensitive',vars:{note:'sensitive'}}]}}]}});
    assert(!JSON.stringify(redacted).includes('sensitive'));
    if(mode==='failure'){assert(state[4] && !events.length);cleanup();continue;}
    onLink({url:'other://auth/reset?code=valid'});
    if(mode==='reset'){
      assert(state[3] && exchanges===1);
      assert.deepEqual(events,['pin none']);
    } else {
      if(mode==='login'){
        assert.deepEqual(events,['pin none']);
        onAuth('SIGNED_IN',session);
      }
      if(mode==='confirm') onLink({url:'gritos://auth/confirm?code=valid'});
      await tick();
      assert.equal(exchanges,mode==='confirm'?1:0);
      onAuth('TOKEN_REFRESHED',session);
      assert.equal(state[1],session);
      assert.deepEqual(events,['pin '+(mode==='restored'?'fixture':'none'),'bind fixture','units','db','pay fixture','plan','workout']);
    }
    onAuth('SIGNED_OUT',null);
    assert.equal(state[1],null);assert.equal(state[0],true);
    await tick();assert.deepEqual(events.slice(-2),['seal','reload']);
    cleanup();
  }
  console.log('PASS App startup, restored and new login, recovery and confirmation links, logout, outage and crash redaction');
}

async function accounts() {
  const legacy={userProfile:'private',planMeta:'A',userUnits:'metric',onboardingComplete:'true',coachApiKey:'old'};
  const d=device(legacy);
  const a=d.boot();
  assert.throws(()=>a.default.getItem('planMeta'));
  await a.pinLegacyOwner('a');
  await a.activateAccount('a');
  assert.equal(a.activeAccount().filename,'spartan_fitness.db');
  assert.equal(await a.default.getItem('planMeta'),'A');
  assert(!d.map.has('userProfile') && !d.map.has('coachApiKey'));
  a.lockAccount();
  assert.throws(()=>a.default.setItem('userProfile','stale'));
  await assert.rejects(a.activateAccount('b'));
  const b=d.boot();
  await b.pinLegacyOwner('b');
  await b.activateAccount('b');
  assert.equal(b.activeAccount().filename,'gritos-b.db');
  for (const k of ['userProfile','planMeta','userUnits','aiConsent']) assert.equal(await b.default.getItem(k),null);
  await b.default.setItem('planMeta','B');
  const again=d.boot();
  await again.activateAccount('a');
  assert.equal(await again.default.getItem('userProfile'),'private');
  const unclaimed=device(legacy).boot();
  await unclaimed.pinLegacyOwner(null);
  await unclaimed.activateAccount('next');
  assert.equal(await unclaimed.default.getItem('userProfile'),null);
  assert.equal(unclaimed.activeAccount().filename,'gritos-next.db');

  const vault=new Map();
  const secure={getItemAsync:async k=>vault.get(k)??null,setItemAsync:async(k,v)=>{
    assert(v.length<=1600);vault.set(k,v);
  },deleteItemAsync:async k=>vault.delete(k)};
  const {sessionVault}=load('src/data/sessionVault',{...d.stubs,'expo-secure-store':secure});
  const jwt='test-🧗'.repeat(1200);
  d.map.set('sb_token',jwt);
  assert.equal(await sessionVault.getItem('token'),jwt);
  assert(!d.map.has('sb_token') && vault.size>1);
  assert.equal(await sessionVault.getItem('token'),jwt);
  const fresh=load('src/data/sessionVault',{...device().stubs,'expo-secure-store':secure});
  assert.equal(await fresh.sessionVault.getItem('token'),null);
  await sessionVault.setItem('token','new');
  assert.equal(vault.size,1);
  await sessionVault.removeItem('token');
  assert.equal(vault.size,0);

  let rpc={error:{},data:null},deleted=[],blocked=false,fail=true;
  const store={setState(){},getInitialState(){},getState:()=>({reset:async()=>{}})};
  const life=load('src/data/accountLifecycle',{...d.stubs,'./accountStorage':again,
    react:{createContext(){}},'./database':{closeDatabase:async()=>{}},'./sessionVault':{sessionVault},
    './supabase':{authKey:'auth',supabase:{rpc:async (name,args)=>{
      assert.equal(name,'delete_gritos_account');assert.equal(args.expected_user,'a');return rpc;
    }}},
    'expo':{reloadAppAsync:async()=>{}},'expo-location':{hasStartedLocationUpdatesAsync:async()=>false},
    '../utils/locationTask':{resetLocationState(){},locationState:{}},'../store/useWorkoutStore':store,
    '../store/usePerformanceStore':store,'../store/useSubscriptionStore':store,
    'expo-file-system/legacy':{getInfoAsync:async()=>({exists:true}),deleteAsync:async()=>{}},
    'expo-sqlite':{defaultDatabaseDirectory:'file:///test',deleteDatabaseAsync:async f=>{
      if(fail) throw Error('interrupted');deleted.push(f);
    }}
  });
  const remove=()=>life.deleteAccount(()=>{blocked=true;});
  await assert.rejects(remove());
  rpc={data:false};
  await assert.rejects(remove());
  assert(!blocked && !deleted.length && await again.default.getItem('planMeta')==='A');
  rpc={data:true};
  await assert.rejects(remove(),/interrupted/);
  assert(blocked);
  fail=false;
  assert(await life.finishDeletion());
  assert(!await life.finishDeletion());
  assert.deepEqual(deleted,['spartan_fitness.db']);
  assert(!d.map.has('account.a.planMeta'));
  assert.equal(d.map.get('account.b.planMeta'),'B');
  console.log('PASS account A/B, signed-out migration, vault rollover, reinstall, failed and interrupted deletion');
}

async function wodCatalog() {
  const {DatabaseSync}=require('node:sqlite');
  const sql=new DatabaseSync(':memory:');
  let rejectId;
  const handle={
    execAsync:async q=>sql.exec(q),
    getFirstAsync:async(q,params=[])=>sql.prepare(q).get(...params),
    getAllAsync:async(q,params=[])=>sql.prepare(q).all(...params),
    runAsync:async(q,params=[])=>{
      if (/INSERT INTO wods /.test(q) && params[0]===rejectId) throw Error('write interrupted');
      return sql.prepare(q).run(...params);
    },
    withTransactionAsync:async fn=>{
      sql.exec('BEGIN IMMEDIATE');
      try {await fn();sql.exec('COMMIT');}
      catch (error) {sql.exec('ROLLBACK');throw error;}
    }
  };
  const owner={filename:'catalog.db'};
  const seed=load('src/data/wodSeed');
  const expected=seed.getWods();
  const db=load('src/data/database',{
    './accountStorage':{activeAccount:()=>owner,default:{getItem:async()=>null}},
    '../core/planDates':{localDay:()=>'2026-12-17'},
    './exerciseSeed':{seedExercises:()=>[],seedAlternatives:()=>[]},'./wodSeed':seed,
    'expo-sqlite':{openDatabaseAsync:async()=>handle}
  });
  await db.initDatabase();
  assert.ok(expected.length>=150);
  const assertCatalog=async()=>{
    const rows=await db.getWodsFromDb();
    assert.equal(rows.length,expected.length);
    const index=new Map(rows.map(w=>[w.id,w]));
    for(const w of expected){
      const row=index.get(w.id);
      assert.equal(row.name,w.name);
      assert.deepEqual(row.movements,w.movements);
      assert.equal(row.category,w.category);
      assert.equal(row.rx_weight,w.rxWeight||'');
    }
  };
  await assertCatalog();
  sql.exec(`ALTER TABLE wod_history DROP COLUMN wod_name;
    INSERT INTO wods (id,name,category,type,movements) VALUES ('old','Past workout','test','AMRAP','[]');
    INSERT INTO wod_history (wod_id,date,score,notes) VALUES ('old','2026-12-16','7','saved');
    INSERT INTO plan_days (plan_id,date,day_of_week,week_number,phase,title) VALUES ('fixture','2026-12-16',3,1,'build','Original plan');
    INSERT INTO plan_blocks (plan_day_id,sort_order,name) VALUES (1,1,'Past workout');`);
  rejectId=expected[4].id;
  await assert.rejects(db.initDatabase(),/write interrupted/);
  assert.ok(await db.getWodById('old'));
  rejectId=null;
  await db.initDatabase();
  assert.equal(await db.getWodById('old'),null);
  await db.saveWodResult('fran','6:30','time',true,'new');
  assert.equal(await db.resetWodLibrary(),expected.length);
  await assertCatalog();
  const stats=await db.getWodStats();
  assert.deepEqual(stats.recentScores.map(x=>[x.wod_name,x.score]),[['FRAN','6:30'],['Past workout','7']]);
  assert.equal((await db.getWodHistory('old'))[0].notes,'saved');
  assert.equal(sql.prepare('SELECT name FROM plan_blocks').get().name,'Past workout');
  sql.close();
  console.log('PASS local WOD catalog, old score names, plan preservation, repeated resets and rollback',expected.length);
}

async function isolatedDatabases() {
  const {DatabaseSync}=require('node:sqlite');
  const deviceStorage=device();
  const files=new Map();
  async function open(id) {
    const account=deviceStorage.boot();
    await account.pinLegacyOwner(null);
    await account.activateAccount(id);
    const db=load('src/data/database',{
      './accountStorage':account,'../core/planDates':{},'./exerciseSeed':{},'./wodSeed':{},
      'expo-sqlite':{openDatabaseAsync:async file=>{
        if (!files.has(file)) files.set(file,new DatabaseSync(':memory:'));
        const sql=files.get(file);
        return {execAsync:async q=>sql.exec(q),get:()=>sql.prepare('select * from records').all(),closeAsync:async()=>{}};
      }}
    });
    const handle=await db.getDatabase();
    await handle.execAsync('create table if not exists records(kind text)');
    return {account,db,handle};
  }
  const a=await open('a');
  await a.handle.execAsync("insert into records values ('chat'),('injury'),('run'),('plan')");
  a.account.lockAccount();
  await assert.rejects(a.db.getDatabase());
  await a.db.closeDatabase();
  const b=await open('b');
  assert.equal(b.handle.get().length,0);
  await b.handle.execAsync("insert into records values ('private')");
  const restore=await open('a');
  assert.deepEqual(restore.handle.get().map(r=>r.kind),['chat','injury','run','plan']);
  for (const sql of files.values()) sql.close();
  console.log('PASS real SQLite A to B to A with app database selection, sign-out lock and offline reopen');
}

async function preview() {
  const {firstPreviewDay,planAccess}=load('src/core/planAccess',{'./planDates':load('src/core/planDates')});
  const start='2026-12-29';
  const day={date:'2027-01-05'};
  assert.equal(firstPreviewDay(null,start),start);
  assert.equal(firstPreviewDay(start,'2027-02-03'),start);
  assert.equal(firstPreviewDay(start,'2026-12-22'),'2026-12-22');
  assert.equal(planAccess({date:'2027-01-04'},start,false),'open');
  assert.equal(planAccess(day,start,false),'locked');
  assert.equal(planAccess(day,start,true),'open');
  assert.equal(planAccess({...day,has_log:1},start,false),'history');
  assert.equal(planAccess({...day,blocks:[{exercises:[{actual_reps:'7'}]}]},start,false),'history');
  assert.equal(planAccess({...day,blocks:[{amrap_rounds:'5'}]},start,false),'history');
  assert.equal(planAccess({...day,blocks:[{exercises:[{sets:'4x10'}]}]},start,false),'locked');
  const {stubs,map}=device();
  const dates=load('src/core/planDates');
  let generations=0;
  const store=load('src/store/useWorkoutStore',{
    zustand:require('zustand'),
    '../core/planAccess':load('src/core/planAccess',{'./planDates':dates}),
    '../core/planDates':dates,'../core/movePlan':{},
    '../data/accountStorage':stubs['@react-native-async-storage/async-storage'],
    './useSubscriptionStore':{getState:()=>({canUse:()=>false})},
    '../data/database':{getWorkoutForDate:async()=>null,getPlanOverview:async()=>[]},
    '../data/adaptiveTraining':{},
    '../core/aiPlanGenerator':{generateAIPlan:async()=>({planId:++generations,startDate:start})}
  }).default;
  const generate=store.getState().generateNewPlan;
  const pending=generate({planStartDate:start});
  await assert.rejects(generate({planStartDate:start}),/Already generating/);
  await pending;
  assert.equal(map.get('planPreviewStart'),start);
  assert.equal(generations,1);
  assert.equal(store.getState().isGenerating,false);
  console.log('PASS seven calendar days across year end, no reset on regeneration, paid unlock and partial history');
}

function billingConfig(testStore=false) {
  return load('src/data/billingStore',{
    'react-native':{Platform:{OS:'ios'}},
    'expo-constants':{expoConfig:{extra:{revenueCatApiKeyIos:testStore?'test_fixture':'appl_fixture'}}}
  });
}

async function paywall(monthlyOnly=false,testStore=false) {
  const billing=billingConfig(testStore);
  const {code}=babel.transformFileSync(path.join(__dirname,'../src/screens/PaywallScreen.js'),{
    configFile:false,babelrc:false,plugins:['@babel/plugin-transform-react-jsx','@babel/plugin-transform-modules-commonjs']});
  const state=[],alerts=[],bought=[],events=[];
  let eligible=2,skuOverride;
  let i=0,init=true,back=0,id=billing.billingUser('a'),cancel=true,tier='free',restore=0;
  const react={
    useState:v=>{const k=i++;if(init)state[k]=v;return [state[k],x=>{state[k]=x;}];},
    useEffect:fn=>{if(init)queueMicrotask(fn);},createElement:(type,props,...children)=>({type,props,children})
  };
  const pkgs=policy.plans.filter(p=>!monthlyOnly||p.term==='month').map((p,index)=>({identifier:'package-'+index,product:{
    identifier:p.product,price:p.usd,currencyCode:'USD',priceString:'$'+p.usd,
    subscriptionPeriod:p.term==='year'?'P1Y':'P1M',introPrice:{cycles:1,price:0,period:'P1W'}
  }})).reverse();
  const deps={react,'react-native':{Alert:{alert:title=>alerts.push(title)},StyleSheet:{create:x=>x},Platform:{OS:'ios'}},
    '../data/accountStorage':{activeAccount:()=>({id:'a'})},'../core/subscriptions':subscriptions,
    '../data/billingStore':billing,
    '../data/membershipEvents':{membershipEvent:(...args)=>events.push(args)},
    '../store/useSubscriptionStore':()=>({isLoading:false,refresh:async()=>tier,tier:'free'}),
    'react-native-purchases':{isConfigured:async()=>true,getAppUserID:async()=>id,
      INTRO_ELIGIBILITY_STATUS:{INTRO_ELIGIBILITY_STATUS_ELIGIBLE:2},
      checkTrialOrIntroductoryPriceEligibility:async ids=>Object.fromEntries(ids.map(k=>[k,{status:eligible}])),
      getOfferings:async()=>({current:{availablePackages:testStore?[]:pkgs},
        all:{gritos_test_store:{availablePackages:testStore?pkgs:[]}}}),
      purchasePackage:async p=>{if(cancel)throw {userCancelled:true};bought.push(p.product.identifier);
        return {customerInfo:{entitlements:{active:{[tier]:{isActive:true,store:billing.receiptStore,expirationDate:new Date(Date.now()+86400000).toISOString(),
          productIdentifier:skuOverride||p.product.identifier}}}}};},
      restorePurchases:async()=>{restore++;}}};
  const mod={};
  new Function('exports','require',code)(mod,id=>deps[id]||{});
  function controls(){
    i=0;const buttons=[];
    const collect=node=>{
      if(Array.isArray(node))return node.forEach(collect);
      if(node?.props?.onPress)buttons.push(node.props);
      node?.children?.forEach(collect);
    };
    const tree=mod.default({navigation:{goBack(){back++;}}});
    collect(tree);
    init=false;
    return {rendered:JSON.stringify(tree),plans:buttons.filter(b=>b.accessibilityRole==='radio'),
      buy:buttons.find(b=>b.onPress.name==='handlePurchase').onPress,
      restore:buttons.find(b=>b.onPress.name==='handleRestore').onPress};
  }
  controls();await new Promise(resolve=>setImmediate(resolve));
  const menu=controls();
  if (testStore) {
    assert.equal(menu.plans.length,4);
    assert.match(menu.rendered,/Simulate purchase/);
    assert(!menu.rendered.includes('Start 7-day free trial'));
    assert(!menu.rendered.includes('Apple Subscriptions'));
    cancel=false;tier='elite';menu.plans[3].onPress();
    await controls().buy();
    assert.deepEqual(bought,['gritos_elite_annual']);
    assert.equal(back,1);
    console.log('PASS isolated Test Store offering, simulated annual checkout and no real billing prompt');
    return;
  }
  assert.match(menu.rendered,/Start 7-day free trial/);
  if (monthlyOnly) {
    assert.equal(menu.plans.length,2);
    assert(!menu.rendered.includes('Annual'));
    assert(!menu.rendered.includes('179.99'));
    console.log('PASS only configured monthly products shown when annual packages are missing');
    return;
  }
  assert.match(menu.rendered,/179.99/);
  assert.match(menu.rendered,/269.99/);
  assert.match(menu.rendered,/Continue with Free/);
  assert.equal(menu.plans.length,4);assert(menu.plans[0].accessibilityState.checked);
  await menu.buy();assert(!alerts.length && !back && !bought.length);
  cancel=false;
  menu.plans[1].onPress();
  tier='pro';await controls().buy();
  assert.deepEqual(bought,['gritos_elite_monthly']);
  assert.equal(alerts.pop(),'Check your subscription');assert.equal(back,0);
  tier='elite';await controls().buy();
  assert.equal(back,1);
  tier='free';await controls().restore();assert.equal(back,1);
  tier='pro';await controls().restore();assert.equal(back,2);
  id='b';await controls().restore();await controls().buy();
  assert.equal(restore,2);assert.equal(bought.length,2);assert.equal(back,2);
  id='a';tier='pro';menu.plans[2].onPress();
  assert.match(controls().rendered,/179.99.year/);
  skuOverride='gritos_pro_monthly';
  await controls().buy();assert.equal(back,2);
  skuOverride=null;eligible=1;await controls().buy();assert.equal(bought.length,3);
  assert(!controls().rendered.includes('Start 7-day free trial'));
  await controls().buy();
  assert.equal(bought.at(-1),'gritos_pro_annual');assert.equal(back,3);
  assert.deepEqual(events.filter(e=>e[0]==='paywall'),[['paywall']]);
  assert(events.some(e=>e[0]==='cancelled'));
  assert(events.some(e=>e[0]==='checkout' && e[1]==='gritos_pro_annual'));
  console.log('PASS paywall defaults, cancel, upgrade pending, success, restore, single dismissal and switched identity');
}

async function payments() {
  // Isolate environment variables so a build guard never needs real credentials.
  const config=babel.transformFileSync(path.join(__dirname,'../app.config.js'),{
    configFile:false,babelrc:false,plugins:['@babel/plugin-transform-modules-commonjs']}).code;
  function iosBuild(key,profile='production'){
    const out={};
    new Function('exports','require','process',config)(out,()=>({}),{env:{
      EAS_BUILD_PROFILE:profile,EAS_BUILD_PLATFORM:'ios',REVENUECAT_IOS_KEY:key
    }});
    return out.default.expo.extra.revenueCatApiKeyIos;
  }
  assert.throws(()=>iosBuild('sk_fixture','preview'),/public RevenueCat/);
  assert.throws(()=>iosBuild('test_fixture'),/Apple SDK key/);
  assert.throws(()=>iosBuild(undefined),/Apple SDK key/);
  assert.equal(iosBuild('test_fixture','preview'),'test_fixture');
  assert.equal(iosBuild('appl_fixture'),'appl_fixture');
  const [pro,elite]=policy.plans;
  const usd=policy.plans.map(plan=>({product:{identifier:plan.product,price:plan.usd,priceString:'$'+plan.usd,currencyCode:'USD'}}));
  assert.deepEqual(usd.map(p=>p.product.price),[19.99,29.99,179.99,269.99]);
  assert.equal(subscriptions.yearlySavings(usd[2],usd),25);
  assert.equal(subscriptions.yearlySavings(usd[3],usd),25);
  assert.equal(subscriptions.offeredPlans([{product:{...usd[0].product,price:9.99}}]).length,0);
  assert.equal(subscriptions.offeredPlans([{product:{...usd[0].product,price:9.99}}],'ECU').length,1);
  assert.equal(subscriptions.offeredPlans([{product:{...usd[2].product,subscriptionPeriod:'P1M'}}]).length,0);
  for (const [period,price,cycles,status,expected] of [['P1W',0,1,2,true],['P7D',0,1,2,true],['P1W',0,1,0,false],['P1W',0,1,1,false],['P1W',1,1,2,false],['P1W',0,2,2,false],['P1M',0,1,2,false]]) {
    const product={...usd[2].product,introPrice:{cycles,price,period}};
    assert.equal(subscriptions.trialAvailable({product},{[product.identifier]:{status}},2),expected);
  }
  const pkg=p=>({identifier:p.tier==='elite'?'custom':'$rc_monthly',product:{identifier:p.product,priceString:'$9.99',price:9.99}});
  assert.deepEqual(subscriptions.offeredPlans([pkg(elite),{},pkg(pro),pkg(pro),pkg({product:'unknown'})]),[pkg(pro),pkg(elite)]);
  const future=new Date(Date.now()+3600000).toISOString();
  const info={entitlements:{active:{elite:{isActive:true,store:'APP_STORE',productIdentifier:elite.product,expirationDate:future}}}};
  assert.equal(subscriptions.customerTier(info),'elite');
  const apple=billingConfig(),test=billingConfig(true);
  const simulated=structuredClone(info);
  simulated.entitlements.active.elite.store='TEST_STORE';
  assert.equal(subscriptions.customerTier(simulated,apple.receiptStore),'free');
  assert.equal(subscriptions.customerTier(info,test.receiptStore),'free');
  assert.equal(subscriptions.customerTier(simulated,test.receiptStore),'elite');
  assert.equal(apple.billingUser('a'),'a');
  assert.equal(test.billingUser('a'),'test_a');
  assert.deepEqual(test.billingPackages({current:{availablePackages:usd}}),[]);
  assert.deepEqual(apple.billingPackages({all:{gritos_test_store:{availablePackages:usd}}}),[]);
  let signals=0;
  for(const config of [test,apple]) {
    const analytics=load('src/data/membershipEvents',{
      './billingStore':config,'./accountStorage':{activeAccount:()=>({id:'a'})},
      './supabase':{supabase:{rpc:async()=>{signals++;}}}
    });
    await analytics.membershipEvent('checkout',pro.product);
    assert.equal(signals,config.testStore?0:1);
  }
  const expired=structuredClone(info);
  expired.entitlements.active.elite.expirationDate='2020-01-01';
  assert.equal(subscriptions.customerTier(expired),'free');
  let current,configured=false,fetch=async()=>info,listener;
  const purchases={isConfigured:async()=>configured,configure:({appUserID})=>{configured=true;current=appUserID;},
    getAppUserID:async()=>current,logIn:async id=>{current=id;},logOut:async()=>{current=null;},
    getCustomerInfo:()=>fetch(),addCustomerInfoUpdateListener:l=>{listener=l;},
    removeCustomerInfoUpdateListener:l=>{assert.equal(listener,l);listener=null;}};
  const store=load('src/store/useSubscriptionStore',{
    'react-native-purchases':purchases,'react-native':{Platform:{OS:'ios'}},zustand:require('zustand'),
    '../data/billingStore':apple,'../navigation/navigationRef':{},
    '../data/accountStorage':{activeAccount:()=>({id:'a'})},'../core/subscriptions':subscriptions
  }).default;
  await store.getState().initialize('a');
  assert.equal(store.getState().tier,'elite');
  let finish;
  fetch=()=>new Promise(resolve=>{finish=resolve;});
  const old=store.getState().refresh();
  await store.getState().reset();
  finish(info);await old;
  assert.equal(store.getState().tier,'free');
  assert.equal(listener,null);
  fetch=async()=>expired;
  await store.getState().initialize('a');
  assert.equal(store.getState().tier,'free');
  assert.equal(current,'a');
  console.log('PASS RevenueCat product mapping, entitlement expiration, login, logout and stale refresh');
}

async function billing() {
  const {membershipWebhook,billingRow}=load('supabase/functions/_shared/membershipWebhook',{'./aiPolicy.js':policy});
  const {randomUUID}=require('node:crypto');
  const key=randomUUID();
  const env={get:k=>k==='RC_APP_ID'?'app':key};
  const event={app_id:'app',id:randomUUID(),app_user_id:randomUUID(),environment:'PRODUCTION',store:'APP_STORE',
    type:'RENEWAL',is_trial_conversion:true,price:19.99,product_id:'gritos_pro_monthly',period_type:'NORMAL',
    event_timestamp_ms:Date.now(),expiration_at_ms:Date.now()+40000,subscriber_attributes:{notes:'SECRET'}};
  const writes=new Map();
  let writeError;
  const db={from:table=>({upsert:async(row,options)=>{
    assert.equal(table,'membership_billing');
    assert.deepEqual(options,{onConflict:'event_id',ignoreDuplicates:true});
    if (writeError) return {error:writeError};
    writes.set(row.event_id,row);
    return {};
  }})};
  const send=(body,auth=key)=>membershipWebhook(new Request('https://test.invalid',{method:'POST',
    headers:{authorization:'Bearer '+auth},body:JSON.stringify({event:body})}),db,env);
  assert.equal((await send(event,randomUUID())).status,401);
  assert.equal((await send({type:'TEST'})).status,200);
  for(const bad of [{environment:'SANDBOX'},{app_id:'other'},{store:'OTHER'},{product_id:'unknown'}])
    assert.equal((await send({...event,...bad})).status,200);
  writeError={code:'23503'};
  assert.equal((await send(event)).status,200);
  writeError={code:'08006'};
  assert.equal((await send(event)).status,503);
  writeError=null;
  assert(!writes.size);
  assert.equal((await send(event)).status,200);
  assert.equal((await send(event)).status,200);
  assert.equal(writes.size,1);
  const row=writes.get(event.id);
  assert(!JSON.stringify(row).includes('SECRET'));
  assert.equal(row.gross_usd,19.99);assert(row.converted);
  const cancel={...event,type:'CANCELLATION'};
  assert.equal(billingRow(cancel,'app').gross_usd,0);
  assert.equal(billingRow({...cancel,price:-19.99},'app').gross_usd,-19.99);
  assert.equal(billingRow({...event,price:null},'app').gross_usd,null);
  console.log('PASS authenticated billing webhook, sandbox exclusion, redaction, retries, cancellation and refunds');
}

async function privacy() {
  const account=device().boot();
  await account.activateAccount('a');
  let choice=0,calls=0;
  const ai=load('src/data/aiConsent',{...shared,'./accountStorage':account,
    'react-native':{Alert:{alert:(_title,_body,items)=>items[choice].onPress()}}});
  const api=load('src/data/coachApi',{...shared,'./aiConsent':ai,'expo-constants':{},
    './supabase':{getAuthToken:async()=>{calls++;return null;}},'../core/coachIntent':{}});
  const messages=[{role:'user',content:'legs tired'}];
  const ctx={profile:{weight:99123,bmi:88888,additionalNotes:'SECRET'},recentPrs:[{exercise_name:'SECRET'}],
    injuries:[{body_part:'SECRET'}],workout:{title:'Pull',date:'2026-12-16'}};
  const ask=()=>api.requestCoachIntent(messages,ctx,'pro');
  assert.equal(await ask(),null);
  assert.equal(calls,0);
  choice=1;
  assert.equal(await ask(),null);
  await ai.requestAI(true);
  await assert.rejects(ask(),/authenticated/);
  await ai.withdrawAI();
  assert.equal(await ask(),null);
  assert.equal(calls,1);
  const payload=api.intentPayload([...Array(7).fill({role:'assistant',content:'🧗'.repeat(800)}),...messages],ctx);
  assert(policy.byteLength(payload)<=policy.MAX_BYTES);
  assert(!/SECRET|99123|88888/.test(JSON.stringify(payload)));
  assert(payload.messages.at(-1).content.includes('legs tired'));
  console.log('PASS consent declined, allowed, withdrawn, sensitive profile filtering and UTF-8 request bound');
}

async function proxy() {
  const [pro]=policy.plans;
  const expires_date=new Date(Date.now()+300000).toISOString();
  for (const plan of policy.plans) {
    const customer={entitlements:{[plan.tier]:{product_identifier:plan.product,expires_date}},
      subscriptions:{[plan.product]:{store:'app_store',period_type:'trial',is_sandbox:false,expires_date}}};
    assert.equal(policy.verifiedPlan(customer),plan);
    assert.equal(subscriptions.customerTier({entitlements:{active:{[plan.tier]:{isActive:true,store:'APP_STORE',productIdentifier:plan.product,expirationDate:expires_date}}}}),plan.tier);
    customer.subscriptions[plan.product].store='test_store';
    assert.equal(policy.verifiedPlan(customer,true),undefined);
  }
  const record={store:'app_store',is_sandbox:false,expires_date};
  const subscriber={entitlements:{pro:{product_identifier:pro.product,expires_date}},subscriptions:{[pro.product]:record}};
  assert.equal(policy.verifiedPlan(subscriber),pro);
  record.is_sandbox=true;
  assert(!policy.verifiedPlan(subscriber));
  assert.equal(policy.verifiedPlan(subscriber,true),pro);
  record.is_sandbox=false;
  record.refunded_at='yesterday';
  assert(!policy.verifiedPlan(subscriber));
  delete record.refunded_at;
  let sent=0,auth=true,ticket='reservation',source=subscriber,providerOK=true;
  const db={auth:{getUser:async()=>({data:auth?{user:{id:'fixture'}}:{}})},
    rpc:async(name,args)=>{
      assert.equal(name,'reserve_ai_request');assert.equal(args.p_tier,'pro');assert.equal(args.p_user,'fixture');
      return {data:ticket};
    },
    from:table=>({update:row=>({eq:async()=>{assert.equal(table,'ai_usage');assert.deepEqual(row,{tokens_in:20,tokens_out:2});}})})};
  const send=async(url,opts)=>{
    if(url.endsWith('/subscribers/fixture')) return Response.json({subscriber:source});
    sent++;
    assert.equal(JSON.parse(opts.body).model,policy.COACH_MODEL);
    assert.equal(JSON.parse(opts.body).system,[policy.ACTIVITY_PROMPT,policy.INTENT_PROMPT,policy.GOAL_PROMPT,policy.GOAL_PROMPT][sent-1]);
    return providerOK?Response.json({content:[{text:'ok'}],usage:{input_tokens:20,output_tokens:2}}):new Response('secret',{status:401});
  };
  const ask=(extra={},planner)=>handleAI(new Request('https://test.invalid',{method:'POST',
    headers:{Authorization:'Bearer fixture',...(planner?{'x-gritos-coach':planner}:{})},body:JSON.stringify({consentVersion:policy.CONSENT_VERSION,
    task:'coach',messages:[{role:'user',content:'test'}],...extra})}),db,{get:()=> 'fixture-key'},send);
  for(const bad of [{model:'other'},{max_tokens:1},{skip_rate_limit:true},{consentVersion:null},{task:'review'},
    {messages:[{role:'system',content:'test'}]},{messages:[{role:'user',content:'a'.repeat(16000)}]}])
      assert.equal((await ask(bad)).status,400);
  auth=false;assert.equal((await ask()).status,401);
  auth=true;source={};assert.equal((await ask()).status,403);
  source=subscriber;ticket=null;assert.equal((await ask()).status,429);
  assert.equal(sent,0);
  ticket='reservation';
  assert.equal((await ask({task:'activity'})).status,200);
  assert.equal((await ask()).status,200);
  assert.equal((await ask({},policy.COACH_PLANNER)).status,200);
  providerOK=false;
  const failure=await ask({},policy.COACH_PLANNER);
  assert.equal(failure.status,502);
  assert(!(await failure.text()).includes('secret'));
  assert.equal(sent,4);
  console.log('PASS server verification, denied free/sandbox/refunded access, forged limits, quota, provider failure and numeric logging');
}

(async()=>{await appBoot();await accounts();await isolatedDatabases();await wodCatalog();await payments();await preview();await paywall(true);await paywall();await paywall(false,true);await billing();await privacy();await proxy();})().catch(e=>{console.error(e);process.exitCode=1;});
