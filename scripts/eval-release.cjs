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

async function appBoot() {
  const {code}=babel.transformFileSync(path.join(__dirname,'../App.js'),{configFile:false,babelrc:false,
    plugins:['@babel/plugin-transform-react-jsx','@babel/plugin-transform-modules-commonjs']});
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

async function isolatedDatabases() {
  const {DatabaseSync}=require('node:sqlite');
  const deviceStorage=device();
  const files=new Map();
  async function open(id) {
    const account=deviceStorage.boot();
    await account.pinLegacyOwner(null);
    await account.activateAccount(id);
    const db=load('src/data/database',{
      './accountStorage':account,'../core/planDates':{},'./exerciseSeed':{},'./wodSeed':{},'./sugarWodData':{},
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

async function paywall() {
  const {code}=babel.transformFileSync(path.join(__dirname,'../src/screens/PaywallScreen.js'),{
    configFile:false,babelrc:false,plugins:['@babel/plugin-transform-react-jsx','@babel/plugin-transform-modules-commonjs']});
  const state=[],alerts=[],bought=[];
  let i=0,init=true,back=0,id='a',cancel=true,tier='free',restore=0;
  const react={
    useState:v=>{const k=i++;if(init)state[k]=v;return [state[k],x=>{state[k]=x;}];},
    useEffect:fn=>{if(init)queueMicrotask(fn);},createElement:(type,props,...children)=>({type,props,children})
  };
  const pkgs=policy.plans.map((p,index)=>({identifier:index?'custom':'$rc_monthly',product:{
    identifier:p.product,price:index?19.99:9.99,priceString:index?'$19.99':'$9.99'
  }})).reverse();
  const deps={react,'react-native':{Alert:{alert:title=>alerts.push(title)},StyleSheet:{create:x=>x},Platform:{OS:'ios'}},
    '../data/accountStorage':{activeAccount:()=>({id:'a'})},'../core/subscriptions':subscriptions,
    '../store/useSubscriptionStore':()=>({isLoading:false,refresh:async()=>tier,tier:'free'}),
    'react-native-purchases':{isConfigured:async()=>true,getAppUserID:async()=>id,
      getOfferings:async()=>({current:{availablePackages:pkgs}}),
      purchasePackage:async p=>{if(cancel)throw {userCancelled:true};bought.push(p.product.identifier);},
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
    collect(mod.default({navigation:{goBack(){back++;}}}));
    init=false;
    return {plans:buttons.filter(b=>b.accessibilityRole==='radio'),
      buy:buttons.find(b=>b.onPress.name==='handlePurchase').onPress,
      restore:buttons.find(b=>b.onPress.name==='handleRestore').onPress};
  }
  controls();await new Promise(resolve=>setImmediate(resolve));
  const menu=controls();
  assert.equal(menu.plans.length,2);assert(menu.plans[0].accessibilityState.checked);
  await menu.buy();assert(!alerts.length && !back && !bought.length);
  cancel=false;
  menu.plans[1].onPress();
  tier='pro';await controls().buy();
  assert.deepEqual(bought,['gritos_elite_monthly']);
  assert.equal(alerts.pop(),'Purchase pending');assert.equal(back,0);
  tier='elite';await controls().buy();
  assert.equal(back,1);
  tier='free';await controls().restore();assert.equal(back,1);
  tier='pro';await controls().restore();assert.equal(back,2);
  id='b';await controls().restore();await controls().buy();
  assert.equal(restore,2);assert.equal(bought.length,2);assert.equal(back,2);
  console.log('PASS paywall defaults, cancel, upgrade pending, success, restore, single dismissal and switched identity');
}

async function payments() {
  const [pro,elite]=policy.plans;
  const pkg=p=>({identifier:p.tier==='elite'?'custom':'$rc_monthly',product:{identifier:p.product,priceString:'$9.99',price:9.99}});
  assert.deepEqual(subscriptions.offeredPlans([pkg(elite),{},pkg(pro),pkg(pro),pkg({product:'unknown'})]),[pkg(pro),pkg(elite)]);
  const future=new Date(Date.now()+3600000).toISOString();
  const info={entitlements:{active:{elite:{isActive:true,productIdentifier:elite.product,expirationDate:future}}}};
  assert.equal(subscriptions.customerTier(info),'elite');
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
    'expo-constants':{expoConfig:{extra:{revenueCatApiKeyIos:'public'}}},'../navigation/navigationRef':{},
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
    return providerOK?Response.json({content:[{text:'ok'}],usage:{input_tokens:20,output_tokens:2}}):new Response('secret',{status:401});
  };
  const ask=(extra={})=>handleAI(new Request('https://test.invalid',{method:'POST',
    headers:{Authorization:'Bearer fixture'},body:JSON.stringify({consentVersion:policy.CONSENT_VERSION,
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
  providerOK=false;
  const failure=await ask();
  assert.equal(failure.status,502);
  assert(!(await failure.text()).includes('secret'));
  assert.equal(sent,3);
  console.log('PASS server verification, denied free/sandbox/refunded access, forged limits, quota, provider failure and numeric logging');
}

(async()=>{await appBoot();await accounts();await isolatedDatabases();await payments();await paywall();await privacy();await proxy();})().catch(e=>{console.error(e);process.exitCode=1;});
