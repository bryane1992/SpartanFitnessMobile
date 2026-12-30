import {trainingCatalog} from './trainingCatalog';
import {compatibleSwap,scaledDose} from './exerciseOptions';
import {conditioningMode} from './conditioning';
import {replaceSession} from './coachTools';
import {previewChanges} from './sessionEngine';
import {decisionRecord} from './coachDiagnostics';
import * as data from '../data/database';

import {upcomingLoads, soreness, started} from './coachFollowup';
import {inspectSwap, inspectMoveAndRest, dayLabel} from './daySwaps';

const rowCommands = ['swap','adjustWeight','adjustReps','addNote','removeExercise'];
const dateCommands = ['swapWodOnDate','removeWodOnDate','clearStrengthOnDate','clearWarmupOnDate'];
const positive = (v, max) => /^\d+(?:\.\d+)?$/.test(String(v)) && Number(v)>0 && Number(v)<=max;
const text = v => typeof v === 'string' && v.trim().length > 0 && v.length <= 300;

export function validAction(a, ctx) {
  if (!a || typeof a.type !== 'string') return false;
  if (ctx.injuries?.length && ['swap','replaceSession','swapWod','swapWodOnDate','swapDay','adjustWeight','adjustReps'].includes(a.type)) return false;
  if (ctx.profile && a.newWodId && conditioningMode(ctx.profile)==='off') return false;
  const blocks = ctx.workout?.blocks || [];
  const row = blocks.flatMap(b=>b.exercises || []).find(e=>e.id===Number(a.planExerciseId) && !e.is_completed);
  const block = blocks.find(b=>b.id===Number(a.planBlockId));
  if (rowCommands.includes(a.type) && (!row || row.actual_reps!=null || row.actual_weight!=null)) return false;
  const owner=row && blocks.find(b=>b.exercises?.includes(row));
  if (owner && a.type!=='addNote' && (owner.is_amrap || owner.has_gps)) return false;
  // The recovery label describes a complete, validated 10-minute routine.
  if (ctx.workout?.focus==='mobility' && owner && a.type!=='addNote') return false;
  if (blocks.some(b=>/^(BENCHMARK|RETEST)\b/i.test(b.name)) &&
      !['swapDay','restToday','moveAndRest','addNote','flagInjury','clearInjuries'].includes(a.type)) return false;
  const day = date => ctx.fullPlanContext?.some(d=>d.date===date && !d.is_completed && date>=ctx.today);
  if (dateCommands.includes(a.type) && !day(a.date)) return false;
  const wod = ctx.availableWods?.some(w=>w.id===a.newWodId);
  switch (a.type) {
    case 'nextLoad': case 'capLoads': {
      const t=ctx.loadTarget;
      return !!t?.loads?.length && t.loads[0].date>ctx.workout.date &&
        positive(t.weight,ctx.weightCaps?.[t.exerciseId] || 1000) && t.weight<parseFloat(t.loads[0].weight);
    }
    case 'swap': {
      const from=trainingCatalog[row.exercise_id],to=trainingCatalog[a.newExerciseId];
      if (a.dose && ctx.profile && JSON.stringify(a.dose)!==JSON.stringify(scaledDose(row,a.newExerciseId,ctx.profile))) return false;
      return !row.logged_sets && !row.has_user_note && !row.has_effort && compatibleSwap(from,to) && row.exercise_id!==a.newExerciseId &&
        !blocks.some(b=>b.exercises?.some(e=>e.exercise_id===to.id)) &&
        !!ctx.alternatives?.[row.id]?.some(e=>e.id===a.newExerciseId);
    }
    case 'adjustWeight': {
      const pounds=parseFloat(row.weight);
      return pounds>0 && positive(a.newWeight,ctx.weightCaps?.[row.exercise_id] || 1000) &&
        Number(a.newWeight)>=pounds*0.5 && Number(a.newWeight)<=pounds+Math.min(5,pounds*0.1);
    }
    case 'adjustReps': return /^\d+$/.test(row.reps) && positive(a.newSets,Math.min(6,parseInt(row.sets)+1)) &&
      positive(a.newReps,Math.min(30,parseInt(row.reps)+2)) && Number.isInteger(+a.newSets) && Number.isInteger(+a.newReps) &&
      a.newSets*a.newReps<=Math.ceil(parseInt(row.sets)*parseInt(row.reps)*1.15);
    case 'addNote': return text(a.note);
    case 'removeExercise': return !row.logged_sets && !row.has_user_note && !row.has_effort;
    case 'swapWod': return !!block?.is_amrap && !!wod;
    case 'swapWodOnDate': return !!wod;
    case 'replaceSession': {
      const candidate=ctx.program?.candidates?.find(c=>c.id===a.candidateId);
      if (!candidate || started(ctx.workout) || ctx.workout.date<ctx.today) return false;
      return !ctx.workout.is_rest_day || (candidate.kind==='mobility' && ctx.program.request?.kind==='mobility' &&
        Array.isArray(ctx.program.restBlocks));
    }
    case 'moveAndRest':
    case 'restToday': return ctx.offerRest===true && ctx.workout?.date===ctx.today &&
      a.dayId===ctx.workout.id && !ctx.workout.is_rest_day && !started(ctx.workout) &&
      (a.type==='restToday' || (ctx.moveTarget && a.date1===ctx.today && a.date2===ctx.moveTarget.date && day(a.date2)));
    case 'swapDay': return a.date1!==a.date2 && day(a.date1) && day(a.date2);
    case 'clearStrengthOnDate': case 'clearWarmupOnDate': case 'removeWodOnDate': return true;
    case 'flagInjury': return text(a.bodyPart) && ['mild','moderate','severe',undefined].includes(a.severity);
    case 'clearInjuries': return !!ctx.injuries?.length;
    case 'resetExerciseWeights': return ctx.allowedIds?.includes(a.exerciseId) && positive(a.baseWeight,ctx.weightCaps?.[a.exerciseId] || 500);
    default: return false;
  }
}

export function describe(a,ctx) {
  const row=ctx.workout?.blocks?.flatMap(b=>b.exercises||[]).find(e=>e.id===+a.planExerciseId);
  const name=row?.name || a.exerciseId?.replace(/_/g,' ') || '';
  const wod=ctx.availableWods?.find(w=>w.id===a.newWodId)?.name;
  const date=a.date ? ' on '+a.date : '';
  const target=ctx.loadTarget;
  switch(a.type) {
    case 'nextLoad': return target.name+' · '+target.weight+' lb on '+target.loads[0].date+' only';
    case 'capLoads': return 'Cap upcoming '+target.name+' at '+target.weight+' lb through '+target.loads[target.loads.length-1].date+' (keep lighter days)';
    case 'swap': return 'Replace '+name+' with '+ctx.alternatives[row.id].find(e=>e.id===a.newExerciseId).name+
      (a.dose?' · '+a.dose.sets.replace('x',' × ')+(trainingCatalog[a.newExerciseId].progressionModel==='load'?' · Choose load':''):'');
    case 'adjustWeight': return 'Scale unfinished '+name+' from '+row.weight+' to '+a.newWeight+' lb and adjust future loads';
    case 'adjustReps': return name+' · '+a.newSets+' × '+a.newReps;
    case 'addNote': return name+' · '+a.note;
    case 'removeExercise': return 'Skip '+name;
    case 'swapWod': case 'swapWodOnDate': return 'Choose '+wod+date;
    case 'replaceSession': {
      const candidate=ctx.program.candidates.find(c=>c.id===a.candidateId);
      if (candidate.kind==='mobility' && ctx.workout.is_rest_day)
        return candidate.title+' · '+candidate.minutes+' min\nAdd to Workout';
      if (candidate.kind==='mobility') return 'Active recovery · '+candidate.minutes+' min\n'+candidate.title+' instead of '+ctx.workout.title;
      return candidate.title+' · '+candidate.minutes+' min · replaces '+ctx.workout.title+' on '+dayLabel(ctx.workout.date);
    }
    case 'moveAndRest': return dayLabel(a.date1)+' → '+ctx.moveTarget.title+'\n'+dayLabel(a.date2)+' → REST DAY\nSkip '+ctx.workout.title+' this week';
    case 'restToday': return 'Full rest · No exercises\nSkip '+ctx.workout.title+' today. Other days stay the same.';
    case 'swapDay': {
      const title=date=>ctx.swapTargets?.[date]?.title || ctx.fullPlanContext.find(d=>d.date===date)?.title || 'Workout';
      const rest=ctx.swapTargets?.[a.date2]?.is_rest_day ? 'Move rest day · No exercises\n' : '';
      return rest+dayLabel(a.date1)+' → '+title(a.date2)+'\n'+dayLabel(a.date2)+' → '+title(a.date1);
    }
    case 'clearStrengthOnDate': return 'Remove strength exercises'+date;
    case 'clearWarmupOnDate': return 'Clear warmup'+date;
    case 'removeWodOnDate': return 'Remove conditioning'+date;
    case 'flagInjury': return 'Record '+a.bodyPart+' injury';
    case 'clearInjuries': return 'Mark all injuries recovered';
    case 'resetExerciseWeights': return 'Reset all unfinished '+name+' to '+a.baseWeight+' lb';
  }
}

export function coachChoices(response,ctx,request,allowFallback=true) {
  if (ctx.workout?.date < ctx.today) return [];
  const options=[];
  const injury=soreness(request) || /hurt|pain|sore|injur|strain|ache|tweak|swollen/i.test(request);
  function add(actions, recommended=false) {
    if (!Array.isArray(actions) || !actions.length || actions.length>12 || !actions.every(a=>validAction(a,ctx))) return;
    if (ctx.workout?.is_completed && !ctx.loadTarget && actions.some(a=>a.type!=='swapDay')) return;
    if (actions.length>1 && actions.some(a=>['swapDay','restToday','moveAndRest','replaceSession'].includes(a.type))) return;
    if (ctx.loadTarget && actions.some(a=>!['nextLoad','capLoads'].includes(a.type))) return;
    if (injury && actions.some(a=>!(a.type==='swapDay' && ctx.recoveryDates?.includes(a.date2)) &&
      !['restToday','moveAndRest','replaceSession','flagInjury','removeExercise','swap','adjustReps','adjustWeight'].includes(a.type))) return;
    const label=actions.map(a=>describe(a,ctx)).join(' · ');
    const session=actions[0].type==='replaceSession' && ctx.program.candidates.find(c=>c.id===actions[0].candidateId);
    if (!options.some(o=>o.label===label)) options.push({label,actions,recommended:!!recommended,
      ...(session ? {description:previewChanges(session)} : {})});
  }
  for (const o of response.options || []) if(o) add(o.actions || [o.action], o.recommended);
  add(response.actions);
  const wantsSwap=allowFallback && /swap|replace|different|change|switch/i.test(request);
  if (!injury && !ctx.loadTarget && wantsSwap && options.length<2 && !options.some(o=>o.actions.some(a=>a.type==='swapDay'))) {
    const blocks=ctx.workout?.blocks || [];
    const w=blocks.find(b=>b.is_amrap);
    if (w && ctx.availableWods?.length && /wod|workout|conditioning/i.test(request)) {
      for (const alt of ctx.availableWods || []) {
        if (!w.name.toLowerCase().includes(alt.name.toLowerCase())) add([{type:'swapWod',planBlockId:w.id,newWodId:alt.id}]);
        if(options.length>=3) break;
      }
    } else {
      const rows=blocks.flatMap(b=>b.exercises || []).filter(e=>ctx.alternatives?.[e.id]?.length && !e.is_completed);
      const target=rows.find(e=>request.toLowerCase().includes((e.name || e.exercise_id).toLowerCase())) || rows.find(e=>e.id===+options[0]?.actions[0]?.planExerciseId) || (rows.length===1 ? rows[0] : null);
      if(target) for(const alt of ctx.alternatives[target.id]) add([{type:'swap',planExerciseId:target.id,newExerciseId:alt.id}]);
    }
  }
  if (!injury && wantsSwap && !options.length && /workout|training day/i.test(request)) {
    for (const day of ctx.fullPlanContext || []) {
      if (!day.is_rest_day && day.date>ctx.workout?.date) {
        add([{type:'swapDay',date1:ctx.workout.date,date2:day.date}]);
        if (options.length===3) break;
      }
    }
  }
  if (!options.length) return [];
  const best=options.find(o=>o.recommended)||options[0];
  for (const option of options) option.recommended=option===best;
  const keep=ctx.workout?.is_rest_day && ctx.program?.request?.kind==='mobility' ? 'Keep full rest' : 'Keep my workout';
  return [...options, {label:'Let Charlie decide',description:best.label,actions:best.actions}, {label:keep,actions:[]}];
}

async function apply(a,ctx,db,profile) {
  const id=Number(a.planExerciseId);
  const row=ctx.workout?.blocks?.flatMap(b=>b.exercises||[]).find(e=>e.id===id);
  switch(a.type) {
    case 'nextLoad': case 'capLoads': {
      const t=ctx.loadTarget;
      const loads=await upcomingLoads(ctx.workout,t.exerciseId);
      if (JSON.stringify(loads)!==JSON.stringify(t.loads)) throw new Error('Stale loads');
      for (const r of a.type==='nextLoad'?loads.slice(0,1):loads) {
        if (parseFloat(r.weight)>t.weight) await db.runAsync('UPDATE plan_exercises SET weight=? WHERE id=?',[t.weight+' lb',r.id]);
      }
      return true;
    }
    case 'swap': return data.swapExercise(id,a.newExerciseId,row.exercise_id,ctx.workout,ctx.swapRestrictions,a.dose);
    case 'adjustWeight': return data.adjustFutureWeights(row.exercise_id,Number(a.newWeight)/parseFloat(row.weight),ctx.workout.date,ctx.workout.plan_id,ctx.weightCaps?.[row.exercise_id]);
    case 'adjustReps': return db.runAsync('UPDATE plan_exercises SET sets=?, reps=? WHERE id=?',[a.newSets+'x'+a.newReps,String(a.newReps),id]);
    case 'addNote': return db.runAsync('UPDATE plan_exercises SET notes=? WHERE id=?',[a.note,id]);
    case 'removeExercise': return db.runAsync("UPDATE plan_exercises SET actual_reps='SKIP' WHERE id=?",[id]);
    case 'swapWod': return data.swapWodBlock(Number(a.planBlockId),a.newWodId);
    case 'swapWodOnDate': return data.swapWodOnDate(a.date,a.newWodId);
    case 'replaceSession': return replaceSession(ctx,a,profile,db);
    case 'moveAndRest':
    case 'restToday': {
      // Preserve the original blocks and exercises for undo. Never mark work complete.
      const result=await db.runAsync(
        "UPDATE plan_days SET is_rest_day=1, title='REST DAY', focus='Recovery' WHERE id=? AND plan_id=? AND date=? AND is_completed=0 AND is_rest_day=0",
        [a.dayId,ctx.workout.plan_id,ctx.today]);
      if (result.changes!==1) return false;
      return a.type==='restToday' || data.swapWorkoutDays(a.date1,a.date2,ctx.workout.plan_id);
    }
    case 'swapDay': return data.swapWorkoutDays(a.date1,a.date2,ctx.workout.plan_id);
    case 'clearStrengthOnDate': return data.clearStrengthOnDate(a.date);
    case 'clearWarmupOnDate': return data.clearWarmupOnDate(a.date);
    case 'removeWodOnDate': return data.removeWodOnDate(a.date,'Active Recovery');
    case 'flagInjury': await data.saveInjury(a.bodyPart,a.severity||'mild',null); return true;
    case 'clearInjuries': return data.clearAllInjuries();
    case 'resetExerciseWeights': return data.resetExerciseWeightsFromBase(a.exerciseId,Number(a.baseWeight),ctx.workout.date,ctx.workout.plan_id);
    default: throw new Error('Unsupported proposal');
  }
}

// Keep only changed rows in the undo receipt. Never overwrite a subsequent athlete edit.
const tables=['plan_days','plan_blocks','plan_exercises','injuries'];
async function snapshot(db) {
  const result={};
  for(const table of tables) {
    const rows=await db.getAllAsync('SELECT * FROM '+table);
    result[table]=new Map(rows.map(row=>[row.id,row]));
  }
  return result;
}
function changes(before,after) {
  const diff=[];
  for(const table of tables) {
    for(const id of new Set([...before[table].keys(),...after[table].keys()])) {
      const old=before[table].get(id), current=after[table].get(id);
      if(JSON.stringify(old)!==JSON.stringify(current)) {
        if(old?.is_completed) throw new Error('Completed workout');
        diff.push({table,id,old,current});
      }
    }
  }
  return diff;
}
// Only the explicit injury review dialog can mark a single flag recovered.
// Neither a model action nor a delegated workout choice can call this path.
export async function recoverReviewedFlag(flag,sessionId) {
  const db=await data.getDatabase();
  let receipt;
  await db.withTransactionAsync(async()=>{
    const old=await db.getFirstAsync('SELECT * FROM injuries WHERE id=? AND is_active=1',[flag.id]);
    if (!old || old.reported_at!==flag.reported_at || old.body_part!==flag.body_part ||
        old.severity!==flag.severity) throw new Error('Injury flag changed');
    await data.recoverInjury(old.id);
    const current=await db.getFirstAsync('SELECT * FROM injuries WHERE id=?',[old.id]);
    if (current?.is_active!==0) throw new Error('Could not confirm injury update');
    const content='Marked '+old.body_part+' recovered. Tap “Recovery workout” to check again. Your schedule is unchanged.';
    receipt={content,diff:[{table:'injuries',id:old.id,old,current}],undoContent:'Restored · '+old.body_part+' injury flag'};
    await data.saveCoachMessage(sessionId,'assistant',content,null);
  });
  return receipt;
}

export async function commitChoice(actions,ctx,sessionId) {
  if(!actions.length || actions.length>12 || !actions.every(a=>validAction(a,ctx))) throw new Error('Invalid proposal');
  if (actions.length>1 && actions.some(a=>['restToday','moveAndRest','replaceSession'].includes(a.type))) throw new Error('Separate rest from other edits');
  const db=await data.getDatabase();
  let receipt;
  await db.withTransactionAsync(async()=>{
    const fresh=await data.getWorkoutForDate(ctx.workout.date,ctx.workout.plan_id);
    if(!fresh || fresh.date < ctx.today || (fresh.is_completed && !actions.every(a=>['nextLoad','capLoads','swapDay'].includes(a.type))) || JSON.stringify(fresh)!==JSON.stringify(ctx.workout)) throw new Error('Stale workout');
    const profile=JSON.parse(await require('../data/accountStorage').default.getItem('userProfile') || '{}');
    const injuries=await data.getActiveInjuries();
    if (!actions.every(a=>validAction(a,{...ctx,profile,injuries}))) throw Error('Stale proposal. Workout preferences or injury flags changed. Ask for a fresh suggestion.');
    const { buildExerciseMenu }=require('./menuBuilder');
    const { detectArchetype,adjustArchetypeForEquipment }=require('./archetypes');
    const ids=new Set(buildExerciseMenu(profile,adjustArchetypeForEquipment(detectArchetype(profile),profile.equipment || [])).map(e=>e.id));
    for (const a of actions) {
      if (a.type==='adjustWeight') {
        const target=fresh.blocks.flatMap(b=>b.exercises).find(e=>e.id===Number(a.planExerciseId));
        const key=target?.category==='dumbbell'?'dumbbells':target?.category;
        const max=Number(profile.equipmentDetails?.[key]?.maxWeight);
        if (max>0 && Number(a.newWeight)>max) throw new Error('Equipment changed');
      }
      if (['nextLoad','capLoads'].includes(a.type)) {
        const row=fresh.blocks.flatMap(b=>b.exercises).find(e=>e.exercise_id===ctx.loadTarget.exerciseId);
        const cap=profile.equipmentDetails?.[row?.category==='dumbbell'?'dumbbells':'barbell']?.maxWeight;
        if (!row || (Number(cap)>0 && ctx.loadTarget.weight>Number(cap))) throw new Error('Equipment changed');
      }
      if ((a.newExerciseId && !ids.has(a.newExerciseId)) || (a.exerciseId && !ids.has(a.exerciseId))) throw new Error('Equipment changed');
    }
    const move=actions.find(a=>a.type==='moveAndRest');
    if (move) {
      const pair=await inspectMoveAndRest(fresh.plan_id,move.date1,move.date2);
      if (!pair || JSON.stringify(pair.target)!==JSON.stringify(ctx.moveTarget)) throw new Error('Stale recovery move');
    }
    for (const date of new Set(actions.flatMap(a=>[a.date,a.date1,a.date2]).filter(Boolean))) {
      if (move || actions.some(a=>a.type==='swapDay')) continue;
      const targets=await db.getAllAsync('SELECT plan_id,is_completed,is_rest_day,focus FROM plan_days WHERE date=?',[date]);
      if (targets.length!==1 || targets[0].plan_id!==fresh.plan_id || targets[0].is_completed ||
        targets[0].is_rest_day || targets[0].focus==='mobility') throw new Error('Stale target');
    }
    for (const action of actions.filter(a=>a.type==='swapDay')) {
      if (actions.length!==1) throw new Error('Separate day swaps from other edits');
      const pair=await inspectSwap(fresh.plan_id,action.date1,action.date2);
      if (!pair || pair.conflicts.length || [pair.source,pair.target].some(day=>
        JSON.stringify(day)!==JSON.stringify(ctx.swapTargets?.[day.date]))) throw new Error('Stale swap');
    }
    const before=await snapshot(db);
    for(const action of actions) {
      if(!await apply(action,ctx,db,profile)) throw new Error('Missing target');
    }
    const diff=changes(before,await snapshot(db));
    if(!diff.length) throw new Error('No change');
    const rest=actions[0].type==='restToday';
    const recovery=actions[0].type==='replaceSession' &&
      ctx.program.candidates.find(c=>c.id===actions[0].candidateId && c.kind==='mobility');
    const content=recovery ? 'Saved · Active recovery on '+dayLabel(fresh.date)+'\n'+recovery.title+' · '+recovery.minutes+' min. Open Workout to begin.'
      : rest ? 'Saved · '+dayLabel(ctx.today)+' is a rest day. No exercises scheduled. Other days are unchanged.'
      : 'Saved · '+actions.map(a=>describe(a,ctx)).join(' · ');
    const diagnostic=decisionRecord('choice','saved',{selected:actions});
    await data.saveCoachMessage(sessionId,'assistant',content,{version:1,diagnostic});
    const swap=actions.find(a=>a.type==='swapDay');
    const undoContent=move
      ? 'Restored · '+dayLabel(move.date1)+' → '+fresh.title+'\n'+dayLabel(move.date2)+' → '+ctx.moveTarget.title
      : swap
      ? 'Restored · '+[swap.date1,swap.date2].map(date=>dayLabel(date)+' → '+ctx.swapTargets[date].title).join('\n')
      : (rest || actions[0].type==='replaceSession') ? 'Restored · '+dayLabel(fresh.date)+' → '+fresh.title
      : 'Undone · '+content.slice(8);
    receipt={diff,content,undoContent,diagnostic};
  });
  return receipt;
}
export async function undoChoice(receipt,sessionId) {
  const db=await data.getDatabase();
  const diagnostic=decisionRecord('choice','undone');
  await db.withTransactionAsync(async()=>{
    for (const {table,current,old} of receipt.diff) {
      if (table==='plan_blocks' && current && old && current.plan_day_id!==old.plan_day_id) {
        const logged=await db.getFirstAsync('SELECT id FROM plan_exercises WHERE plan_block_id=? AND (is_completed=1 OR actual_reps IS NOT NULL OR actual_weight IS NOT NULL) LIMIT 1',[current.id]);
        if (logged) throw new Error('Workout started');
      }
    }
    for(const {table,id,current} of receipt.diff) {
      const row=await db.getFirstAsync('SELECT * FROM '+table+' WHERE id=?',[id]);
      if(JSON.stringify(row||null)!==JSON.stringify(current||null)) throw new Error('Subsequent edit');
      if (table==='plan_exercises' && current &&
          await db.getFirstAsync('SELECT 1 FROM session_rpe WHERE plan_exercise_id=? LIMIT 1',[id]))
        throw new Error('Workout started');
    }
    for(const {table,id,old} of [...receipt.diff].reverse()) {
      if(!old) await db.runAsync('DELETE FROM '+table+' WHERE id=?',[id]);
    }
    for(const {table,id,old,current} of receipt.diff) {
      if(!old) continue;
      const cols=Object.keys(old);
      if(!current) await db.runAsync('INSERT INTO '+table+' ('+cols.join(',')+') VALUES ('+cols.map(()=>'?').join(',')+')',Object.values(old));
      else await db.runAsync('UPDATE '+table+' SET '+cols.map(k=>k+'=?').join(',')+' WHERE id=?',[...Object.values(old),id]);
    }
    await data.saveCoachMessage(sessionId,'assistant',receipt.undoContent,{version:1,diagnostic});
  });
  return diagnostic;
}
