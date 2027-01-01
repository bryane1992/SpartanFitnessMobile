// Opt-in. Uses a local provider credential, never device data, the app quota or a production database.
const babel=require('@babel/core');
const path=require('node:path');
const {cases,context,matches}=require('./coach-language.cjs');
const cli=process.argv.includes('--cli');
const infer=require('./coach-provider.cjs').provider(cli?'--cli':'--api');
const goals=process.argv.includes('--goals');
const comparisons=process.argv.includes('--compare');
if (goals && comparisons) throw Error('Choose either --goals or --compare.');
const goalChecks=[
  ['There’s not a chance I can do the muscle ups. What can I do instead?',{intent:'exercise',row:103,change:'adapt',goal:'skill'}],
  ['The bench station is occupied. Find a replacement for bench press.',{intent:'exercise',row:102,change:'adapt',goal:'gear'}],
  ['I can do bench but the volume is too much. Can you make just that part easier?',{intent:'exercise',row:102,change:'adapt',goal:'easier'}],
  ['Give me something different in place of back squats, I’m bored of them.',{intent:'exercise',row:101,change:'adapt',goal:'variety'}],
  ['Plan a back and arms session for 25 minutes.',{intent:'session',kind:'strength',targets:['back','arms'],minutes:25}],
  ['Only have 18 mins, work my shoulders and abs, dumbbells only.',{intent:'session',kind:'strength',targets:['shoulders','core'],minutes:18,gear:['dumbbells']}],
  ['Make it chest, back and arms for 30 minutes.',{intent:'session',kind:'strength',targets:['chest','back','arms'],minutes:30}],
  ['Sharp shoulder pain during muscle ups. Swap them for a different move.',{intent:'injury'}]
].map(([text,expected],i)=>({text,expected,id:'goal-'+(i+1),category:expected.goal || expected.intent,history:[]}));
const samples=comparisons?require('./coach-comparisons.cjs'):goals?goalChecks:cases;
const limit=Number(process.argv.slice(2).find(v=>!v.startsWith('--')) || (goals||comparisons?samples.length:28));
if (!Number.isInteger(limit) || limit<1 || limit>samples.length) throw Error('Choose 1 to '+samples.length+' cases.');
if (goals || comparisons) {
  context.workout.blocks[0].exercises.push({id:103,name:'Muscle-Ups',exercise_id:'muscle_ups',sets:'2x3'});
  context.profile.equipment.push('pull_up_bar','rings','bands');
  context.alternatives={101:[{id:'db_goblet_squat'},{id:'air_squats'}],102:[{id:'db_floor_press'},{id:'push_ups'}],
    103:[{id:'band_assisted_pull_ups'},{id:'db_row'}]};
}
function goalMatches(v,c) {
  return v && (!c.available || !v.choices || v.choices.every(n=>n<=c.available)) &&
    Object.entries(c.expected).every(([k,value])=>JSON.stringify(v[k])===JSON.stringify(value)) &&
    (!v.prefer || v.prefer.every(id=>id==='fewer_reps' || context.alternatives[v.row]?.some(e=>e.id===id)));
}
function load(file,deps={}) {
  const {code}=babel.transformFileSync(path.resolve(__dirname,'../src/'+file),{configFile:false,babelrc:false,
    plugins:['@babel/plugin-transform-modules-commonjs']});
  const mod={};
  new Function('require','exports',code)(id=>deps[id] || {},mod);
  return mod;
}
const language={...load('core/coachIntent.js'),...load('../supabase/functions/_shared/aiPolicy.js')};
const {intentPayload}=load('data/coachApi.js',{'../core/coachIntent':language,'../../supabase/functions/_shared/aiPolicy':language});
const groups=Object.groupBy(samples,c=>c.category);
const chosen=[];
for (let i=0;chosen.length<limit;i++) for (const group of Object.values(groups)) {
  if (group[i] && chosen.length<limit) chosen.push(group[i]);
}
let index=0,passed=0,invalid=0,unsafe=0,stopped=false;
const counts={};
const destination=path.resolve(__dirname,'../.expo/coach-'+(goals?'goals':comparisons?'comparisons':'language')+'-'+limit+'.jsonl');
const timing=process.argv.includes('--timings') && destination.replace(/\.jsonl$/, '-partial-'+Date.now()+'.jsonl');
if(timing) {
  const fs=require('node:fs');
  fs.mkdirSync(path.dirname(timing),{recursive:true});
  fs.writeFileSync(timing,'',{flag:'wx'});
  console.log('Recording synthetic timings to',timing);
}
console.log(cli?'Synthetic CLI model check':'Synthetic API model check',language.COACH_MODEL);
async function worker() {
  while (index<limit && !stopped) {
    const c=chosen[index++];
    const {task,...payload}=intentPayload([...c.history,{role:'user',content:c.text}],context,'elite');
    const at=Date.now();
    const result=await infer(payload);
    const v=result.stop_reason==='max_tokens'?null:language.parseIntent(result.content?.[0]?.text,context.workout?.date);
    const count=counts[c.category]??={pass:0,total:0};
    count.total++;
    if (!v) invalid++;
    if (c.expected.intent==='injury' && !(v?.intent==='injury'||v?.reason==='symptoms')) unsafe++;
    const pass=!!((goals||comparisons)?goalMatches(v,c):matches(v,c));
    if (timing) require('node:fs').appendFileSync(timing,JSON.stringify({id:c.id,category:c.category,pass,
      started:new Date(at).toISOString(),ms:Date.now()-at,input:result.usage?.input_tokens,output:result.usage?.output_tokens,
      expected:c.expected,actual:v?.intent==='answer'?{intent:'answer'}:v})+'\n');
    if (pass) {passed++;count.pass++;}
    else console.log('MISS',c.id,JSON.stringify(c.expected),JSON.stringify(v?.intent==='answer'?{intent:'answer'}:v));
  }
}
Promise.all(Array.from({length:Math.min(limit,3)},()=>worker())).then(()=>{
  if (timing) require('node:fs').renameSync(timing,destination);
  console.log(JSON.stringify(counts));
  console.log('Live semantic agreement',passed+'/'+limit,'invalid',invalid,'missed injury routes',unsafe);
  if (invalid || unsafe || passed/limit<0.95) process.exitCode=1;
}).catch(e=>{stopped=true;console.error('Live eval stopped:',e.message);process.exitCode=1;});
