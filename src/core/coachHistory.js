import {getDatabase,getUnifiedPersonalRecords,getLibraryWodRecords,getPlanWodRecords,getUnifiedExerciseHistory} from '../data/database';
import {activeAccount} from '../data/accountStorage';
import {displayLoggedWeight} from '../utils/units';
import {trainingCatalog} from './trainingCatalog';
import {localDay,addDays} from './planDates';

const normalize=value=>String(value||'').toLowerCase().replace(/['’]s\b/g,'').replace(/\bpr['’]d\b/g,'pr')
  .replace(/\bdumbbells?\b/g,'db').replace(/[_-]+/g,' ').replace(/[^\w .]/g,' ')
  .replace(/\.(?!\d)/g,' ').replace(/\s+/g,' ').trim();
const aliases=new Map(Object.entries({
  bench:'bench_press',benchpress:'bench_press','flat bench':'bench_press','barbell bench':'bench_press',
  'barbell bench press':'bench_press','db bench':'db_bench_press',squat:'back_squat',squats:'back_squat',
  ohp:'overhead_press',rdl:'romanian_deadlift','push up':'push_ups',pushup:'push_ups',pushups:'push_ups',
  'pull up':'pull_ups',pullup:'pull_ups',pullups:'pull_ups'
}));

function runTarget(subject) {
  const key=subject.replace(/\s+/g,'');
  if (key==='mile') return {label:'1 mile',miles:1};
  if (key==='halfmarathon' || key==='marathon') {
    const half=key.startsWith('half');
    return {label:half?'Half marathon':'Marathon',miles:(half?21.0975:42.195)/1.609344};
  }
  const match=key.match(/^(\d+(?:\.\d+)?)(k|km|kilometers?|mi|miles?|m|meters?)$/);
  if (!match || !(Number(match[1])>0)) return null;
  const n=Number(match[1]),unit=match[2];
  if (/^mi/.test(unit)) return {label:n+' mi',miles:n};
  const km=unit.startsWith('k') ? n : n/1000;
  return {label:km>=1?km+'K':km*1000+' m',miles:km/1.609344};
}

function runRecords(runs,targets) {
  const records=[];
  for (const target of targets) {
    // Only whole runs matching the distance to the tracker's precision.
    // Never extrapolate a split, a race result or a pace from a longer run.
    const best=runs.find(r=>Math.abs(r.total_distance-target.miles)<=Math.min(.005,target.miles*.002));
    if (!best) continue;
    const seconds=Math.round(best.total_time),hours=Math.floor(seconds/3600);
    const pad=n=>String(n).padStart(2,'0');
    const time=(hours ? hours+':'+pad(Math.floor(seconds/60)%60) : Math.floor(seconds/60))+':'+pad(seconds%60);
    records.push({date:best.date,label:target.label+' run · '+time});
  }
  return records;
}

async function lookupRecords(text,subject) {
  const generic=!subject;
  const runs=/^(?:run|runs|running|race|races)$/.test(subject);
  const wods=/^(?:wods?|benchmarks?|crossfit)$/.test(subject);
  const lifts=/^(?:lift|lifts|lifting|strength|weight|weights)$/.test(subject);
  const distance=runTarget(subject);
  const records=[];
  if (generic || runs || distance) {
    const db=await getDatabase();
    const rows=await db.getAllAsync(
      "SELECT date,total_distance,total_time FROM run_history WHERE total_distance>0 AND total_time>0 AND date<=? AND COALESCE(UPPER(run_type),'') NOT LIKE '%WALK%' ORDER BY total_time,date,id",[localDay()]);
    records.push(...runRecords(rows,distance?[distance]:['mile','5k','10k','half marathon','marathon'].map(runTarget)));
  }
  if (generic || (!distance && !runs && !wods)) {
    const id=aliases.get(subject) || Object.values(trainingCatalog).find(e=>normalize(e.name)===subject)?.id;
    for (const row of await getUnifiedPersonalRecords()) {
      if (!generic && !lifts && !(id ? row.exercise_seed_id===id : normalize(row.exercise_name)===subject)) continue;
      const name=trainingCatalog[row.exercise_seed_id]?.name || String(row.exercise_name).replace(/[\r\n]/g,' ').slice(0,60);
      records.push({date:row.date,label:name+' · '+displayLoggedWeight(row.best_weight)});
    }
    if (id && trainingCatalog[id]?.category==='bodyweight') {
      let best;
      for (const row of await getUnifiedExerciseHistory(id,-1)) {
        if (row.weight!=='BW' || !/^\d+(,\d+)*$/.test(row.reps||'')) continue;
        const reps=Math.max(...row.reps.split(',').map(Number));
        if (reps>0 && (!best || reps>=best.reps)) best={date:row.date,reps};
      }
      if (best) records.push({date:best.date,label:trainingCatalog[id].name+' · '+best.reps+' reps in one bodyweight set'});
    }
    if (id || lifts) return records;
  }
  if (generic || (!distance && !runs)) {
    const matches=name=>generic || wods || normalize(name).replace(/ scaled$/,'')===subject;
    const rx=/\brx\b/.test(text),scaled=/\bscaled\b/.test(text);
    for (const row of await getPlanWodRecords()) {
      if (rx || !matches(row.wod_name) || (scaled && !/SCALED/i.test(row.wod_name))) continue;
      if (/^(?:AMRAP|EMOM|FOR TIME|CONDITIONING)$/i.test(row.wod_name)) continue;
      const description=[row.wod_name,'plan',row.time_cap,row.movements,row.exercise_weights,row.score].filter(Boolean);
      records.push({date:row.date,label:description.join(' · ')});
    }
    for (const row of await getLibraryWodRecords()) {
      if (!row.wod_name || !matches(row.wod_name) || (rx && !row.rx) || (scaled && row.rx)) continue;
      const score=/amrap|rounds/i.test(row.score_type) ?
        row.score.replace(/\s*\+\s*/,' rounds + ')+(row.score.includes('+')?' reps':' rounds') :
        row.score+(/reps/i.test(row.score_type)?' reps':'');
      records.push({date:row.date,label:row.wod_name+' · library '+(row.rx?'RX':'scaled')+' · '+score});
    }
  }
  return records;
}

// Resolve only history questions. Record-setting goals, edits and future
// requests still belong to the normal coach flow. No model or external call.
export async function personalRecordReply(text) {
  const query=normalize(text);
  if (!/\b(?:prs?|pbs?|personal (?:records?|bests?)|fastest|heaviest|best (?:time|score|lift)|records?|my best)\b/.test(query)) return null;
  if (/\b(?:want|goal|try|chase|beat|break|improve|train|plan|schedule|tomorrow|change|swap|replace|delete|remove|edit|attempt|aim|should|help|next|add)\b/.test(query)
      || /^(?:(?:can you|please) )?record (?:my|a|this|the) |best time to /.test(query)) return null;
  const subject=query.replace(/\b(?:what|when|was|is|are|were|did|do|i|we|have|any|can|could|you|show|tell|give|me|see|find|please|set|hit|got|get|my|the|a|an|on|at|for|in|of|with|all|ever|time|latest|most recent|last|newest|new|recent|current|personal|records?|bests?|fastest|heaviest|score|prs?|pbs?|rx|scaled|date|how|much|heavy|today|yesterday)\b/g,' ')
    .replace(/\s+/g,' ').trim().replace(/^(?:wod|benchmark) | (?:wod|benchmark|run|lift)$/g,'');
  const prefix='Personal records · ';
  const account=activeAccount();
  const day=/\btoday\b/.test(query)?localDay():/\byesterday\b/.test(query)?addDays(localDay(),-1):null;
  const records=(await lookupRecords(query,subject)).filter(r=>!day || r.date===day);
  if (account!==activeAccount()) throw Error('Account changed');
  if (!records.length) return prefix+'I don’t see a matching result. Try the exact lift, WOD name or run distance.';
  records.sort((a,b)=>b.date.localeCompare(a.date));
  const latest=/\b(?:latest|last|most recent|newest)\b/.test(query);
  const selected=latest?records.filter(r=>r.date===records[0].date):records;
  return prefix+selected.slice(0,6).map(r=>r.label+' · '+r.date).join('\n');
}

export const asksAboutHistory=text=>/\b(?:what did (?:i|we) (?:do|lift|log) last time|what was my last (?:session|workout)|how (?:am i doing|did i do last time)|how['’]s my progress looking|show (?:me )?my last workout)\b/i.test(text);

// Keep performance details local. Only a completed day in this plan counts.
// Never use the prescribed weight or the heaviest set as every set's load.
export async function recentWorkout(day,today) {
  if (!day?.plan_id) return '';
  const db=await getDatabase();
  const previous=await db.getFirstAsync(
    'SELECT id,date,title FROM plan_days WHERE plan_id=? AND date<=? AND is_completed=1 AND is_rest_day=0 ORDER BY date DESC,id DESC LIMIT 1',
    [day.plan_id,today]);
  if (!previous) return 'I don’t see a completed workout in this plan yet.';
  const rows=await db.getAllAsync(
    'SELECT e.exercise_id,e.actual_reps,e.actual_weight,e.logged_sets FROM plan_exercises e JOIN plan_blocks b ON b.id=e.plan_block_id '+
    'WHERE b.plan_day_id=? AND (e.actual_reps IS NULL OR e.actual_reps<>?) AND (e.is_completed=1 OR e.actual_reps IS NOT NULL) '+
    'AND b.name NOT LIKE ? AND b.name NOT LIKE ? ORDER BY b.sort_order,e.sort_order LIMIT 6',
    [previous.id,'SKIP','%warm%','%cool%']);
  const lines=rows.map(row=>{
    let sets;
    try {sets=JSON.parse(row.logged_sets);} catch {}
    const actual=Array.isArray(sets) ? sets.filter(s=>Number(s?.reps)>0).map(s=>
      s.reps+' reps'+(parseFloat(s.weight)>0?' at '+displayLoggedWeight(s.weight):'')).join(', ') :
      row.actual_reps ? row.actual_reps+' reps'+(row.actual_weight?' · '+displayLoggedWeight(row.actual_weight):'') : '';
    return (trainingCatalog[row.exercise_id]?.name || row.exercise_id)+(actual?' · '+actual:'');
  });
  return ['Last workout · '+previous.date+' · '+previous.title,...lines].join('\n');
}
