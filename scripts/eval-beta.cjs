// Run with npm run eval:beta [-- path/to/report.html] on Node 22.13+.
// No device, account or network. Each scenario starts with a clean in-memory database.
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const assert = require('node:assert/strict');
const createRuntime = require('./offline-runtime.cjs');
const log = console.log;
console.log = () => {};
let network = 0;
global.fetch = async () => { network++; throw new Error('Offline beta requested network'); };

const home = ['dumbbells','barbell','squat_rack','bench','pull_up_bar','kettlebell'];
const gear = {
  full: [...home,'cables','machines','cardio_machines','jump_rope'],
  home, garage: ['barbell','bench','squat_rack'], body: ['outdoor'],
  bands: ['bands'], db: ['dumbbells'], kb: ['kettlebell'],
};
const schedules = {3:[0,2,4],4:[0,1,3,5],5:[0,1,2,3,4],6:[0,1,2,3,4,5]};
// Onboarding inputs only. No age or push-up capacity selector exists.
// Name, sex, height in inches, lb, experience, equipment, days, minutes, scenario, options.
const cases = [
  ["Ari", "male", 68, 160, "beginner", "body", 3, 30, "Starting at home", {}],
  ["Blair", "male", 68, 265, "beginner", "body", 3, 30, "Starting at home", {}],
  ["Cam", "male", 68, 160, "advanced", "body", 3, 30, "Experienced, no gear", {}],
  ["Dev", "male", 68, 265, "advanced", "body", 3, 30, "Experienced, no gear", {}],
  ["Eli", "female", 70, 250, "beginner", "full", 3, 45, "Full gym, 20 lb kettlebell", {"bells":"20"}],
  ["Fran", "female", 70, 250, "beginner", "full", 3, 45, "Same gym, no jumping", {"bells":"20","omit":["jumping"]}],
  ["Gray", "female", 70, 250, "intermediate", "full", 3, 45, "Returning, no jumping", {"bells":"20","omit":["jumping"]}],
  ["Hal", "female", 70, 165, "intermediate", "full", 3, 45, "Returning, no jumping", {"bells":"20","omit":["jumping"]}],
  ["Izzy", "female", 63, 150, "beginner", "body", 3, 30, "No full push-ups yet", {"omit":["jumping","running"],"notes":"I cannot do a full push-up yet. I need easier variations."}],
  ["Jay", "male", 75, 210, "intermediate", "body", 4, 45, "Running and bodyweight", {"goal":"endurance","run":"beginner"}],
  ["Kai", "female", 66, 132, "beginner", "db", 3, 30, "Light dumbbells only", {"max":10,"omit":["overhead","jumping"],"style":"traditional"}],
  ["Lou", "male", 71, 225, "intermediate", "db", 4, 45, "Dumbbells, no bench", {"max":25,"goal":"build_muscle","omit":["running"]}],
  ["Max", "female", 69, 190, "intermediate", "kb", 3, 30, "Kettlebell at home", {"bells":"20"}],
  ["Nico", "female", 64, 147, "advanced", "garage", 5, 60, "Garage strength", {"style":"traditional","goal":"get_stronger","bench":95,"bar":185}],
  ["Oli", "male", 74, 260, "advanced", "full", 4, 60, "Experienced lifter", {"style":"traditional","goal":"build_muscle","body":"bulk","bench":185}],
  ["Paz", "female", 66, 158, "intermediate", "home", 4, 45, "Hybrid, no running", {"goal":"athletic","omit":["running","olympic_lift"],"max":30,"bar":135,"bells":"25,35"}],
  ["Quinn", "male", 73, 175, "elite", "full", 6, 90, "Obstacle racing and CrossFit", {"goal":"athletic","style":"crossfit","run":"strong","notes":"Training for a Spartan Super 10K."}],
  ["Rae", "female", 65, 180, "beginner", "bands", 3, 30, "Bands only, fat loss", {"omit":["running","jumping","max_effort"],"goal":"lose_fat","body":"cut"}],
  ["Sam", "male", 72, 200, "intermediate", "garage", 3, 45, "Garage, limited cardio gear", {"goal":"get_stronger","bench":130,"bar":155,"omit":["overhead","olympic_lift"]}],
  ["Toby", "male", 69, 170, "intermediate", "full", 5, 60, "Hybrid, no traditional focus", {"style":"hybrid","omit":["olympic_lift"],"notes":"I don't like traditional. I want a mix of everything."}],
];
function profile([,sex,height,weight,experience,kit,days,time,,o]) {
  const equipmentDetails = {};
  if (o.max) equipmentDetails.dumbbells = {maxWeight:String(o.max)};
  if (o.bar) equipmentDetails.barbell = {maxWeight:String(o.bar)};
  if (o.bells) equipmentDetails.kettlebell = {weights:o.bells};
  const style = o.style || (kit==='body' ? 'bodyweight' : 'hybrid');
  const goal = o.goal || 'general_fitness', body = o.body || 'maintain';
  return {
    sex,height:Math.floor(height/12)+"'"+height%12+'"',heightInches:height,weight,
    bmi:Math.round(weight*7030/(height*height))/10,experience,equipment:[...gear[kit]],equipmentDetails,
    trainingDaysPerWeek:days,trainingDays:[...schedules[days]],sessionDuration:time,
    goal,goals:[goal],bodyCompGoal:body,bodyCompGoals:[body],workoutStyle:style,workoutStyles:[style],
    runningLevel:o.run || 'none',exclusions:o.omit || [],additionalNotes:o.notes || '',
    workingWeights:o.bench ? {bench:String(o.bench)} : {},hasRaceDate:false,raceType:null,eventDate:null,onboardingVersion:7
  };
}

// Check what a user actually has, separately from the generator's own menu filter.
const alias = {dumbbells:'dumbbell',squat_rack:'rack',machines:'machine',cables:'cable',bands:'band'};
const alternatives = {
  pull_ups:['pull_up_bar','rings'],chin_ups:['pull_up_bar','rings'],hanging_knee_raise:['pull_up_bar','rings'],
  band_assisted_pull_ups:['pull_up_bar','rings'],toes_to_bar:['pull_up_bar'],dips:['dip_bars','rings'],
  bench_dips:['bench'],box_jumps:['box'],box_step_ups:['box'],burpee_box_jumps:['box'],step_ups:['box','bench'],
  farmer_walk:['kettlebell','dumbbell'],rowing_machine:['cardio_machines'],assault_bike:['cardio_machines'],
  monkey_bars:['monkey_bars'],plate_pinch:['barbell'],plate_carry:['barbell'],bucket_carry:['bucket'],sandbag_carry:['sandbag']
};
function missingGear(ex, kit) {
  const options=alternatives[ex.id];
  if (options && !options.some(k=>kit.has(k))) return options.join(' or ');
  if (['rowing_machine','assault_bike','monkey_bars'].includes(ex.id)) return '';
  return (ex.equipment_required||[]).filter(k=>!kit.has(k)).join(', ');
}
function excluded(ex, selections) {
  const tags = new Set(ex.exclusion_tags);
  // Compare against onboarding promises even if an exercise tag is missing.
  if (/jump|burpee|double_under/.test(ex.id)) tags.add('jumping');
  if (/(^|_)run($|_)|^sprint|^easy_jog$|^strides$/.test(ex.id)) tags.add('running');
  if (/snatch|jerk|(^|_)clean($|_)/.test(ex.id) || ex.pattern==='olympic') tags.add('olympic_lift');
  if (/arnold_press|jerk|snatch|overhead_press|shoulder_press|push_press|thruster/.test(ex.id)) tags.add('overhead');
  return selections.filter(k=>tags.has(k));
}
function holdSeconds(e) {
  const m = /^(\d+)x(\d+)s(?:\s+(ea|each|per side))?$/i.exec(e.sets?.trim());
  return m ? Number(m[1])*Number(m[2])*(m[3]?2:1) : 0;
}
const pretty = e => [e.name,e.sets||e.reps,e.weight].filter(Boolean).join(' · ');
const runs = [[4,0],[8,2],[12,0],[16,6],[0,0]];
function newRow(test) {
  const p=profile(test);
  return {name:test[0],scenario:test[8],level:p.experience,lb:p.weight,days:p.trainingDaysPerWeek,minutes:p.sessionDuration,
    gear:p.equipment.join(', '),input:p,plans:0,sessions:0,exercises:0,flags:[],issues:{},wods:0,pikes:0,
    solePikes:0,intermediate:0,high:0,first:[],programs:[],sample:[],week1:[],unknownCaps:0,checkedLoads:0,checkedBells:0,budgetRisk:0};
}
// Exercise the same save path as Today after auditing the unmodified plan.
// The first three training weeks use normal, lowered, partial and missed sets.
async function replay({load,sql,plan,row,days,index}) {
  const store=load('../src/store/useWorkoutStore').default;
  const state=()=>store.getState();
  store.setState({currentPlanId:plan});
  const record=sql.prepare('SELECT * FROM plan_exercises WHERE id=?');
  const history=[], examples=[];
  let logs=0,daysLogged=0,weighted=0,scores=0;
  const patterns=['as prescribed','rep miss','manual reduction','partial','mixed sets'];
  const pattern=patterns[index%patterns.length];
  const before=sql.prepare("SELECT e.id,e.weight,e.reps,e.sets FROM plan_days d JOIN plan_blocks b ON d.id=b.plan_day_id JOIN plan_exercises e ON b.id=e.plan_block_id WHERE d.plan_id=? AND d.week_number>3 AND (b.is_amrap=1 OR b.has_gps=1 OR b.name IN ('WARM-UP','COOLDOWN')) ORDER BY e.id");
  const original=before.all(plan);
  for (const d of days.filter(d=>!d.is_rest_day && d.week_number<=3)) {
    await state().loadWorkoutForDate(d.date);
    const day=state().todayWorkout;
    assert.equal(day.date,d.date);
    for (const b of day.blocks) {
      if (b.is_amrap && b.name!=='FINISHER') {
        await load('../src/data/database').saveAmrapRounds(b.id,3,240);
        assert.equal(Number(sql.prepare('SELECT amrap_rounds FROM plan_blocks WHERE id=?').get(b.id).amrap_rounds),3);
        scores++;
      }
      if (b.is_amrap || b.has_gps || !['MAIN LIFTS','ACCESSORIES','ARM BLASTER'].includes(b.name)) continue;
      for (const e of b.exercises) {
        const count=Number(/^(\d+)x\d+$/.exec(e.sets)?.[1]);
        if (!count || !/^\d+$/.test(e.reps)) continue;
        const w=/^(\d+(?:\.\d+)?) lb$/.exec(e.weight)?.[1];
        if (!w && e.weight!=='BW') continue;
        const adjustable=w && ['dumbbell','barbell','cable','machine'].includes(e.category);
        const sets=Array.from({length:count},(_,i)=>{
          let reps=Number(e.reps),weight=w||'BW';
          if (d.week_number===1) {
            if (pattern==='rep miss' && !i) reps=Math.max(1,Math.floor(reps/3));
            if ((pattern==='manual reduction'||(pattern==='mixed sets'&&i>0)) && adjustable)
              weight=String(Math.max(1,Math.round(Number(w)*.85*2)/2));
            if (pattern==='partial' && i>0) reps='';
          }
          return {reps:String(reps),weight};
        });
        assert(await state().saveSets(e.id,sets));
        const result=await state().toggleExercise(e.id,false);
        assert(result && result.row.is_completed);
        const saved=record.get(e.id);
        assert.deepEqual(JSON.parse(saved.logged_sets),sets);
        assert.equal(saved.weight,e.weight);
        history.push(saved);
        if (result.feedback?.weight && adjustable) {
          const next=parseFloat(result.feedback.weight);
          assert(next<=Number(w)+5,row.name+' too large an increase');
          if (sets.some(s=>!s.reps || Number(s.reps)<Number(e.reps))) assert(next<=Number(w),'Increased after a miss');
          const details=row.input.equipmentDetails[e.category==='dumbbell'?'dumbbells':e.category];
          if (details?.maxWeight) assert(next<=Number(details.maxWeight));
        }
        if (result.feedback && !examples.some(x=>x.week===d.week_number))
          examples.push({week:d.week_number,name:e.name,sets,next:result.feedback});
        if (adjustable) weighted++;
        logs++;
      }
    }
    await load('../src/data/database').completeDay(day.id);
    daysLogged++;
  }
  for (const entry of history) assert.deepEqual(record.get(entry.id),entry,'An older log changed');
  assert.deepEqual(before.all(plan),original,'Non-strength work changed');
  assert.equal(daysLogged,row.days*3);
  assert(logs>0 || scores===daysLogged,row.name+' lacks a loggable workout');
  row.replay={pattern,logs,weighted,daysLogged,scores,examples};
}
async function simulate(test,row,weeks,startOffset) {
  let seed = 4242 + weeks + startOffset;
  Math.random = () => (seed=seed*16807%2147483647)/2147483647;
  const {load,sql,storage} = createRuntime();
  const label = weeks ? weeks+' wk' : 'ongoing';
  const flag = (kind,why,when,detail,block) => {
    const key=kind+' / '+why;
    const item = row.issues[key] ??= {kind,why,count:0,example:[label,when,detail].filter(Boolean).join(' · '),block};
    item.count++;
  };
  try {
    const data = load('../src/data/database');
    await data.initDatabase();
    const {generateAIPlan} = load('../src/core/aiPlanGenerator');
    const {trainingCatalog} = load('../src/core/trainingCatalog');
    const {detectArchetype} = load('../src/core/archetypes');
    const {localDay,weekday,addDays} = load('../src/core/planDates');
    const base = localDay(), start = addDays(base,(7-weekday(base))%7+startOffset);
    const p = {...profile(test),planWeeks:weeks,planStartDate:start};
    storage.set('userProfile',JSON.stringify(p));
    const group = detectArchetype(p);
    row.track = group.label;
    const kit = new Set(['bodyweight',...p.equipment,...p.equipment.map(x=>alias[x]).filter(Boolean)]);
    let result;
    try { result = await generateAIPlan(p,null,null,null); }
    catch(err) { flag('Error','Plan generation failed',start,err.message); return; }
    const days = await data.getPlanOverview(result.planId);
    const expected = weeks || 12;
    if (days.length !== expected*7 || result.totalWeeks!==expected || Boolean(result.ongoing)!==(weeks===0))
      flag('Error','Plan horizon',start,days.length+' days');
    row.plans++;
    let planned=0, wods=0;
    const fingerprint = createHash('sha256');
    const firstSwap = p.trainingDays.includes(startOffset) ? 0 :
      Math.min(...p.trainingDays.map(n=>(7+n-startOffset)%7));
    const week=[];
    for (const [i,d] of days.entries()) {
      const date=addDays(start,i), expectedActive=i===0 || (i!==firstSwap && p.trainingDays.includes(weekday(date)));
      if (d.date!==date || Boolean(d.is_rest_day)===expectedActive)
        flag('Error','Calendar',date,d.date+' '+d.title);
      if (d.is_rest_day) continue;
      const day=await data.getWorkoutForDate(d.date,result.planId);
      const blocks=day.blocks;
      const work=blocks.filter(b=>!/warm|cool/i.test(b.name)).flatMap(b=>b.exercises);
      fingerprint.update(JSON.stringify(blocks.map(b=>[b.name,b.type,b.time_cap,
        b.exercises.map(e=>[e.exercise_id,e.sets,e.reps,e.weight,e.rest,e.notes])])));
      const sample=blocks.map(b=>({block:b.name+' · '+(b.time_cap||'untimed'),exercises:b.exercises.map(pretty)}));
      if (!row.sample.length) {row.sample=sample;row.title=day.title+' · day 1';}
      if (!work.length) flag('Error','Empty workout',date,day.title);
      if (i<7) week.push({day:day.title,date,work:work.map(pretty)});
      planned++; row.sessions++;
      if (blocks.some(b=>b.is_amrap && b.name!=='FINISHER')) {
        wods++; row.wods++;
        if (group.archetype==='overweight_beginner') flag('Error','WOD on Guided Start',date,day.title);
      }
      if (work.some(e=>e.exercise_id==='handstand_push_ups') && !['advanced','elite'].includes(p.experience))
        flag('Review','Advanced handstand push-ups',date,pretty(work.find(e=>e.exercise_id==='handstand_push_ups')));
      const main = blocks.filter(b=>b.name==='MAIN LIFTS').flatMap(b=>b.exercises);
      if (main.some(e=>e.exercise_id==='pike_push_ups')) {
        row.pikes++;
        if (main.length===1) row.solePikes++;
      }
      let caps=0,holds=0,overrun=0;
      for (const [index,b] of blocks.entries()) {
        const cap=Number(/(\d+)\s*min\b/i.exec(b.time_cap)?.[1] || 0);
        if (!cap) row.unknownCaps++;
        const seconds=b.exercises.reduce((n,e)=>n+holdSeconds(e),0);
        holds+=seconds;caps+=cap;
        if (cap && seconds>cap*60) {
          overrun+=seconds-cap*60;
          flag('Timer',b.name+' holds exceed block',date,seconds+' s in '+cap+' min',sample[index]);
        }
        for (const e of b.exercises) {
          row.exercises++;
          const id=e.exercise_id, ex=trainingCatalog[id], detail=b.name+' · '+pretty(e);
          if (!ex) {flag('Error','Unknown movement',date,id); continue;}
          if (id==='pvc_pass_throughs' && test[5]==='body')
            flag('Review','PVC pass-through in bodyweight plan',date,detail);
          const miss=missingGear(ex,kit);
          if (miss) flag('Gear',ex.name+' needs '+miss,date,detail);
          for (const tag of excluded(ex,p.exclusions)) flag('Exclusion',tag+' · '+ex.name,date,detail);
          if (p.experience==='beginner' && (/^(pull_ups|chin_ups|muscle_ups|dips)$/.test(id) ||
            ['advanced','elite'].includes(ex.technicalDifficulty) || ex.pattern==='olympic'))
            flag('Difficulty','Beginner restriction · '+ex.name,date,detail);
          if (p.experience==='beginner' && ex.technicalDifficulty==='intermediate' && b.name==='MAIN LIFTS') row.intermediate++;
          if (ex.impact==='high') row.high++;
          if (p.additionalNotes.includes('cannot do a full push-up') && /^(push_ups|pike_push_ups|plank_to_pushup)$/.test(id))
            flag('Review','Push-up limit in notes · '+ex.name,date,detail);
          const pounds=/^(\d+(?:\.\d+)?)\s*(?:lbs?\b|$)/i.exec(e.weight?.trim());
          if (!pounds) continue;
          const value=Number(pounds[1]);
          const limit=p.equipmentDetails[ex.category==='dumbbell'?'dumbbells':ex.category]?.maxWeight;
          if (limit) row.checkedLoads++;
          if (limit && value>Number(limit)) flag('Load',ex.name+' above '+limit+' lb',date,detail);
          const bells=p.equipmentDetails.kettlebell?.weights;
          if (bells && ex.category==='kettlebell' && value) row.checkedBells++;
          if (bells && ex.category==='kettlebell' && value && !bells.split(',').map(Number).includes(value))
            flag('Load',ex.name+' unavailable kettlebell',date,detail);
        }
      }
      if (caps*60+overrun>p.sessionDuration*60) row.budgetRisk++;
      if (caps>p.sessionDuration || holds>p.sessionDuration*60) flag('Timer','Session budget',date,caps+' min');
    }
    if (planned!==expected*p.trainingDaysPerWeek) flag('Error','Training day count',start,String(planned));
    if (weeks===4) row.week1=week;
    row.programs.push({label,start,planned,wods,signature:fingerprint.digest('hex')});
    if (weeks===12) await replay({load,sql,plan:result.planId,row,days,index:cases.indexOf(test)});
  } finally {sql.close();}
}


const policy = new Set(['Error','Gear','Load','Exclusion','Difficulty']);
const order=[...policy,'Review','Timer'];
function summarize(rows) {
  for (const r of rows) {
    const p=r.input;
    const sorted=Object.values(r.issues).sort((a,b)=>order.indexOf(a.kind)-order.indexOf(b.kind));
    r.critical=sorted.some(x=>policy.has(x.kind));
    if (p.experience==='beginner' && r.pikes)
      r.flags.push('Review · Pike push-ups, rated intermediate, appear as a main lift on '+r.pikes+' days. They are the only main lift on '+r.solePikes+' days.');
    for (const item of sorted) r.flags.push(item.kind+' · '+item.why+' ('+item.count+'). First example · '+item.example);
    r.summary=r.track+' · '+r.plans+' plans · '+r.sessions+' training days · '+r.wods+' with WODs.';
    log(r.name,r.track,r.plans,r.sessions,r.wods,'WOD',r.pikes,'pikes',r.solePikes,'sole',r.intermediate,'intermediate',r.high,'impact',r.unknownCaps,'untimed');
    for (const item of Object.values(r.issues)) log(' ',item.kind,item.why,item.count,item.example);
  }
}
async function run(){
  assert.equal(cases.length,20);
  assert.equal(new Set(cases.map(test=>test[0])).size,cases.length);
  const without=(test,keys)=>Object.fromEntries(Object.entries(profile(test)).filter(([k])=>!keys.includes(k)));
  for (const [a,b,keys] of [[0,1,['weight','bmi']],[2,3,['weight','bmi']],[0,2,['experience']],
      [4,5,['exclusions']],[5,6,['experience']],[6,7,['weight','bmi']]]) {
    assert.deepEqual(without(cases[a],keys),without(cases[b],keys));
  }
  assert.equal(holdSeconds({sets:'1x60s each'}),120);
  assert.equal(holdSeconds({sets:'2x15 ea'}),0);
  assert.equal(holdSeconds({sets:'2x30s'}),60);
  const rows=[];
  for (const test of cases) {
    const row=newRow(test);
    for (const [weeks,offset] of runs) await simulate(test,row,weeks,offset);
    rows.push(row);
  }
  assert.equal(network,0);
  summarize(rows);
  const count=k=>rows.reduce((sum,r)=>sum+r[k],0);
  for (const field of ['daysLogged','logs','weighted','scores'])
    log('Three-week replay',field,rows.reduce((n,r)=>n+(r.replay?.[field]||0),0));
  log(rows.length,'profiles',count('plans'),'plans',count('sessions'),'workouts',count('exercises'),'exercise prescriptions');
  const groups = Object.groupBy(rows.flatMap(r=>Object.values(r.issues)), v=>v.kind);
  for (const [kind,items] of Object.entries(groups)) log(kind,items.reduce((n,x)=>n+x.count,0),'flags');
  log('Matched bodyweight pairs',[[0,1],[2,3],[0,2]].map(([a,b])=>[rows[a].name,rows[b].name,
    rows[a].programs.filter((x,i)=>x.signature===rows[b].programs[i]?.signature).length]));
  log(count('checkedLoads'),'barbell/dumbbell checks',count('checkedBells'),'KB checks',count('budgetRisk'),'session estimates at risk');
  if (process.argv[2]) {
    const html=fs.readFileSync(path.join(__dirname,'beta-report.html'),'utf8');
    const detail=process.argv[4]?JSON.parse(fs.readFileSync(process.argv[4],'utf8')):null;
    const asJSON=value=>JSON.stringify(value).replaceAll('<','\\u003c');
    fs.writeFileSync(process.argv[2],html.replace('/*PROGRESSION*/null',()=>asJSON(detail)).replace('/*RESULTS*/[]',()=>asJSON(rows)));
  }
  if (process.argv[3]) fs.writeFileSync(process.argv[3],JSON.stringify(rows,null,2));
  // Keep the audit separate from the legacy suite. Never mask detected failures.
  if (rows.some(r=>r.flags.length)) process.exitCode=1;
}
run().catch(e=>{console.error(e);process.exitCode=1;});
