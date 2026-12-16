begin;

-- Reporting can ship before the V2 coach. The coach reservation RPC is separate.
create table public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  tier text not null check (tier in ('pro','elite')),
  task text not null check (task in ('coach','activity')),
  tokens_in integer check (tokens_in >= 0),
  tokens_out integer check (tokens_out >= 0)
);
create index ai_usage_recent on public.ai_usage(user_id,created_at desc);
create index ai_usage_age on public.ai_usage(created_at);
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from public,anon,authenticated;
grant select,update on public.ai_usage to service_role;

-- Only allow coarse, deduplicated UI signals. They cannot affect balances,
-- paid access, plan history or the weekly AI allowance.
create table public.membership_funnel (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null default (now() at time zone 'utc')::date,
  kind text not null check (kind in ('preview','paywall','checkout','cancelled','failed','restored')),
  sku text not null default '' check (sku in ('','gritos_pro_monthly','gritos_elite_monthly','gritos_pro_annual','gritos_elite_annual')),
  primary key (user_id,day,kind,sku)
);
create index membership_funnel_day on public.membership_funnel(day);
alter table public.membership_funnel enable row level security;
revoke all on public.membership_funnel from public,anon,authenticated;

create function public.record_membership_event(expected_user uuid,kind text,sku text default null)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or auth.uid() is distinct from expected_user then
    raise exception 'Account mismatch' using errcode='42501';
  end if;
  insert into public.membership_funnel(user_id,kind,sku) values(expected_user,kind,coalesce(sku,''))
    on conflict do nothing;
  delete from public.membership_funnel where day < (now() at time zone 'utc')::date-90;
end $$;
revoke all on function public.record_membership_event(uuid,text,text) from public,anon,authenticated;
grant execute on function public.record_membership_event(uuid,text,text) to authenticated;

create table public.membership_billing (
  event_id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  sku text not null check (sku in ('gritos_pro_monthly','gritos_elite_monthly','gritos_pro_annual','gritos_elite_annual')),
  kind text not null,
  event_at timestamptz not null,
  expires_at timestamptz,
  trial boolean not null,
  converted boolean not null,
  gross_usd numeric,
  commission numeric check (commission between 0 and 1),
  tax numeric check (tax between 0 and 1)
);
create index membership_billing_time on public.membership_billing(event_at);
create index membership_billing_user on public.membership_billing(user_id,event_at desc);
alter table public.membership_billing enable row level security;
revoke all on public.membership_billing from public,anon,authenticated;
grant insert,select on public.membership_billing to service_role;

-- Current UTC day and preceding 29 UTC days. A cash estimate, not accrual
-- profit. Count receipts once, independently from client-side impressions.
create function public.membership_report(other_costs_usd numeric default 0,rc_reserve numeric default 0.01)
returns jsonb language sql stable security definer set search_path='' as $$
with bounds as (
  select (now() at time zone 'utc')::date-29 as first_day,
    (((now() at time zone 'utc')::date-29)::timestamp at time zone 'utc') as since
), funnel as (
  select count(distinct user_id) filter(where kind='preview') previews,
    count(distinct user_id) filter(where kind='paywall') viewers,
    count(distinct user_id) filter(where kind='checkout') checkouts,
    count(distinct user_id) filter(where kind='failed') failed_checkouts,
    count(distinct user_id) filter(where kind='cancelled') abandoned,
    count(distinct user_id) filter(where kind='restored') restores
  from public.membership_funnel,bounds where day>=first_day
), recent as (
  select b.* from public.membership_billing b,bounds where event_at>=since and event_at<=now()
), money as (
  select coalesce(sum(gross_usd) filter(where gross_usd>0),0) sales,
    coalesce(sum(-gross_usd) filter(where gross_usd<0),0) refunds,
    -- RevenueCat expresses both deductions as fractions of the gross price.
    coalesce(sum(gross_usd*(1-coalesce(tax,0)-coalesce(commission,0.30))),0) proceeds,
    count(*) filter(where gross_usd is null) missing_price,
    count(*) filter(where gross_usd<>0 and (commission is null or tax is null)) estimated_fees,
    count(distinct user_id) filter(where trial and kind='INITIAL_PURCHASE') trials,
    count(distinct user_id) filter(where converted and gross_usd>0) conversions,
    count(*) filter(where kind='RENEWAL' and not converted and gross_usd>0) renewals,
    count(*) filter(where kind='CANCELLATION') cancellations,
    count(*) filter(where kind='EXPIRATION') expirations,
    count(*) filter(where kind='BILLING_ISSUE') billing_issues
  from recent
), cutoffs as (
  select now() as t,true as current_period union all select since,false from bounds
), last_state as (
  select distinct on (b.user_id,c.current_period) b.*,c.*
  from public.membership_billing b join cutoffs c on b.event_at<=c.t
  where b.kind not in ('BILLING_ISSUE')
  order by b.user_id,c.current_period,b.event_at desc,b.event_id desc
), paid as (
  select * from last_state where not trial and expires_at>t and kind<>'EXPIRATION' and coalesce(gross_usd,0)>=0
), retention as (
  select count(*) filter(where current_period) active_paid,
    count(*) filter(where not current_period) opening_paid,
    count(*) filter(where not current_period and exists(select 1 from paid n where n.current_period and n.user_id=p.user_id)) retained
  from paid p
), ai as (
  select count(*) requests,count(*) filter(where tokens_in is null or tokens_out is null) unmetered,
    coalesce(sum(tokens_in::numeric+5*tokens_out::numeric)/1000000,0) spend
  from public.ai_usage,bounds where created_at>=since
)
select jsonb_build_object(
  'first_utc_day',first_day,'funnel',to_jsonb(funnel),
  'trial_starts',trials,'paid_trial_conversions',conversions,'paid_renewals',renewals,
  'cancellations',cancellations,'expirations',expirations,'billing_issues',billing_issues,
  'active_paid',active_paid,'opening_paid',opening_paid,'retained',retained,
  'retention_pct',round(100.0*retained/nullif(opening_paid,0),1),
  'gross_sales_usd',sales,'refunds_usd',refunds,'estimated_store_proceeds_usd',round(proceeds,2),
  'missing_prices',missing_price,'estimated_fee_events',estimated_fees,
  'rc_reserve_usd',round(sales*rc_reserve,2),'requests',requests,'unmetered_requests',unmetered,
  'estimated_ai_usd',round(spend,4),'other_costs_usd',other_costs_usd,
  'estimated_cash_balance_usd',round(proceeds-sales*rc_reserve-spend-other_costs_usd,2)
) from bounds,funnel,money,retention,ai
$$;
revoke all on function public.membership_report(numeric,numeric) from public,anon,authenticated;
grant execute on function public.membership_report(numeric,numeric) to service_role;
commit;
