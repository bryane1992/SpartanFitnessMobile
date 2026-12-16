begin;

revoke truncate, references, trigger on public.user_profiles, public.user_equipment,
  public.user_working_weights, public.coach_messages, public.injuries from public,anon,authenticated;

-- Old profile tier is retained for compatibility, never read for authorization.
revoke insert, update on public.user_profiles from public, anon, authenticated;
grant insert (user_id,display_name,sex,height,weight_lbs,bmi,experience,body_comp_goals,
  fitness_goals,training_days_per_week,training_days,session_duration_minutes,workout_styles,additional_notes),
  update (display_name,sex,height,weight_lbs,bmi,experience,body_comp_goals,fitness_goals,
  training_days_per_week,training_days,session_duration_minutes,workout_styles,additional_notes,updated_at)
  on public.user_profiles to authenticated;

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

-- Atomic reservation BEFORE sending to Claude. Failed provider calls consume
-- a slot too. Counting both tiers prevents a fresh budget on each upgrade.
create function public.reserve_ai_request(p_user uuid,p_tier text,p_task text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  n integer;
  ticket uuid;
  allowance integer := case p_tier when 'pro' then 20 when 'elite' then 80 else 0 end;
begin
  if allowance=0 or p_user is null then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 41));
  select count(*) into n from public.ai_usage
    where user_id=p_user and created_at>now()-interval '7 days';
  if n>=allowance then return null; end if;
  insert into public.ai_usage(user_id,tier,task) values(p_user,p_tier,p_task)
    returning id into ticket;
  delete from public.ai_usage where created_at < now()-interval '31 days';
  return ticket;
end $$;
revoke all on function public.reserve_ai_request(uuid,text,text) from public,anon,authenticated;
grant execute on function public.reserve_ai_request(uuid,text,text) to service_role;

-- auth.users cascades to profile, equipment, weights, injuries, issue reports
-- and request accounting. An old or switched session cannot choose another ID.
create function public.delete_gritos_account(expected_user uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid();
begin
  if actor is null or actor is distinct from expected_user then
    raise exception 'Account mismatch' using errcode='42501';
  end if;
  delete from auth.users where id=actor;
  return found;
end $$;
revoke all on function public.delete_gritos_account(uuid) from public,anon,authenticated;
grant execute on function public.delete_gritos_account(uuid) to authenticated;
commit;
