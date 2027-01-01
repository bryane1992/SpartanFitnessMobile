// Run with node scripts/eval-strength-loads.cjs. Uses the local seed and no accounts.
const assert = require('node:assert/strict');
const {load, sql} = require('./offline-runtime.cjs')();
const {calculateWeight,calculateSetsReps} = load('../src/core/progressionRules');
const {trainingCatalog} = load('../src/core/trainingCatalog');

const working = {bench:'180', overhead_press:'95', deadlift:'285', squat:'240', row:'135'};
function target(id, {weights=working, gear={}, week=1, phase='foundation', level='elite', weeks=12}={}) {
  return calculateWeight(trainingCatalog[id], week, phase, 'maintain', level, gear, weights, 'male', weeks);
}

try {
  const expected = {
    bench_press:185, overhead_press:95, deadlift:290, back_squat:245, barbell_row:135,
    // Round down when the next increment would cross the foundation ceiling.
    incline_bench:145, db_incline_press:70, db_bench_press:90,
    floor_press:155, db_floor_press:75, db_push_press:55, db_shoulder_press:45,
    romanian_deadlift:190, db_romanian_deadlift:95, db_lunges:45, split_squat:45,
    chest_supported_row:55, db_seal_row:55,
  };
  for (const [id, pounds] of Object.entries(expected)) assert.equal(target(id), pounds+' lb', id);
  for (const id of ['db_push_press','db_shoulder_press','db_arnold_press','db_clean_press','leg_curl']) {
    assert.equal(target(id,{weights:{...working,bench:'320'}}), target(id), id+' should not use bench');
  }
  for (const id of ['db_hip_thrust','db_good_morning','db_snatches','kb_snatch']) {
    assert.equal(target(id,{weights:{...working,deadlift:'450'}}), target(id), id+' should not use barbell load');
  }
  assert.equal(target('db_shoulder_press',{weights:{bench:'320'}}),target('db_shoulder_press',{weights:{}}));
  assert.equal(target('barbell_row',{weights:{bench:'180'}}),'155 lb');
  console.log('PASS direct lifts, per-hand variants and unrelated working weights');

  const anchors = {bench_press:'bench', overhead_press:'overhead_press', barbell_row:'row', deadlift:'deadlift', back_squat:'squat'};
  const weights = {bench:'155',squat:'215',deadlift:'265',overhead_press:'85',row:'125'};
  for (const level of ['beginner','intermediate','advanced','elite']) {
    for (const [id, key] of Object.entries(anchors)) {
      for (const [phase, limit] of Object.entries({foundation:0.80,build:0.85,peak:0.90,race_prep:0.90})) {
        for (const week of [1,3,4,11,14,15,16,27,51,52]) {
          const amount = parseFloat(target(id,{weights,week,phase,level,weeks:52}));
          assert(amount>0 && amount<=Number(weights[key])*1.3*limit, [level,id,week,phase,amount].join(' '));
        }
      }
    }
  }
  const weekLoad = week => parseFloat(target('bench_press',{weights,week,phase:'peak',level:'intermediate',weeks:16}));
  assert(weekLoad(12)<weekLoad(11) && weekLoad(13)>weekLoad(12));
  assert(weekLoad(15)<=180);
  assert(parseFloat(target('bench_press',{week:4,weeks:4}))>=parseFloat(target('bench_press',{week:3,weeks:4})));
  console.log('PASS phase ceilings across four levels, short plans and deload recovery');

  for (const max of [3,7,14,29,47]) {
    const gear = {dumbbells:{maxWeight:String(max)}};
    assert(parseFloat(target('db_romanian_deadlift',{gear}))<=max);
  }
  assert.equal(target('bench_press',{gear:{barbell:{maxWeight:'143'}}}),'143 lb');
  assert.equal(target('kb_swings',{gear:{kettlebell:{weights:'10,20,35'}}}),'35 lb');
  assert.equal(target('kb_swings',{gear:{kettlebell:{weights:'10'}}}),'10 lb');
  assert.equal(target('kb_swings',{gear:{kettlebell:{weights:'150'}}}),'Choose lighter load');
  assert.equal(target('push_ups'),'BW');
  console.log('PASS nonstandard equipment ceilings and bodyweight');

  const dose=(id,phase,week=7)=>calculateSetsReps(trainingCatalog[id],week,phase,'maintain',60,3,8);
  for (const phase of ['foundation','build','peak','race_prep']) {
    for (const [id,reps] of Object.entries({
      plate_pinch:'15s', dead_hang:'30s', kb_carry:'50 yd each', overhead_carry:'50 yd each',
      plate_carry:'50 yd', db_farmer_walk:'40 yd', monkey_bars:'1 crossing'
    })) {
      assert.equal(dose(id,phase).reps,reps,id+' '+phase);
      assert.deepEqual(dose(id,phase,8),{sets:'2',reps},id+' '+phase+' deload');
    }
  }
  assert.equal(dose('db_lunges','race_prep').reps,'5 ea');
  assert.equal(dose('db_lunges','build').reps,'10 ea');
  assert.equal(dose('bench_press','race_prep').reps,'5');
  console.log('PASS timed holds, carry distances and per-side taper instructions');
} finally {
  sql.close();
}
