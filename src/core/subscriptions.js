import {plans} from '../../supabase/functions/_shared/aiPolicy';

export function planFor(pkg) {
  return plans.find(p=>p.product===pkg?.product?.identifier);
}

export function offeredPlans(packages) {
  return plans.map(plan=>packages.find(pkg=>planFor(pkg)===plan &&
    pkg.product.priceString?.trim() && pkg.product.price>0)).filter(Boolean);
}

export function customerTier(info) {
  const active=info?.entitlements?.active;
  for (const p of [...plans].reverse()) {
    const entry=active?.[p.tier];
    if (entry?.isActive && entry.productIdentifier===p.product &&
        (Date.parse(entry.expirationDate)>Date.now()))
      return p.tier;
  }
  return 'free';
}
