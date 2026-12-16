import {plans} from '../../supabase/functions/_shared/aiPolicy';

export function planFor(pkg) {
  return plans.find(p=>p.product===pkg?.product?.identifier);
}

export function offeredPlans(packages,storefront='USA') {
  return plans.map(plan=>packages.find(pkg=>{
    if (planFor(pkg)!==plan) return false;
    const p=pkg.product;
    // Never market an old USD offering, wrong duration or zero-price SKU.
    if (!p.priceString?.trim() || !Number.isFinite(p.price) || p.price<=0) return false;
    if (['US','USA'].includes(storefront) && p.currencyCode==='USD' && Math.round(p.price*100)!==Math.round(plan.usd*100)) return false;
    if (p.subscriptionPeriod && p.subscriptionPeriod!==(plan.term==='year'?'P1Y':'P1M')) return false;
    return true;
  })).filter(Boolean);
}

export function trialAvailable(pkg,eligibility,eligibleStatus) {
  const intro=pkg?.product?.introPrice;
  if (!planFor(pkg) || !intro || intro.price!==0 || intro.cycles!==1 || eligibleStatus==null) return false;
  const oneWeek=intro.period==='P1W'||intro.period==='P7D'||
    (!intro.period && ((intro.periodUnit==='WEEK' && intro.periodNumberOfUnits===1) ||
                       (intro.periodUnit==='DAY' && intro.periodNumberOfUnits===7)));
  return oneWeek && eligibility?.[pkg.product.identifier]?.status===eligibleStatus;
}

export function yearlySavings(pkg,packages) {
  const plan=planFor(pkg);
  if (plan?.term!=='year') return 0;
  const monthly=packages.find(p=>planFor(p)?.tier===plan.tier && planFor(p).term==='month')?.product;
  if (!(monthly?.price>0) || !monthly.currencyCode || monthly.currencyCode!==pkg.product.currencyCode) return 0;
  return Math.max(0,Math.round(100*(1-pkg.product.price/(12*monthly.price))));
}

export function customerPlan(info,store='APP_STORE') {
  const active=info?.entitlements?.active;
  return plans.filter(p=>{
    const entry=active?.[p.tier];
    return entry?.isActive && entry.store===store && entry.productIdentifier===p.product && Date.parse(entry.expirationDate)>Date.now();
  }).sort((a,b)=>b.weekly-a.weekly)[0];
}

export function customerTier(info,store) {
  return customerPlan(info,store)?.tier || 'free';
}
