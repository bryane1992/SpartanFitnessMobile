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
      ${readFileSync('supabase/migrations/20261216_release_access.sql','utf8')}
    `);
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
    assert.equal(await value('select public.delete_gritos_account($1) as v',[b]),true);
    await db.exec('reset role');
    for (const t of [...tables,'ai_usage']) {
      assert.equal(await value('select count(*)::int as v from '+t+' where user_id=$1',[b]),0);
      assert.ok(await value('select count(*)::int as v from '+t+' where user_id=$1',[a]));
    }
    assert.deepEqual((await db.query('select id from auth.users')).rows,[{id:a}]);
    console.log('PASS isolated PostgreSQL migrations, owner access, grants, 20/80 rolling quotas, upgrade and deletion cascades');
  } finally {await db.close();}
}
run().catch(e=>{console.error(e.message,e.code,e.stack?.split('\n').slice(1,4));process.exitCode=1;});
