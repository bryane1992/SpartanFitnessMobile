const assert=require('node:assert/strict');
const runtime=require('./offline-runtime.cjs')();
const {load,sql}=runtime;
const db=load('../src/data/database');
const {plannedSegments,elapsedRunSeconds,splitAtFinish,makeRunPlan}=load('../src/core/runPlan');
const log=console.log;
console.log=()=>{};
async function test(){
  await db.initDatabase();
  const date='2026-12-20';
  const runs=[];
  for(const planId of ['retired','current']){
    const planDayId=await db.savePlanDay({planId,date,dayOfWeek:6,weekNumber:1,phase:'foundation',
      title:'Walk + jog',focus:'run',color:'#fff'});
    const run=makeRunPlan({profile:{runningLevel:'none'},minutes:20});
    for (const gps of [true,false]) {
      const planBlockId=await db.savePlanBlock({planDayId,sortOrder:gps?0:1,name:gps?run.title:'Other cardio',
        type:run.type,timeCap:run.minutes+' min',hasGps:gps});
      const {id,...row}=run.exercises[0];
      await db.savePlanExercise({planBlockId,exerciseId:id,sortOrder:0,...row});
      if(gps) runs.push(planBlockId);
    }
  }
  const current=runs[1];
  const read=()=>db.getRunExercisesForDate(date,current);
  const rows=await read();
  assert.equal(rows[0].plan_block_id,current);
  assert.equal(rows[0].block_name,'WALK + JOG');
  assert.equal(await db.getRunExercisesForDate(date,current+1),null);
  const segments=plannedSegments(rows);
  assert.equal(segments.length,10);
  assert.deepEqual(segments.slice(0,2).map(s=>s.duration),[30,90]);
  assert.equal(elapsedRunSeconds(1000,40000,4,30000),25);
  assert.equal(elapsedRunSeconds(1000,611000,10,null),600);
  for(const seconds of [1,28,30,31,119,120,355,599,600]){
    const split=splitAtFinish(segments,[],seconds,.25);
    assert.equal(split.reduce((total,s)=>total+s.time,0),seconds);
    assert.deepEqual(splitAtFinish(segments,split.slice(0,-1),seconds,0).map(s=>s.time),split.map(s=>s.time));
  }
  const run={date,runType:'INTERVALS',totalTime:25,totalDistance:.02,avgPace:25/60/.02,splits:'[]'};
  const count=()=>sql.prepare('SELECT COUNT(*) AS n FROM plan_exercises WHERE is_completed=1').get().n;
  await db.saveRunHistory(run);
  assert.equal(count(),0);
  await db.saveRunHistory({...run,date:'2026-12-21'},current);
  assert.equal(count(),0);
  await assert.rejects(db.saveRunHistory(run,current,{id:'changed'}),/Account changed/);
  const splits=splitAtFinish(segments,[],600,1);
  await db.saveRunHistory({...run,totalTime:600,totalDistance:1,avgPace:10,splits:JSON.stringify(splits)},current);
  assert.equal(count(),1);
  assert.equal((await read())[0].is_completed,1);
  const records=await db.getRunHistory();
  assert.equal(records.length,3);
  assert.equal(records.find(r=>r.total_time===600).avg_pace,10);
  assert.equal((await db.getRunExercisesForDate(date,runs[0]))[0].is_completed,0);
  const old=plannedSegments([{name:'Interval Run',sets:'10 rounds',reps:'400m',block_time_cap:'8 min'}]);
  assert.equal(old.reduce((sum,x)=>sum+x.duration,0),480);
  log('PASS run timer, pauses, partial stops, background jumps, calendar changes, accounts and GPS-only completion');
}
test().catch(err=>{console.error(err);process.exitCode=1;}).finally(()=>sql.close());
