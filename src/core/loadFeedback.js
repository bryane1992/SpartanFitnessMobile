import {isDeloadWeek} from './phaseCalculator';

const integer = s => /^\d+$/.test(String(s)) ? Number(s) : NaN;
export const pounds = s => /^\d+(?:\.\d+)?(?: lb)?$/i.test(String(s).trim()) ? parseFloat(s) : NaN;
export const deload = row => row.title!=null ? /\bDELOAD\b/i.test(row.title) : isDeloadWeek(row.week_number);
export const stepFor = n => n>=50 ? 5 : n>=10 ? 2.5 : 1;

// Preserve positions, even if the athlete filled in set 3 first. The traditional
// summary columns remain available to history and PRs, without unperformed loads.
export function readSets(row,count) {
  const reps=String(row.actual_reps || '').split(',');
  let saved;
  try { saved=JSON.parse(row.logged_sets); } catch { saved=null; }
  return Array.from({length:count},(_,i)=>({
    reps:String(saved?.[i]?.reps ?? reps[i] ?? '').trim(),
    weight:String(saved?.[i]?.weight ?? (reps[i] ? row.actual_weight : null) ?? row.weight ?? '').replace(/ lb$/i,'')
  }));
}
export function setSummary(sets) {
  const entered=sets.filter(s=>String(s.reps).trim()!=='');
  const weights=entered.filter(s=>integer(s.reps)>0).map(s=>pounds(s.weight)).filter(n=>n>0);
  return {reps:entered.map(s=>s.reps).join(',') || null,
    weight:weights.length ? String(Math.max(...weights)) : null, logged:JSON.stringify(sets)};
}

// Ignore unverified data. A partial success never earns an increase. A clear
// miss still counts if the athlete stopped after the first set.
export function performance(row) {
  if (!row.is_completed || deload(row) || !row.actual_reps || row.actual_reps==='SKIP') return null;
  const target=integer(row.reps), prescribed=pounds(row.weight);
  if (!(target>0 && target<=100)) return null;
  const count=Number(/^(\d+)\s*x/i.exec(row.sets)?.[1] || 1);
  if (!(count>0 && count<=50)) return null;
  const recorded=row.logged_sets ? readSets(row,count) :
    String(row.actual_reps).split(',').map(reps=>({reps:reps.trim(),weight:row.actual_weight}));
  const done=recorded.filter(s=>s.reps!=='');
  if (!done.length || done.some(s=>!(integer(s.reps)<=100) || !(pounds(s.weight)>0))) return null;
  const weights=done.map(s=>pounds(s.weight));
  // Do not cascade likely unit/typing errors. Correcting the set recalculates from scratch.
  if (weights.some(n=>n>2000 || (prescribed>0 && (n>prescribed*1.3 || n<prescribed*.55)))) return null;
  const load=Math.min(...weights);
  const worst=Math.min(...done.map(s=>integer(s.reps)));
  const hit=worst>=target;
  const complete=done.length===count;
  const base=prescribed>0 ? Math.min(prescribed,load) : load;
  return {target,load,worst,hit,complete,base,date:row.date,id:row.id,uniform:weights.every(w=>w===load)};
}

// Input is newest first. At most one qualifying exposure per date.
export function recommendations(rows) {
  const logs=new Map(), answers=new Map();
  for (const row of rows) {
    const log=performance(row);
    if (!log) continue;
    const history=logs.get(row.exercise_id) || [];
    if (history.length>=2 || history.some(e=>e.date===log.date)) continue;
    history.push(log);
    logs.set(row.exercise_id,history);
  }
  for (const [id,[last,prior]] of logs) {
    const {base,load,hit,target,worst}=last;
    const step=stepFor(base);
    let next=base,reason='Repeat the load';
    if (!hit) {
      const ratio=worst/target;
      const cut=ratio<.5 ? .2 : ratio<.7 ? .1 : 0;
      next=Math.min(base,Math.max(Math.min(step,base),Math.min(base-step,Math.round(base*(1-cut)/step)*step)));
      reason='Missed the rep target';
    } else if (last.complete && last.uniform && prior?.hit && prior.complete && prior.uniform &&
      prior.load>=base && prior.target>=target && prior.base>=base) {
      next=base+step;
      reason='Two successful sessions';
    } else if (!last.complete) reason='Partial log, hold the weight';
    else if (!last.uniform) reason='Repeat the lighter working load';
    answers.set(id,{...last,next,reason});
  }
  return answers;
}

export function observedLoadLimits(rows) {
  return new Map([...recommendations(rows)].map(([id,r])=>[id,r.next]));
}

// Bodyweight work progresses within the chosen movement. Never silently put
// someone on the floor, change their support, or increase a timed circuit.
export function repRecommendation(rows) {
  const seen=new Set();
  const sessions=[];
  for (const row of rows) {
    if (!row.is_completed || deload(row) || seen.has(row.date) || !row.actual_reps) continue;
    const count=Number(/^(\d+)x/.exec(row.sets)?.[1]);
    const target=integer(row.reps), performed=row.actual_reps.split(',').map(integer);
    if (!(count>0 && target>0) || performed.some(n=>!(n<=100)) || performed.length>count) continue;
    seen.add(row.date);
    const worst=Math.min(...performed);
    sessions.push({target,worst,success:worst>=target && performed.length===count,date:row.date});
    if (sessions.length===2) break;
  }
  const [last,prior]=sessions;
  if (!last) return null;
  const {target,worst}=last;
  if (worst<target) return {...last,next:Math.max(1,worst),reason:'Repeat a manageable rep count'};
  if (last.success && prior?.success && prior.target>=target && target<12)
    return {...last,next:target+1,reason:'Two successful sessions'};
  return {...last,next:target,reason:'Repeat this rep count'};
}
