import {getWorkoutForDate} from '../data/database';
import {addDays,weekday} from './planDates';
import {started, soreness, injuryLanguage} from './coachFollowup';

const weekdays=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
export const dayLabel=date=>weekdays[weekday(date)]+', '+months[Number(date.slice(5,7))-1]+' '+Number(date.slice(8,10));

// Compare training targets, excluding warmups, cooldowns and incidental core work.
export function muscleTargets(day) {
  const targets=new Set();
  if (!day || day.is_rest_day || day.focus==='mobility') return targets;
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
      if (/squat|deadlift|lunge|(?:^|_)run(?:_|$)|jog|jump|thruster|wall_ball|swing|bike|burpee|step_up|leg_press|rowing_machine|double_under/.test(id)) targets.add('legs');
      if (/push_up|press|burpee|thruster/.test(id) && !/leg_press/.test(id)) targets.add('push');
      if (/pull_up|chin_up|(?:^|_)row/.test(id)) targets.add('pull');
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

// A curl finisher on push day shouldn't turn that session into a second pull day.
// Keep WODs and runs in the check. For an accessories-only day, use the entire session.
function primaryTargets(day) {
  if (!day || day.is_rest_day) return new Set();
  const main=day.blocks.filter(b=>!/warm|cool/i.test(b.name) &&
    (b.has_gps || b.is_amrap || (b.exercises.length && !/^(?:accessories|core(?: finisher)?)$/i.test(b.name))));
  return muscleTargets(main.length ? {...day,blocks:main} : day);
}

export function swapConflicts(schedule,a,b) {
  const after=d=>schedule.get(d===a?b:d===b?a:d);
  const conflicts=[];
  for (const left of new Set([addDays(a,-1),a,addDays(b,-1),b])) {
    const right=addDays(left,1);
    const x=primaryTargets(after(left)),y=primaryTargets(after(right));
    if (!x.size || !y.size) continue;
    const same=[...x].filter(g=>y.has(g));
    if ([...x,...y].some(g=>g==='unknown' || g==='full body')) same.push('possible overlap');
    if ((x.has('arms') && (y.has('push') || y.has('pull'))) ||
        (y.has('arms') && (x.has('push') || x.has('pull')))) same.push('arms');
    if (same.length) conflicts.push({left,right,groups:[...new Set(same)]});
  }
  return conflicts;
}

export function dayRequest(input,ctx) {
  if (!ctx.workout || soreness(input) || injuryLanguage(input) || !/\b(swap|switch|exchange|trade|move|flip|shuffle|reschedule)\b/i.test(input) ||
      /\b(pain\w*|sore\w*|injur\w*|hurt\w*|exercise|sets?|reps?|instead of)\b/i.test(input)) return null;
  const tokens=input.toLowerCase().replace(/days\b/g,'day').match(/\b(?:today|tomorrow|mon(?:day)?|tue(?:sday|s)?|wed(?:nesday)?|thu(?:rsday|rs)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|\d{4}-\d\d-\d\d)\b/g) || [];
  if (tokens.every(t=>t==='today') && /\b(?:for|to|into|with) (?:an? )?(?:easy |light |short |\d+[ -]minute )*wod\b/i.test(input)) return null;
  if (!tokens.length && !/\b(?:days?|(?:whole|full|entire) workout)\b/i.test(input)) return null;
  if (tokens.length===1 && !/\b(?:day|days|workouts?|session|training|rest|pull|pool|push)\b/i.test(input) && !/^(?:please )?(?:swap|switch|move|trade) (?:to |with )?(?:today|tomorrow|[a-z]+day)\b/i.test(input)) return null;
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

// Combine consecutive pairs per muscle group, without spanning a rest day.
function conflictSummary(conflicts) {
  const names={legs:'Legs',pull:'Pulling',push:'Pushing',arms:'Arms',core:'Core'};
  const runs=[];
  const current=new Map();
  for (const {left,right,groups} of [...conflicts].sort((a,b)=>a.left.localeCompare(b.left))) {
    const labels=groups.map(g=>names[g]).filter(Boolean);
    for (const label of new Set(labels.length ? labels : ['Possible overlap'])) {
      const previous=current.get(label);
      if (previous?.end===left) {
        previous.end=right;
        previous.count++;
      } else {
        const run={label,start:left,end:right,count:2};
        runs.push(run);
        current.set(label,run);
      }
    }
  }
  return runs.sort((a,b)=>b.count-a.count).map(({label,start,end,count})=>
    '• '+label+' · '+weekdays[weekday(start)]+(count===2 ? ' and ' : ' through ')+weekdays[weekday(end)]+
    (count>2 ? ' ('+count+' days in a row)' : '')).join('\n');
}

function blockedReason(source,date,pair,cache) {
  const day=cache.get(source),other=cache.get(date);
  if (!day || !other) return 'I don’t have workouts for both dates.';
  if (started(day) || started(other)) {
    const locked=started(day)?day:other;
    return dayLabel(locked.date)+' already has logged work. I won’t move it.';
  }
  if (day.is_rest_day && other.is_rest_day) return 'Both days are already rest days.';
  if (!pair?.conflicts.length) return '';
  return 'I’d avoid swapping '+day.title+' and '+other.title+'.\nBack-to-back training would overlap.\n'+conflictSummary(pair.conflicts);
}

export async function dayOptions(ctx,request,cache=new Map()) {
  const {source,target}=request;
  const options=[];
  if (request.ambiguous) return {options,message:'Which two dates should I swap? Use YYYY-MM-DD for both.'};
  const available=date=>date>=ctx.today && ctx.fullPlanContext.some(d=>d.date===date && !d.is_completed);
  if (!available(source) || (target && (!available(target) || source===target)))
    return {options,message:source===target ? 'Those are the same day. Choose two different dates.' :
      dayLabel(!available(source)?source:target)+' is past, completed or outside this plan. Choose an upcoming, unstarted session.'};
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
      if (date===target || !reason) reason=blockedReason(source,date,pair,cache)+'\n\n';
      continue;
    }
    options.push({recommended:!options.length,action:{type:'swapDay',date1:source,date2:date}});
    if (options.length===3) break;
  }
  if (options.length) return {options,message:(target?reason:'')+'Here’s how the schedule would look after each swap.'};
  return {options,message:(reason || 'There isn’t another unfinished day in this plan within seven days.\n\n')+
    'Your schedule is unchanged. For a lighter option, tap “Recovery workout.”'};
}

// Check the actual contents of a candidate, including its conditioning and accessories.
// A session named "Pull" may still include lower-body work.
function recoveryBlocker(target,input,injuries) {
  if (target.is_rest_day) return '';
  const upper=typeof input==='object' ? input.upper : /\b(?:upper[ -]body|arms?|shoulders?|chest|bench|back(?![ -]to[ -]back| squat)|elbows?)\b/i.test(input);
  const lower=typeof input==='object' ? input.legs : /\b(?:legs?|quads?|shins?|calves|hamstrings?|glutes?|lower[ -]body)\b/i.test(input);
  if (upper) return 'You mentioned upper-body soreness, so I’d avoid bringing '+target.title+' forward.';
  if (injuries?.some(i=>i.severity==='severe')) return 'There’s an active injury on your profile, so I’d avoid adding training today.';
  if (!lower) return 'I don’t know which muscles are tired, so I’d avoid bringing another workout forward.';
  const work=target.blocks.filter(b=>!/warm|cool/i.test(b.name));
  const rows=work.flatMap(b=>b.exercises);
  const leg=rows.find(e=>muscleTargets({blocks:[{name:'Work',exercises:[e]}]}).has('legs') ||
    /deadlift|squat|lunge|jump|clean|snatch|carry|thruster|swing|\brun\b/i.test(e.name));
  if (leg || work.some(b=>b.has_gps || /run/i.test(b.type)))
    return target.title+' includes '+(leg?.name || 'running')+', so moving it to today would still work your legs.';
  if (!rows.length || work.some(b=>!b.exercises.length) || !rows.every(e=>/^(back|chest|shoulders|arms|biceps|triceps|core|abs|lats)$/i.test(e.muscle_group)))
    return 'I can’t verify that every block of '+target.title+' avoids leg work.';
  return '';
}

// Check the alternative separately: bring tomorrow forward and rest tomorrow.
// It is never an ordinary swap and must be explicitly selected.
export async function inspectMoveAndRest(planId,source,target,cache=new Map()) {
  if (target!==addDays(source,1)) return null;
  const pair=await inspectSwap(planId,source,target,cache);
  if (!pair || pair.source.is_rest_day || pair.target.is_rest_day || !pair.conflicts.length) return null;
  const adjusted=new Map(cache);
  adjusted.set(source,{...pair.source,is_rest_day:1});
  return swapConflicts(adjusted,source,target).length ? null : pair;
}

export async function recoveryOptions(ctx,input,cache=new Map(),requested) {
  const day=ctx.workout;
  const options=[];
  const fatigued=typeof input==='string' ? soreness(input) : input?.type==='fatigue';
  if (!fatigued || started(day) || day.is_rest_day || day.date<ctx.today) return {options};
  if (!ctx.fullPlanContext?.length) return {options,reason:'I can’t see the upcoming schedule to verify a swap.'};
  const candidates=ctx.fullPlanContext.filter(d=>d.date>day.date && d.date<=addDays(day.date,7));
  // Explain the exact date first, even if another day would make a better choice.
  const first=requested || candidates[0]?.date;
  const ordered=candidates.sort((a,b)=>Number(b.date===first)-Number(a.date===first) ||
    Number(b.is_rest_day)-Number(a.is_rest_day));
  let move;
  let reason=requested && !ordered.some(d=>d.date===requested)
    ? 'I can only check the next seven days of this plan for a recovery swap.' : '';
  for (const d of ordered) {
    if (options.some(o=>o.rest===!!d.is_rest_day)) continue;
    const pair=await inspectSwap(day.plan_id,day.date,d.date,cache);
    const body=pair && recoveryBlocker(pair.target,input,ctx.injuries);
    const blocker=body || blockedReason(day.date,d.date,pair,cache);
    if (blocker) {
      if (d.date===first) {
        reason=blocker;
        if (day.date===ctx.today && pair?.conflicts.length && !body &&
            await inspectMoveAndRest(day.plan_id,day.date,d.date,cache)) {
          move={type:'moveAndRest',dayId:day.id,date1:day.date,date2:d.date};
        }
      }
      continue;
    }
    options.push({rest:!!pair.target.is_rest_day,recommended:!!pair.target.is_rest_day,
      action:{type:'swapDay',date1:day.date,date2:d.date}});
    if (d.date===requested || options.length===2) break;
  }
  options.sort((a,b)=>Number(b.rest)-Number(a.rest));
  return {options,move:!options.length ? move : undefined,reason:requested || !options.length ? reason : ''};
}

export async function recoveryChoices(ctx,input,cache) {
  return (await recoveryOptions(ctx,input,cache)).options;
}
