// Read-only checks against the GritOS RevenueCat project. No customer lookups or purchases.
const {execFileSync}=require('node:child_process');
const {existsSync}=require('node:fs');
const path=require('node:path');
const {plans}=require('../supabase/functions/_shared/aiPolicy.js');
const cli=path.resolve(__dirname,'../.expo/rc-tools/node_modules/@revenuecat/cli/bin/rc.js');
const args=process.argv.slice(2);
const annual=args.includes('--annual');
const profile=args.find(a=>a.startsWith('--profile='))?.slice(10);
const project='projca670b1e';
const apple='appc120db07b0';
const test='app8380da3baa';
const endpoint='https://nyvanilszqnjdwmxnybd.supabase.co/functions/v1/membership-webhook';

function read(command,filter) {
  const local=existsSync(cli);
  const flags=profile?['--profile',profile]:[];
  try {
    const result=execFileSync(local?process.execPath:'rc',[
      ...(local?[cli]:[]),...flags,'--project-id',project,'--no-input',
      ...command.split(' '),'--json','--format',filter
    ],{encoding:'utf8',timeout:30000,stdio:['ignore','pipe','pipe']});
    return JSON.parse(result);
  } catch {
    throw Error('Unable to read '+command+'. Check the RevenueCat CLI installation, profile and project access.');
  }
}

function check(ok,reason) {
  if (!ok) throw Error(reason);
}

function checkOffering(app,expected,other,products) {
  const preview=read('offerings preview '+app,'.data | {current_offering_id,offerings:[.offerings[] | {identifier,packages:[.packages[].platform_product_identifier]}]}');
  check(preview.current_offering_id==='default','Unexpected current offering');
  const packages=name=>preview.offerings.find(o=>o.identifier===name)?.packages || [];
  const actual=packages(expected);
  check(!packages(other).length,'Products crossed stores in '+other);
  check(actual.length===products.length && products.every(p=>actual.includes(p.product)),
    'Unexpected '+expected+' products for '+app+' ('+actual.join(', ')+')');
}

function checkWebhook() {
  const expected=['initial_purchase','renewal','cancellation','uncancellation','expiration','billing_issue','refund_reversed'];
  // Filter inside the CLI so headers and other integration URLs never enter logs.
  const matches=read('webhooks list',
    '[.data.items[] | select(.url=="'+endpoint+'") | {app_id,environment,status,event_types}]');
  check(matches.length===1,'Expected exactly one GritOS membership webhook at the production URL');
  const [hook]=matches;
  check(hook.app_id===apple && hook.environment==='production' && hook.status==='active',
    'Check membership webhook status, Apple app and production filter');
  check(hook.event_types?.length===expected.length && expected.every(kind=>hook.event_types.includes(kind)),
    'Check membership webhook event filters');
  console.log('PASS active production Apple webhook, destination and seven subscription event filters');
}

function verify() {
  const config=read('apps show '+apple,'.data.app_store | {bundle_id,subscription_key_configured,app_store_connect_api_key_configured}');
  check(config.bundle_id==='com.gritos.app' && config.subscription_key_configured && config.app_store_connect_api_key_configured,
    'Check the Apple bundle identifier and credential status flags');
  const entitlements=read('entitlements list','.data.items | map({id,lookup_key})');
  for(const tier of ['pro','elite']) {
    const entry=entitlements.find(e=>e.lookup_key===tier);
    check(entry,'Missing entitlement '+tier);
    const links=read('entitlements products '+entry.id,'.data.items | map({app_id,store_identifier})');
    const expected=plans.filter(p=>p.tier===tier);
    for(const app of [apple,test]) {
      const attached=links.filter(l=>l.app_id===app).map(l=>l.store_identifier);
      check(attached.length===expected.length && expected.every(p=>attached.includes(p.product)),
        'Check '+tier+' entitlement assignments for '+app);
    }
  }
  console.log('PASS Apple credential flags and both stores’ Pro and Elite product links');
  checkOffering(apple,'default','gritos_test_store',plans.filter(p=>annual||p.term==='month'));
  checkOffering(test,'gritos_test_store','default',plans);
  const simulated=read('offerings verify ofrng10c973f973',
    '[.data.packages[].products[] | {sku:.product.store_identifier,period:.product.subscription.duration,usd:[.prices[] | select(.currency=="USD") | .amount_micros]}]');
  for(const plan of plans) {
    const product=simulated.find(p=>p.sku===plan.product);
    check(product?.period===(plan.term==='month'?'P1M':'P1Y') && product.usd.includes(Math.round(plan.usd*1e6)),
      'Check Test Store duration or USD price for '+plan.product);
  }
  console.log('PASS Apple SDK preview ('+(annual?'monthly and annual':'monthly only')+'), isolated Test Store preview and four test prices');
  checkWebhook();
  console.log('Apple billing, trial eligibility and restore still require a signed sandbox build.');
}

try { verify(); } catch (error) { console.error(error.message);process.exitCode=1; }
