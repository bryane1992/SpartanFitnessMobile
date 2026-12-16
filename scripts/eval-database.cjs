const {PGlite}=require('../.expo/release-tools/node_modules/@electric-sql/pglite');
const {readFileSync}=require('node:fs');
const assert=require('node:assert/strict');

async function run() {
  const db=new PGlite();
  const a='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const b='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const value=async (sql,args=[])=>(await db.query(sql,args)).rows[0].v;
  const denied=async sql=>assert.rejects(db.exec(sql),e=>e.code==='42501');
  try {
    await db.exec(`
      create role authenticated;
      create role anon;
      create role service_role bypassrls;
      create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
        $$select current_setting('test.uid',true)::uuid$$;
      grant usage on schema auth to authenticated,anon,service_role;
      insert into auth.users values ('${a}'),('${b}');
      alter default privileges in schema public grant all on tables to authenticated,anon;
      ${readFileSync('supabase/migrations/20260413_initial_schema.sql','utf8')}
      ${readFileSync('supabase/migrations/20261216000100_membership_analytics.sql','utf8')}
    `);
    // Verify the reporting-only deployment before applying the separate release gates.
    assert.equal(await value("select to_regprocedure('public.delete_gritos_account(uuid)') is null as v"),true);
    assert.equal(await value("select to_regprocedure('public.reserve_ai_request(uuid,text,text)') is null as v"),true);
    await db.exec('set role anon');
    await denied('select public.membership_report()');
    await denied("select public.record_membership_event('"+a+"','preview',null)");
    await denied('select * from public.membership_billing');
    await db.exec('set role service_role');
    const baseline=await value('select public.membership_report() as v');
    assert.equal(baseline.estimated_cash_balance_usd,0);
    assert.equal(baseline.requests,0);
    await db.exec('reset role');
    console.log('PASS isolated reporting migration without account or coaching changes');
    await db.exec(readFileSync('supabase/migrations/20261216000200_release_access.sql','utf8'));
    const tables=['user_profiles','coach_messages','injuries','user_equipment','user_working_weights'];
    for (const id of [a,b]) {
      await db.exec(`set role authenticated;
        set test.uid='${id}';
        insert into user_profiles(user_id) values('${id}');
        insert into coach_messages(user_id,role,content) values('${id}','assistant','report');
        insert into injuries(user_id,body_part) values('${id}','fixture');
        insert into user_equipment(user_id,equipment_type) values('${id}','fixture');
        insert into user_working_weights(user_id,exercise_pattern) values('${id}','fixture');`);
      for (const t of tables) assert.equal(await value('select count(*)::int as v from '+t),1);
    }
    await denied(`select public.delete_gritos_account('${a}')`);
    await denied("update user_profiles set subscription_tier='elite'");
    await denied('truncate coach_messages');
    await denied('select * from public.ai_usage');
    await denied(`select reserve_ai_request('${b}','elite','coach')`);
    await denied(`insert into injuries(user_id,body_part) values('${a}','fixture')`);
    await db.exec('set role anon');
    await denied(`select public.delete_gritos_account('${b}')`);
    await db.exec('set role service_role');
    const reserve=(id,tier,task='coach')=>value('select reserve_ai_request($1,$2,$3) as v',[id,tier,task]);
    assert.equal(await reserve(a,'free'),null);
    for (let i=0;i<20;i++) assert.ok(await reserve(a,'pro',i%2?'activity':'coach'));
    assert.equal(await reserve(a,'pro'),null);
    assert.ok(await reserve(b,'pro'));
    await db.exec(`reset role;
      update ai_usage set created_at=now()-interval '8 days' where id=(select id from ai_usage where user_id='${a}' limit 1);
      set role service_role;`);
    assert.ok(await reserve(a,'pro'));
    assert.equal(await reserve(a,'pro'),null);
    for (let i=0;i<60;i++) assert.ok(await reserve(a,'elite'));
    assert.equal(await reserve(a,'elite'),null);
    await db.exec('set role authenticated');
    await denied('select public.membership_report()');
    await denied('select * from public.membership_billing');
    await denied('select * from public.membership_funnel');
    await denied("select public.record_membership_event('"+a+"','preview',null)");
    for(const id of [a,b]) {
      await db.exec("set test.uid='"+id+"'");
      for(let i=0;i<2;i++) await db.query("select public.record_membership_event($1,'paywall',null)",[id]);
    }
    await db.exec('set role service_role');
    const write="insert into public.membership_billing(event_id,user_id,sku,kind,event_at,expires_at,trial,converted,gross_usd,commission,tax) values($1,$2,'gritos_pro_monthly',$3,now()-$4::int*interval '1 day',now()+interval '10 days',$5,$6,$7,0.3,0) on conflict do nothing";
    for(const row of [['old',a,'INITIAL_PURCHASE',40,false,false,19.99],['renew',a,'RENEWAL',10,false,false,19.99],
      ['trial',b,'INITIAL_PURCHASE',10,true,false,0],['paid',b,'RENEWAL',3,false,true,19.99],
      ['paid',b,'RENEWAL',3,false,true,19.99],['refund',b,'CANCELLATION',1,false,false,-19.99]]) await db.query(write,row);
    await db.exec("update ai_usage set tokens_in=1000,tokens_out=200");
    const report=await value('select public.membership_report(5) as v');
    assert.equal(report.funnel.viewers,2);
    assert.equal(report.trial_starts,1);
    assert.equal(report.paid_trial_conversions,1);
    assert.equal(report.paid_renewals,1);
    assert.equal(report.gross_sales_usd,39.98);
    assert.equal(report.refunds_usd,19.99);
    assert.equal(report.retention_pct,100);
    assert.equal(report.active_paid,1);
    assert.equal(report.estimated_ai_usd,0.164);
    assert.equal(report.estimated_cash_balance_usd,8.43);
    await db.exec("reset role; update public.membership_billing set tax=0.10 where event_id='renew'; set role service_role");
    const taxed=await value('select public.membership_report(5) as v');
    assert.equal(taxed.estimated_store_proceeds_usd,11.99);
    assert.equal(taxed.estimated_cash_balance_usd,6.43);
    console.log('PASS restricted analytics, idempotent receipts, trial conversions, retention, refunds and AI cost');
    await db.exec('set role authenticated');
    assert.equal(await value('select public.delete_gritos_account($1) as v',[b]),true);
    await db.exec('reset role');
    for (const t of [...tables,'ai_usage','membership_funnel','membership_billing']) {
      assert.equal(await value('select count(*)::int as v from '+t+' where user_id=$1',[b]),0);
      assert.ok(await value('select count(*)::int as v from '+t+' where user_id=$1',[a]));
    }
    assert.deepEqual((await db.query('select id from auth.users')).rows,[{id:a}]);
    console.log('PASS isolated PostgreSQL migrations, owner access, grants, 20/80 rolling quotas, upgrade and deletion cascades');
  } finally {await db.close();}
}
run().catch(e=>{console.error(e.message,e.code,e.stack?.split('\n').slice(1,4));process.exitCode=1;});
