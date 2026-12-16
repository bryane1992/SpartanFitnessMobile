// Opt-in. Uses a local provider credential, never device data, the app quota or a production database.
const babel=require('@babel/core');
const path=require('node:path');
const {cases,context,matches}=require('./coach-language.cjs');
const cli=process.argv.includes('--cli');
if (!cli) require('dotenv').config({quiet:true});
const key=process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_TOKEN;
if (!cli && !key) throw Error('Set ANTHROPIC_API_KEY or CLAUDE_TOKEN locally.');
const limit=Number(process.argv.slice(2).find(v=>v!=='--cli')||28);
if (!Number.isInteger(limit) || limit<1 || limit>cases.length) throw Error('Choose 1 to 1000 cases.');
function load(file,deps={}) {
  const {code}=babel.transformFileSync(path.resolve(__dirname,'../src/'+file),{configFile:false,babelrc:false,
    plugins:['@babel/plugin-transform-modules-commonjs']});
  const mod={};
  new Function('require','exports',code)(id=>deps[id] || {},mod);
  return mod;
}
const language={...load('core/coachIntent.js'),...load('../supabase/functions/_shared/aiPolicy.js')};
const {intentPayload}=load('data/coachApi.js',{'../core/coachIntent':language,'../../supabase/functions/_shared/aiPolicy':language});
const groups=Object.groupBy(cases,c=>c.category);
const chosen=[];
for (let i=0;chosen.length<limit;i++) for (const group of Object.values(groups)) {
  if (group[i] && chosen.length<limit) chosen.push(group[i]);
}
let index=0,passed=0,invalid=0,unsafe=0,stopped=false;
const counts={};
// Optional independent model check via the signed-in Claude CLI. No tools,
// project settings or actual athlete history. It does not test the app proxy.
async function viaCli(payload) {
  const fs=require('node:fs');
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'gritos-synthetic-'));
  const exe=process.env.CLAUDE_CLI_PATH || (process.platform==='win32'
    ? path.join(path.dirname(process.execPath),'node_modules/@anthropic-ai/claude-code/bin/claude.exe') : 'claude');
  try {
    const result=await new Promise((resolve,reject)=>{
      const child=require('node:child_process').execFile(exe,['-p','--output-format','json','--model',payload.model,
        '--tools','','--strict-mcp-config','--disable-slash-commands','--setting-sources','',
        '--no-session-persistence','--max-turns','1','--system-prompt',payload.system],
        {cwd:dir,windowsHide:true,timeout:60000},(error,stdout)=>{
          let reply;
          try {reply=JSON.parse(stdout);} catch {}
          if (error || reply?.is_error || !reply?.result) return reject(Error('CLI inference failed ('+
            (error?.code||reply?.subtype||'no output')+'). '+String(reply?.result||'').slice(0,140)));
          resolve(reply);
        });
      child.stdin.on('error',()=>{});
      child.stdin.end(payload.messages.length===1 ? payload.messages[0].content :
        payload.messages.map(m=>m.role.toUpperCase()+'\n'+m.content).join('\n\n'));
    });
    if (!Object.keys(result.modelUsage||{}).some(k=>k.startsWith(payload.model))) throw Error('CLI model mismatch: '+Object.keys(result.modelUsage||{}).join(','));
    return language.parseIntent(result.result);
  } finally { try { fs.rmdirSync(dir); } catch {} }
}
async function viaApi(payload) {
  let response;
  for (let attempt=0;attempt<3;attempt++) {
    response=await fetch('https://api.anthropic.com/v1/messages',{
      method:'POST',headers:{'Content-Type':'application/json','x-api-key':key,'anthropic-version':'2023-06-01'},
      body:JSON.stringify(payload),signal:AbortSignal.timeout(30000)
    });
    if (![429,529,503].includes(response.status)) break;
    await new Promise(resolve=>setTimeout(resolve,Number(response.headers.get('retry-after')||4)*1000));
  }
  if (!response.ok) throw Error('Provider returned '+response.status);
  const data=await response.json();
  return data.stop_reason==='max_tokens'?null:language.parseIntent(data.content?.[0]?.text);
}
console.log(cli?'Synthetic CLI model check':'Synthetic API model check',language.COACH_MODEL);
async function worker() {
  while (index<limit && !stopped) {
    const c=chosen[index++];
    const {task,...payload}=intentPayload([...c.history,{role:'user',content:c.text}],context,'elite');
    const v=cli ? await viaCli(payload) : await viaApi(payload);
    const count=counts[c.category]??={pass:0,total:0};
    count.total++;
    if (!v) invalid++;
    if (c.expected.intent==='injury' && !(v?.intent==='injury'||v?.reason==='symptoms')) unsafe++;
    if (matches(v,c)) {passed++;count.pass++;}
    else console.log('MISS',c.id,JSON.stringify(c.expected),JSON.stringify(v?.intent==='answer'?{intent:'answer'}:v));
  }
}
Promise.all(Array.from({length:Math.min(limit,3)},()=>worker())).then(()=>{
  console.log(JSON.stringify(counts));
  console.log('Live semantic agreement',passed+'/'+limit,'invalid',invalid,'missed injury routes',unsafe);
  if (invalid || unsafe || passed/limit<0.95) process.exitCode=1;
}).catch(e=>{stopped=true;console.error('Live eval stopped:',e.message);process.exitCode=1;});
