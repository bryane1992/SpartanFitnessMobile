// Synthetic evals only. Capture the transport before the simulated app installs its local fetch.
const path=require('node:path'), fs=require('node:fs');
const transport=globalThis.fetch;

// The Windows setup dialog saves a user-scoped DPAPI blob outside the repo.
// Decrypt only for opt-in API tests. Never pass a key as a process argument.
function windowsKey() {
  if (process.platform!=='win32' || !process.env.LOCALAPPDATA) return;
  const file=path.join(process.env.LOCALAPPDATA,'GritOS','coach-test-key.dpapi');
  if (!fs.existsSync(file)) return;
  const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const command=[
    "$ErrorActionPreference='Stop'",
    'Add-Type -AssemblyName System.Security',
    "$file=Join-Path $env:LOCALAPPDATA 'GritOS\\coach-test-key.dpapi'",
    '$data=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($file),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)',
    'try { [Console]::OpenStandardOutput().Write($data,0,$data.Length) } finally { [Array]::Clear($data,0,$data.Length) }'
  ].join(';');
  const result=require('node:child_process').spawnSync(ps,['-NoProfile','-NonInteractive','-Command',command],
    {windowsHide:true,timeout:15000,stdio:['ignore','pipe','ignore']});
  const value=result.stdout?.toString('utf8');
  result.stdout?.fill(0);
  if (result.status!==0 || !/^sk-ant-(?!admin|oat|sid)[\x21-\x7e]{17,}$/.test(value))
    throw Error('Cannot open the local Charlie test key. Run npm run setup:charlie again.');
  return value;
}

function provider(mode) {
  if (mode==='--cli') return viaCli;
  if (mode!=='--api') throw Error('Choose --cli or --api for live evaluations.');
  const key=testKey();
  return payload=>viaApi(payload,key);
}
function testKey() {
  const local=path.join(__dirname,'..','.env.coach.local');
  const read=file=>fs.existsSync(file)?require('dotenv').parse(fs.readFileSync(file)):{};
  let key=process.env.ANTHROPIC_API_KEY || windowsKey() || read(local).ANTHROPIC_API_KEY || process.env.CLAUDE_TOKEN;
  if (!key) {
    const app=read(path.join(__dirname,'..','.env'));
    key=app.ANTHROPIC_API_KEY || app.CLAUDE_TOKEN;
  }
  if (!key) throw Error('Run npm run setup:charlie on Windows, set ANTHROPIC_API_KEY, or use --cli with Claude Code.');
  return key;
}
async function availableModels() {
  const response=await transport('https://api.anthropic.com/v1/models?limit=100',{
    headers:{'x-api-key':testKey(),'anthropic-version':'2023-06-01'},
    redirect:'error',signal:AbortSignal.timeout(15000)
  });
  if (!response.ok) throw Error('Model list returned '+response.status);
  return (await response.json()).data.map(m=>m.id);
}
// Optional independent model check via the signed-in Claude CLI. No tools,
// project settings or actual athlete history. It does not test the app proxy.
async function viaCli(payload) {
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'gritos-synthetic-'));
  const packaged=path.join(path.dirname(process.execPath),'node_modules/@anthropic-ai/claude-code/bin/claude.exe');
  const exe=process.env.CLAUDE_CLI_PATH || (process.platform==='win32' && fs.existsSync(packaged)?packaged:'claude');
  // Keep API billing opt-in even on machines with an exported developer key.
  const env={...process.env};
  delete env.ANTHROPIC_API_KEY;
  delete env.ANTHROPIC_AUTH_TOKEN;
  try {
    const result=await new Promise((resolve,reject)=>{
      const child=require('node:child_process').execFile(exe,['-p','--output-format','json','--model',payload.model,
        '--tools','','--strict-mcp-config','--disable-slash-commands','--setting-sources','',
        '--no-session-persistence','--max-turns','1','--system-prompt',payload.system],
        {cwd:dir,env,windowsHide:true,timeout:60000},(error,stdout)=>{
          let reply;
          try {reply=JSON.parse(stdout);} catch {}
          if (error || reply?.is_error || !reply?.result) {
            if (/401|oauth|authenticate|not logged in|please run .*login/i.test(String(reply?.result)))
              return reject(Error('Claude sign-in expired. Run claude auth login --claudeai and retry.'));
            return reject(Error('CLI inference failed ('+(error?.code||reply?.subtype||'no output')+'). Check CLAUDE_CLI_PATH and Claude usage limits.'));
          }
          resolve(reply);
        });
      child.stdin.on('error',()=>{});
      child.stdin.end(payload.messages.length===1 ? payload.messages[0].content :
        payload.messages.map(m=>m.role.toUpperCase()+'\n'+m.content).join('\n\n'));
    });
    if (!Object.keys(result.modelUsage||{}).some(k=>k.startsWith(payload.model))) throw Error('CLI model mismatch: '+Object.keys(result.modelUsage||{}).join(','));
    return {content:[{type:'text',text:result.result}],stop_reason:'end_turn'};
  } finally { try { fs.rmdirSync(dir); } catch {} }
}
async function viaApi(payload,key) {
  let response;
  for (let attempt=0;attempt<3;attempt++) {
    response=await transport('https://api.anthropic.com/v1/messages',{
      method:'POST',headers:{'Content-Type':'application/json','x-api-key':key,'anthropic-version':'2023-06-01'},
      body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(30000)
    });
    if (![429,529,503].includes(response.status)) break;
    await new Promise(resolve=>setTimeout(resolve,Number(response.headers.get('retry-after')||4)*1000));
  }
  if (response.status===401) throw Error('Claude API key rejected. Check ANTHROPIC_API_KEY or rerun npm run setup:charlie.');
  if (response.status===400) {
    const data=await response.json().catch(()=>null);
    if (/credit balance|purchase credits/i.test(data?.error?.message || ''))
      throw Error('Anthropic reports insufficient API credits for the developer key.');
  }
  if (!response.ok) throw Error('Provider returned '+response.status);
  return response.json();
}
module.exports={provider,availableModels};
