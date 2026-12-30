// Synthetic evals only. Capture the transport before the simulated app installs its local fetch.
const path=require('node:path'), fs=require('node:fs');
const transport=globalThis.fetch;

function provider(mode) {
  if (mode==='--cli') return viaCli;
  if (mode!=='--api') throw Error('Choose --cli or --api for live evaluations.');
  const local=path.join(__dirname,'..','.env.coach.local');
  const read=file=>fs.existsSync(file)?require('dotenv').parse(fs.readFileSync(file)):{};
  const tests=read(local);
  let key=process.env.ANTHROPIC_API_KEY || tests.ANTHROPIC_API_KEY || process.env.CLAUDE_TOKEN;
  if (!key) {
    const app=read(path.join(__dirname,'..','.env'));
    key=app.ANTHROPIC_API_KEY || app.CLAUDE_TOKEN;
  }
  if (!key) throw Error('Set ANTHROPIC_API_KEY in .env.coach.local or use --cli with a signed-in Claude Code session.');
  return payload=>viaApi(payload,key);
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
      body:JSON.stringify(payload),signal:AbortSignal.timeout(30000)
    });
    if (![429,529,503].includes(response.status)) break;
    await new Promise(resolve=>setTimeout(resolve,Number(response.headers.get('retry-after')||4)*1000));
  }
  if (response.status===401) throw Error('Claude API key rejected. Check ANTHROPIC_API_KEY or use --cli.');
  if (!response.ok) throw Error('Provider returned '+response.status);
  return response.json();
}
module.exports={provider};
