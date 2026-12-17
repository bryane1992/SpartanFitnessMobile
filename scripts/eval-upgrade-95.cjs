// Optional release test. Requires the build 95 commit locally, Git and tar.
// Keep the old source in Expo's ignored cache and all athlete data in memory.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {mkdirSync} = require('node:fs');
const path = require('node:path');
const runtime = require('./offline-runtime.cjs');
const {profile, choices, log, network} = require('./eval-plan-preferences.cjs');

const revision = '72fb6f0efd954f76faf2dda3c8b602da365475bc';
const root = path.resolve(__dirname, '..');
const cache = path.join(root, '.expo', 'upgrade-from-95');
function extractBaseline() {
  mkdirSync(cache, {recursive:true});
  const input = execFileSync('git', ['archive', '--format=tar', revision, '--',
    'src', 'supabase/functions/_shared', 'assets/demos', 'assets/positions'],
    {cwd:root, maxBuffer:128*1024*1024});
  execFileSync('tar', ['-xf', '-', '-C', cache], {input});
}

function snapshot(sql, columns) {
  const tables = ['plan_days','plan_blocks','plan_exercises','wod_history',
    'coach_messages','plan_activation','session_rpe'];
  return Object.fromEntries(tables.map(name => {
    const fields = name==='plan_exercises' ? columns.join(',') : '*';
    return [name,sql.prepare('SELECT '+fields+' FROM '+name+' ORDER BY id').all()];
  }));
}

async function check(weeks) {
  const {sql,load} = runtime();
  const RealDate = Date;
  const random = Math.random;
  let seed = 361;
  let now = new RealDate('2026-11-30T10:00:00').getTime();
  try {
    Math.random = () => (seed=seed*16807%2147483647)/2147483647;
    global.Date = class extends RealDate {
      constructor(...args) { super(...(args.length ? args : [now])); }
      static now() { return now; }
    };
    const old = load(path.join(cache,'src/data/database'));
    await old.initDatabase();
    const previous = load(path.join(cache,'src/store/useWorkoutStore')).default.getState;
    const p = profile('intermediate',weeks,choices[1],{planStartDate:'2026-11-30'});
    const plan = await previous().generateNewPlan(p);
    const days = await old.getPlanOverview(plan.planId);
    assert.equal(days.length,7*plan.totalWeeks);
    const fields = () => sql.prepare('PRAGMA table_info(plan_exercises)').all().map(c=>c.name);
    const columns = fields();
    assert(!columns.includes('logged_sets'));

    // Eight complete days, a checked movement on an unfinished day and a draft set.
    const entered = [];
    for (const day of days.filter(d=>!d.is_rest_day)) {
      now = new RealDate(day.date+'T10:00:00').getTime();
      await previous().loadWorkoutForDate(day.date);
      const ex = previous().todayWorkout.blocks.flatMap(b=>b.exercises||[]).find(x=>parseFloat(x.weight)>0);
      if (!ex) continue;
      const i = entered.length;
      entered.push(day);
      const [reps,weight] = i===9 ? ['2','150'] : ['8,7,6','125'];
      await old.updateExerciseLog(ex.id,reps,weight,'sample '+i);
      if (i<9) await old.completeExercise(ex.id,weight,reps);
      if (i===0) await old.saveRpe(ex.id,1,8,'test');
      if (i<8) await old.completeDay(day.id);
      if (i===9) break;
    }
    assert.equal(entered.length,10);
    const wod = sql.prepare('SELECT id FROM wods ORDER BY id LIMIT 1').get();
    await old.saveWodResult(wod.id,'7','rounds',false,'sample');
    await old.saveCoachMessage('upgrade','user','sample question');
    const original = snapshot(sql,columns);

    // Use the same SQLite handle and account storage with a fresh set of app modules.
    const data = load('../src/data/database');
    await data.initDatabase();
    const next = load('../src/store/useWorkoutStore').default.getState;
    assert(await next().loadPlanMeta());
    await next().loadPlanOverview();
    assert.equal(next().currentPlanId,plan.planId);
    assert.equal(next().planDays.length,days.length);
    for (const name of ['logged_sets','has_user_note','planned_weight','planned_reps','adaptive_weight','adaptive_reps'])
      assert(fields().includes(name),name);
    const migrated = snapshot(sql,columns);
    for (const key of Object.keys(original)) assert.deepEqual(migrated[key],original[key],key);
    const history = await data.getWorkoutLog();
    assert.equal(history.filter(d=>!d.partial).length,8);
    assert.equal(history.filter(d=>d.partial).length,2);

    const draft = entered.at(-1);
    const exercises = () => next().todayWorkout.blocks.flatMap(b=>b.exercises||[]);
    await next().loadWorkoutForDate(draft.date);
    const ex = exercises().find(e=>e.notes==='sample 9');
    assert(ex && ex.actual_reps==='2' && parseFloat(ex.actual_weight)===150 && !ex.is_completed);
    const sets = [{reps:'2',weight:'150'},{reps:'7',weight:'120'}];
    assert(await next().saveSets(ex.id,sets));
    await data.initDatabase();
    assert(await next().loadPlanMeta());
    await next().loadWorkoutForDate(draft.date);
    const saved = exercises().find(e=>e.id===ex.id);
    assert.equal(saved.notes,ex.notes);
    assert.deepEqual(JSON.parse(saved.logged_sets),sets);
    assert.equal(network(),0);
    log('PASS upgrade from 95',weeks ? weeks+' weeks' : 'ongoing',days.length,'days,',
      original.plan_exercises.length,'moves, history, scores, effort, chat and draft edits');
  } finally {
    global.Date = RealDate;
    Math.random = random;
    sql.close();
  }
}
async function main() {
  extractBaseline();
  for (const weeks of [4,12,0]) await check(weeks);
}
main().catch(error=>{console.error(error); process.exitCode=1;});
