// First run eval-athlete-sweep.cjs. Inspect previews for the first, middle
// and last training days using the actual saved prescriptions on both sides.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {load,sql}=require('./offline-runtime.cjs')();
const {generateWorkoutCandidates,sessionGate}=load('../src/core/sessionEngine');
const {trainingCatalog}=load('../src/core/trainingCatalog');
const {conditioningMode}=load('../src/core/conditioning');
const {canScheduleRun,runningOnly}=load('../src/core/runPlan');
const root=path.resolve(__dirname,'../.expo/athlete-sweep');
const log=console.log;
console.log=()=>{};
const read=file=>JSON.parse(fs.readFileSync(path.join(root,file),'utf8'));
const counts={},errors=[],durations=[],details=[];
const requests={
  new:{kind:null},easyWod:{kind:'wod',easy:true,minutes:30},short:{kind:'modified',minutes:15},
  noGear:{kind:null,bodyweight:true,minutes:20},run:{kind:'run',minutes:20,easy:true},
  core:{kind:'strength',targets:['core'],minutes:15},stretch:{kind:'mobility',minutes:10},
  exhausted:{kind:'mobility',severity:'high',legs:true,upper:true},
  injury:{kind:null},started:{kind:'strength'},rush:{kind:null,minutes:5}
};
function hydrate(day) {
  return {...day,week_number:day.week,is_rest_day:day.rest,blocks:day.blocks.map(b=>({
    ...b,is_amrap:b.wod,has_gps:b.gps,time_cap:b.cap,
    exercises:b.exercises.map(e=>({...trainingCatalog[e.id],...e,exercise_id:e.id}))
  }))};
}
for (const {id} of read('index.json')) {
  const {profile,days}=read('plans/'+id+'.json');
  const train=days.map((d,i)=>!d.rest?i:-1).filter(i=>i>=0);
  for(const index of [train[0],train[Math.floor(train.length/2)],train.at(-1)]) {
    const day=hydrate(days[index]),today=day.date;
    const history=days.slice(Math.max(0,index-7),index+2).filter(d=>d.date!==today).map(hydrate);
    for(const [name,request] of Object.entries(requests)) {
      const input={profile,day:name==='started'?{...day,is_completed:1}:day,today,request,history,
        injuries:name==='injury'?[{body_part:'knee'}]:[]};
      const record=counts[name]??={checked:0,preview:0,blocked:0,unmatched:0};
      record.checked++;
      const at=performance.now();
      try {
        const gate=sessionGate(input);
        const list=generateWorkoutCandidates(input);
        const ms=+(performance.now()-at).toFixed(3);
        durations.push(ms);
        if(gate || ['injury','started','rush','exhausted'].includes(name)) assert.equal(list.length,0,'protected day');
        if(!gate && ['new','short','noGear','stretch'].includes(name)) assert(list.length,'no option on eligible day');
        const outcome=gate?'blocked':list.length?'preview':'unmatched';
        record[outcome]++;
        details.push({id,today,name,outcome,gate:gate?.code,ms,candidates:list.map(c=>c.id)});
        for(const c of list) {
          assert(c.minutes<=Math.min(profile.sessionDuration,request.minutes??Infinity));
          assert.equal(c.minutes,c.blocks.reduce((sum,b)=>sum+b.minutes,0));
          if (name==='easyWod') assert(c.kind==='wod' && c.blocks.some(b=>b.timed));
          if (c.kind==='run') assert(canScheduleRun(profile));
          if (name==='new' && runningOnly(profile)) assert(['mobility','run'].includes(c.kind));
          if (conditioningMode(profile)==='off') assert(!['wod','hybrid'].includes(c.kind));
          for(const move of c.blocks.flatMap(b=>b.moves)) {
            const e=trainingCatalog[move.id];
            assert(e);
            if(request.bodyweight) assert(!e.equipment_required.length && !/dumbbell|barbell|cable|machine|kettlebell|band/.test(e.category));
            if(profile.assessment.floor==='avoid') assert(!/^(cat_cow|thoracic_rotation|hip_90_90|plank|dead_bug|bird_dog|glute_bridge|push_ups)$/.test(e.id));
            if(e.category==='dumbbell' && parseFloat(move.weight)>0)
              assert(parseFloat(move.weight)<=Number(profile.equipmentDetails.dumbbells?.maxWeight || Infinity));
          }
        }
      } catch(err) {errors.push({id,today,name,error:err.message.slice(0,160)});}
    }
  }
}
sql.close();
durations.sort((a,b)=>a-b);
const summary={checked:Object.values(counts).reduce((n,c)=>n+c.checked,0),counts,failures:errors.length,
  milliseconds:[.5,.95,.99,1].map(q=>durations[Math.ceil(q*durations.length)-1])};
fs.writeFileSync(path.join(root,'coach-matrix.json'),JSON.stringify({summary,errors,details},null,2));
log(JSON.stringify(summary));
if(errors.length) {log(errors.slice(0,4));process.exitCode=1;}
