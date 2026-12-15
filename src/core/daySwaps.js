import {getWorkoutForDate} from '../data/database';
import {addDays,weekday} from './planDates';
import {started, soreness, injuryLanguage} from './coachFollowup';

const weekdays=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
export const dayLabel=date=>weekdays[weekday(date)]+', '+months[Number(date.slice(5,7))-1]+' '+Number(date.slice(8,10));

// Compare training targets, excluding warmups, cooldowns and incidental core work.
export function muscleTargets(day) {
  const targets=new Set();
  if (!day || day.is_rest_day) return targets;
  const add=group=>{
    if (/^(legs|lower_legs|quads|hamstrings|glutes|calves)$/.test(group)) targets.add('legs');
    else if (/^(chest|shoulders|triceps)$/.test(group)) targets.add('push');
    else if (/^(back|lats|biceps)$/.test(group)) targets.add('pull');
    else if (group==='arms') targets.add('arms');
  };
  let core=false;
  for (const block of day.blocks) {
    if (/warm|cool/i.test(block.name)) continue;
    if (block.has_gps || /run/i.test(block.type)) targets.add('legs');
    for (const e of block.exercises) {
      if (e.actual_reps==='SKIP') continue;
      const group=e.muscle_group;
      const id=e.exercise_id || '';
      if (group==='core') core=true;
      if (group==='arms' && /curl|bicep|tricep|pushdown|skull/i.test(id)) {
        add(/curl|bicep/i.test(id)?'biceps':'triceps');
      } else add(group);
      if (/squat|deadlift|lunge|run|jump|thruster|wall_ball|swing|bike|burpee|step_up/.test(id)) targets.add('legs');
      if (/push_up|press|burpee|thruster/.test(id)) targets.add('push');
      if (/pull_up|chin_up|row/.test(id)) targets.add('pull');
      if (group==='full_body') {
        let secondary=e.secondary_muscles;
        if (typeof secondary==='string') {
          try { secondary=JSON.parse(secondary); } catch { secondary=[]; }
        }
        if (Array.isArray(secondary)) secondary.forEach(add);
        if (!secondary?.length) targets.add('full body');
      }
    }
  }
  if (!targets.size) targets.add(core?'core':'unknown');
  return targets;
}

export function swapConflicts(schedule,a,b) {
  const after=d=>schedule.get(d===a?b:d===b?a:d);
  const conflicts=[];
  for (const left of new Set([addDays(a,-1),a,addDays(b,-1),b])) {
    const right=addDays(left,1);
    const x=muscleTargets(after(left)),y=muscleTargets(after(right));
    if (!x.size || !y.size) continue;
    const same=[...x].filter(g=>y.has(g));
    if ([...x,...y].some(g=>g==='unknown' || g==='full body')) same.push('possible overlap');
    if ((x.has('arms') && (y.has('push') || y.has('pull'))) ||
        (y.has('arms') && (x.has('push') || x.has('pull')))) same.push('arms');
    if (same.length) conflicts.push(weekdays[weekday(left)]+' and '+weekdays[weekday(right)]+' ('+same.join(', ')+')');
  }
  return conflicts;
}

export function dayRequest(input,ctx) {
  if (!ctx.workout || soreness(input) || injuryLanguage(input) || !/\b(swap|switch|exchange|trade|move|flip|shuffle|reschedule)\b/i.test(input) ||
      /\b(pain\w*|sore\w*|injur\w*|hurt\w*|exercise|sets?|reps?|instead of)\b/i.test(input)) return null;
  const tokens=input.toLowerCase().replace(/days\b/g,'day').match(/\b(?:today|tomorrow|mon(?:day)?|tue(?:sday|s)?|wed(?:nesday)?|thu(?:rsday|rs)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|\d{4}-\d\d-\d\d)\b/g) || [];
  if (!tokens.length && !/\b(?:days?|(?:whole|full|entire) workout)\b/i.test(input)) return null;
  if (tokens.length===1 && !/\b(?:day|days|workouts?|session|training|rest)\b/i.test(input) && !/^(?:please )?(?:swap|switch|move|trade) (?:to |with )?(?:today|tomorrow|[a-z]+day)\b/i.test(input)) return null;
  if (tokens.length>2 || /\b(next|last|previous)\s+(week|mon|tue|wed|thu|fri|sat|sun)/i.test(input)) return {ambiguous:true};
  const dates=tokens.map(t=>{
    if (t==='today') return ctx.today;
    if (t==='tomorrow') return addDays(ctx.today,1);
    if (/^\d/.test(t)) return t;
    const index=weekdays.findIndex(d=>d.toLowerCase().startsWith(t.slice(0,3)));
    return addDays(ctx.today,(index-weekday(ctx.today)+7)%7);
  });
  if (dates.length===2) return {source:dates[0],target:dates[1]};
  const selected=ctx.workout.date;
  return {source:selected,target:dates[0]===selected?undefined:dates[0]};
}

export async function inspectSwap(planId,a,b,cache=new Map()) {
  for (const date of [a,b,addDays(a,-1),addDays(a,1),addDays(b,-1),addDays(b,1)]) {
    if (!cache.has(date)) cache.set(date,await getWorkoutForDate(date,planId));
  }
  const source=cache.get(a),target=cache.get(b);
  if (a===b || started(source) || started(target) || (source.is_rest_day && target.is_rest_day)) return null;
  return {source,target,conflicts:swapConflicts(cache,a,b)};
}

export async function dayOptions(ctx,request,cache=new Map()) {
  const {source,target}=request;
  const options=[];
  if (request.ambiguous) return {options,message:'Which two dates should I swap? Use YYYY-MM-DD for both.'};
  const available=date=>date>=ctx.today && ctx.fullPlanContext.some(d=>d.date===date && !d.is_completed);
  if (!available(source) || (target && (!available(target) || source===target)))
    return {options,message:'Choose two different unfinished dates in this plan.'};
  if (source===ctx.workout.date && started(ctx.workout))
    return {options,message:'You’ve already logged work on '+dayLabel(source)+'. I left both the workout and your log in place.'};
  const dates=ctx.fullPlanContext.filter(d=>available(d.date) && d.date!==source && d.date!==target &&
    d.date>=addDays(source,-7) && d.date<=addDays(source,7)).sort((a,b)=>a.is_rest_day-b.is_rest_day ||
      Math.abs(Date.parse(a.date)-Date.parse(source))-Math.abs(Date.parse(b.date)-Date.parse(source))).map(d=>d.date);
  if (target) dates.unshift(target);
  let reason='';
  for (const date of dates) {
    const pair=await inspectSwap(ctx.workout.plan_id,source,date,cache);
    if (!pair || pair.conflicts.length) {
      if (date===target) reason=pair ? 'That swap would repeat training targets on '+pair.conflicts.join(' and ')+'. ' :
        'That pair includes logged work or two rest days. ';
      continue;
    }
    options.push({recommended:!options.length,action:{type:'swapDay',date1:source,date2:date}});
    if (options.length===3) break;
  }
  return {options,message:reason+(options.length?'Here’s how the schedule would look after each swap.':
    'I couldn’t find a clear swap within a week of '+dayLabel(source)+'. Your plan is unchanged.')};
}

export async function recoveryChoices(ctx,input,cache=new Map()) {
  const day=ctx.workout;
  if (!soreness(input) || started(day) || day.is_rest_day || day.date<ctx.today) return [];
  const upper=/\b(?:upper[ -]body|arms?|shoulders?|chest|bench|back|elbows?)\b/i.test(input);
  const lower=/legs?|quads?|shin|calves|hamstrings?|glutes?|lower body/i.test(input);
  const options=[];
  const candidates=ctx.fullPlanContext.filter(d=>d.date>day.date && d.date<=addDays(day.date,7) && !d.is_completed);
  for (const d of candidates.sort((a,b)=>Number(b.is_rest_day)-Number(a.is_rest_day))) {
    if (options.some(o=>o.rest===!!d.is_rest_day)) continue;
    if (!d.is_rest_day && (!lower || upper || ctx.injuries?.some(i=>i.severity==='severe'))) continue;
    const pair=await inspectSwap(day.plan_id,day.date,d.date,cache);
    if (!pair || pair.conflicts.length) continue;
    const target=pair.target;
    if (!target.is_rest_day) {
      const work=target.blocks.filter(b=>!/warm|cool/i.test(b.name));
      const rows=work.flatMap(b=>b.exercises);
      if (!rows.length || work.some(b=>b.is_amrap || b.has_gps) || muscleTargets(target).has('legs') ||
          !rows.every(e=>/^(back|chest|shoulders|arms|biceps|triceps|core|abs|lats)$/i.test(e.muscle_group) &&
            !/deadlift|squat|lunge|jump|clean|snatch|carry|thruster|swing|run/i.test(e.name))) continue;
    }
    options.push({rest:!!target.is_rest_day,recommended:!!target.is_rest_day,
      action:{type:'swapDay',date1:day.date,date2:d.date}});
    if (options.length===2) break;
  }
  return options;
}
