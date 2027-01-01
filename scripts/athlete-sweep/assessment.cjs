const assert=require('node:assert/strict');

module.exports=async function assessmentChecks({load,sql,storage}) {
  const {assessmentQuestions,startingDose,capacity}=load('../src/core/fitnessAssessment');
  const {buildExerciseMenu}=load('../src/core/menuBuilder');
  const {replacementPool,replacements,scaledDose}=load('../src/core/exerciseOptions');
  const db=load('../src/data/database');
  const {movementPractice,isPracticeDrill,practiceName}=load('../src/core/movementPractice');
  const menuIds=['calf_raise_bodyweight','standing_march'];
  const sparse={ability:{restricted:true},menu:menuIds.map(id=>({id})),
    allowed:new Set([...menuIds,'tibialis_raise']),session:0,week:1,minutes:8};
  assert.deepEqual(movementPractice(sparse).moves.map(x=>x.id),['tibialis_raise']);
  assert.equal(movementPractice({...sparse,allowed:new Set(menuIds)}),null);
  assert.equal(movementPractice({...sparse,menu:[...sparse.menu,{id:'wall_push_ups'}]}),null);
  assert(!isPracticeDrill({name:practiceName,type:'PRACTICE'},'pigeon_pose'));
  assert(!isPracticeDrill({name:'MAIN LIFTS',type:'COMPOUND'},'band_pull_apart'));
  const active={push:'many',squat:'free',floor:'ok',walk:'long',recent:'active'};
  const profile={experience:'advanced',equipment:['barbell','bench','squat_rack','kettlebell','outdoor'],
    workoutStyle:'bodyweight',workoutStyles:['bodyweight'],assessment:active};
  const menu=(assessment,experience='advanced',exclusions=[])=>new Set(buildExerciseMenu({
    ...profile,assessment,experience,exclusions,workoutStyle:'hybrid',workoutStyles:['hybrid']
  },{},true).map(e=>e.id));
  for (const id of ['incline_bench','close_grip_bench','clean_and_jerk','turkish_getup','bench_press']) {
    assert(menu(active,'elite').has(id),id+' missing in control');
    assert(!menu({...active,push:'none'},'elite').has(id),id+' violates no pressing');
  }
  for (const id of ['turkish_getup','seated_calf_stretch','push_ups','glute_bridge']) {
    assert(menu(active).has(id),id+' missing in control');
    assert(!menu({...active,floor:'avoid'}).has(id),id+' violates no floor');
  }
  const ready={...active,handstandPushUps:'yes',pistolSquats:'yes'};
  const {bodyweightSplit,bodyweightDose,strengthMinutes}=load('../src/core/bodyweightStrength');
  const split=(p,weekdays,avoid=-1,exclusions=[])=>bodyweightSplit(p,capacity(p),
    [...menu(p.assessment,p.experience,exclusions)].map(id=>({id})),weekdays.map(()=>({})),weekdays,avoid);
  const weekend=[0,5,6];
  assert.deepEqual(split({...profile,weight:145},weekend),split({...profile,weight:310},weekend));
  assert.deepEqual(split(profile,weekend).map(d=>d.bodyweightFocus),['lower','lower','upper']);
  assert.deepEqual(split(profile,weekend,0).map(d=>d.bodyweightFocus),['upper','upper','lower']);
  assert(!split(profile,weekend,-1,['overhead']).some(d=>d.primary_patterns.includes('vertical_push')));
  for (const assessment of [ready,{...active,push:'some'},{...active,recent:'break'},{...active,floor:'avoid'}])
    assert.equal(split({...profile,assessment},weekend),null);
  assert.equal(split({...profile,experience:'beginner'},weekend),null);
  assert.equal(split({...profile,workoutStyles:['bodyweight','hybrid']},weekend),null);
  assert.equal(strengthMinutes([{sets:2,reps:'8',rest:'45-60s'}],25),3);
  assert.deepEqual(bodyweightDose('push_ups',false,60),{sets:3,reps:8});
  assert.deepEqual(bodyweightDose('push_ups',true,60),{sets:2,reps:6});
  // Check all weekly calendars with at least one day off. Pin each possible
  // no-legs date in turn, including streaks that cross a week boundary.
  const options=[...menu(active)].map(id=>({id}));
  for (let mask=1;mask<127;mask++) {
    const weekdays=[0,1,2,3,4,5,6].filter(i=>mask & (1<<i));
    for (const avoid of [-1,...weekdays]) {
      const days=bodyweightSplit(profile,capacity(profile),options,weekdays.map(()=>({})),weekdays,avoid);
      for (const [i,day] of weekdays.entries()) {
        if (day===avoid) assert.equal(days[i].bodyweightFocus,'upper');
        const next=days[weekdays.indexOf((day+1)%7)];
        if (next) assert(!next.primary_patterns.some(p=>days[i].primary_patterns.includes(p)));
        else if (day!==avoid && !weekdays.includes((day+6)%7)) assert.equal(days[i].bodyweightFocus,'full');
      }
    }
  }
  const skills=[
    ['handstandPushUps','handstand_push_ups',{push:'few'},'pike_push_ups','10','2'],
    ['pistolSquats','pistol_squats',{squat:'support'},'air_squats','5 ea','2 ea'],
  ];
  for (const [key,id,conflict,alternative,reps,target] of skills) {
    for (const experience of ['beginner','intermediate','advanced','elite']) {
      const advanced=['advanced','elite'].includes(experience);
      const visible=a=>assessmentQuestions(a,experience).some(([k])=>k===key);
      assert.equal(visible(active),advanced);
      assert(!visible({...active,...conflict}));
      assert.equal(menu(ready,experience).has(id),advanced);
      for (const a of [active,{...ready,[key]:'no'},{...ready,...conflict},{...ready,recent:'break'}])
        assert(!menu(a,experience).has(id),id+' should be unavailable');
    }
    assert(!menu(ready,'elite',[id]).has(id));
    assert.equal(String(startingDose(id,capacity(profile),1,4,reps).reps),target);
    const pool=replacementPool(profile);
    assert(!pool.some(e=>e.id===id));
    assert(replacements(id,pool).some(e=>e.id===alternative));
    const scaled=scaledDose({exercise_id:id,reps,sets:'4x'+reps},alternative,profile);
    assert.equal(scaled.sets,id==='pistol_squats'?'2x5':'2x6');
  }

  // A previously saved skill can be replaced even if it cannot be prescribed now.
  await db.initDatabase();
  const plan='legacy-skills';
  const date=load('../src/core/planDates').localDay();
  const dayId=sql.prepare("INSERT INTO plan_days (plan_id,date,day_of_week,week_number,phase,title) VALUES (?,?,0,1,'build','Skills')").run(plan,date).lastInsertRowid;
  const block=sql.prepare("INSERT INTO plan_blocks (plan_day_id,sort_order,name,type) VALUES (?,0,'MAIN LIFTS','COMPOUND')").run(dayId).lastInsertRowid;
  const read=()=>db.getWorkoutForDate(date,plan);
  for (const [i,[,id,,alternative,reps,target]] of skills.entries()) {
    storage.set('userProfile',JSON.stringify(profile));
    const row=sql.prepare("INSERT INTO plan_exercises(plan_block_id,exercise_id,sort_order,sets,reps,weight) VALUES (?,?,?,?,?,'BW')")
      .run(block,id,i,'4x'+reps,reps).lastInsertRowid;
    const before=await read();
    const dose=scaledDose(before.blocks[0].exercises[i],alternative,profile);
    assert(await db.swapExercise(row,alternative,id,before,{},dose));
    const updated=await read();
    assert.equal(updated.blocks[0].exercises[i].sets,dose.sets);
    assert.equal(await db.swapExercise(row,id,alternative,updated),null);
    storage.set('userProfile',JSON.stringify({...profile,assessment:ready}));
    assert(await db.swapExercise(row,id,alternative,updated));
    assert.equal((await read()).blocks[0].exercises[i].sets,'2x'+target);
  }
};
