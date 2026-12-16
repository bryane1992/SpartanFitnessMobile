// US subscription scenarios, with annual payments spread over 12 months. All amounts are USD. No network or customer data.
// npm run pricing -- [pro_count] [elite_count] [other_monthly_cost] [usage_percent] [annual_percent] [new_pro_trials] [new_elite_trials]
const {plans,MAX_BYTES}=require('../supabase/functions/_shared/aiPolicy.js');
const [pro=16,elite=4,other=100,percent=100,annual=0,trialPro=0,trialElite=0]=process.argv.slice(2).map(Number);
if (![pro,elite,trialPro,trialElite].every(n=>Number.isSafeInteger(n)&&n>=0) || !Number.isFinite(other) || other<0 ||
    ![percent,annual].every(n=>Number.isFinite(n)&&n>=0&&n<=100)) throw Error('Use nonnegative counts and costs with 0–100% usage.');

const scenarios={
  observedMean:(4970.297+5*275.667)/1e6,
  observedP95:0.013945,
  stress:(MAX_BYTES+1000+5*500)/1e6
};
const usd=n=>Number(n.toFixed(2));
const mix=pro+elite?pro/(pro+elite):0.8;
const products={
  pro:{buyers:pro,trial:trialPro,month:14,year:126},
  elite:{buyers:elite,trial:trialElite,month:21,year:189}
};
let gross=0;
const weights=plans.map(plan=>{
  const yearly=plan.term==='year';
  const share=yearly?annual/100:1-annual/100;
  const months=yearly?12:1;
  const price=plan.usd/months;
  gross+=price*share*products[plan.tier].buyers;
  return {plan,price,share,months};
});
const estimates=Object.entries(scenarios).map(([name,cost])=>{
  const per={pro:0,elite:0};
  let totalCost=0,newTrialCost=0;
  for(const {plan,price,share,months} of weights){
    const product=products[plan.tier];
    const maxPeriods=plan.term==='year'?Math.ceil(366/7):Math.ceil(31/7);
    const perUserAI=plan.weekly*maxPeriods/months*percent/100*cost;
    const contribution=product[plan.term]/months-0.01*price-perUserAI;
    per[plan.tier]+=contribution*share;
    totalCost+=perUserAI*product.buyers*share;
    newTrialCost+=plan.weekly*product.trial*share*percent/100*cost;
  }
  const balance=pro*per.pro+elite*per.elite-other-newTrialCost;
  const weighted=per.pro*mix+per.elite*(1-mix);
  return {name,perPro:usd(per.pro),perElite:usd(per.elite),paidAI:usd(totalCost),trialAI:usd(newTrialCost),balance:usd(balance),
    approximateBreakEven:weighted>0?Math.ceil((other+newTrialCost)/weighted):'unreachable'};
});
console.log({pro,elite,other,percent,annual,trialPro,trialElite,firstYearUS:true,monthlyEquivalentGross:usd(gross)});
console.table(estimates);
if (estimates.some(e=>e.perPro<=0 || e.perElite<=0)) process.exitCode=1;
