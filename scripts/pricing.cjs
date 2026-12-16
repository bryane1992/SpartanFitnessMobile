// US monthly subscriptions. All amounts are USD. No network or customer data.
// npm run pricing -- [pro_count] [elite_count] [other_monthly_cost] [usage_percent]
const {plans,MAX_BYTES}=require('../supabase/functions/_shared/aiPolicy.js');
const [pro=16,elite=4,other=100,percent=100]=process.argv.slice(2).map(Number);
if (![pro,elite].every(n=>Number.isSafeInteger(n)&&n>=0) || !Number.isFinite(other) || other<0 ||
    !Number.isFinite(percent) || percent<0 || percent>100) throw Error('Use nonnegative counts and costs with 0–100% usage.');

const scenarios={
  observedMean:(4970.297+5*275.667)/1e6,
  observedP95:0.013945,
  stress:(MAX_BYTES+1000+5*500)/1e6
};
const usd=n=>Number(n.toFixed(2));
const mix=pro+elite?pro/(pro+elite):0.8;
const products={
  pro:{buyers:pro,price:9.99,net:7},
  elite:{buyers:elite,price:19.99,net:14}
};
const estimates=Object.entries(scenarios).map(([name,cost])=>{
  const per={};
  let balance=-other,totalCost=0;
  for(const plan of plans){
    const product=products[plan.tier];
    const monthlyRequests=plan.weekly*Math.ceil(31/7)*percent/100;
    const contribution=product.net-0.01*product.price-monthlyRequests*cost;
    per[plan.tier]=contribution;
    totalCost+=monthlyRequests*product.buyers*cost;
    balance+=contribution*product.buyers;
  }
  const weighted=per.pro*mix+per.elite*(1-mix);
  return {name,perPro:usd(per.pro),perElite:usd(per.elite),totalAI:usd(totalCost),balance:usd(balance),
    approximateBreakEven:weighted>0?Math.ceil(other/weighted):'unreachable'};
});
console.log({pro,elite,other,percent,firstYearUS:true,monthlyGross:usd(pro*9.99+elite*19.99)});
console.table(estimates);
if (estimates.some(e=>e.perPro<=0 || e.perElite<=0)) process.exitCode=1;
