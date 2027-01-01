import {addDays,localDay} from '../core/planDates';
import {recommendations,pounds,deload,stepFor,setSummary,repRecommendation} from '../core/loadFeedback';
import {getDatabase} from './database';
import AsyncStorage,{activeAccount} from './accountStorage';

const blocks=['MAIN LIFTS','STRENGTH','ACCESSORIES','ARM BLASTER'];
const query='SELECT e.*,b.name AS block,b.is_amrap,b.has_gps,d.plan_id,d.date,d.title,d.is_rest_day,'+
  'd.is_completed AS day_done,d.week_number,x.category,x.name AS exercise_name '+
  'FROM plan_exercises e JOIN plan_blocks b ON b.id=e.plan_block_id '+
  'JOIN plan_days d ON d.id=b.plan_day_id JOIN exercises x ON e.exercise_id=x.id ';
const byReps=r=>r.weight==='BW' && /^(wall_push_ups|incline_push_ups|knee_push_ups|push_ups|air_squats|supported_squat|glute_bridge|pull_ups|chin_ups)$/.test(r.exercise_id);
const eligible=r=>blocks.includes(r.block) && !r.is_amrap && !r.has_gps && !r.is_rest_day &&
  (byReps(r) || ['barbell','dumbbell','machine','cable'].includes(r.category) && pounds(r.weight)>0) && /^\d+$/.test(r.reps);
const queue=new WeakMap();

export async function waitForTrainingLog() {
  const account=activeAccount();
  await queue.get(account);
  if (account!==activeAccount()) throw Error('Account changed');
}

export async function finishLoggedSets(dayId,planId,adaptive) {
  const account=activeAccount();
  // An input can blur in the same event cycle as Complete Workout.
  await queue.get(account);
  if (account!==activeAccount()) throw Error('Account changed');
  const db=await getDatabase();
  if (!await db.getFirstAsync('SELECT id FROM plan_days WHERE id=? AND plan_id=?',[dayId,planId]))
    throw Error('Workout changed');
  const rows=await db.getAllAsync(query+
    "WHERE d.id=? AND d.plan_id=? AND d.is_rest_day=0 AND e.is_completed=0 AND e.logged_sets IS NOT NULL "+
    "AND COALESCE(e.actual_reps,'') NOT IN ('','SKIP')",[dayId,planId]);
  const feedback=[];
  for (const row of rows) {
    if (account!==activeAccount()) throw Error('Account changed');
    const result=await saveTrainingLog(row.id,{done:true,planId},adaptive);
    if (result?.feedback) feedback.push(result.feedback);
  }
  if (account!==activeAccount()) throw Error('Account changed');
  return feedback;
}

async function adapt(db,source,profile) {
  if (!eligible(source) || deload(source)) return null;
  const history=(await db.getAllAsync(query+
    'WHERE d.plan_id=? AND e.exercise_id=? AND e.is_completed=1 AND d.date>=? ORDER BY d.date DESC, e.id DESC',
    [source.plan_id,source.exercise_id,addDays(source.date,-42)])).filter(eligible);
  const repsOnly=byReps(source);
  const comparable=history.filter(r=>byReps(r)===repsOnly);
  const decision=repsOnly?repRecommendation(comparable):recommendations(comparable).get(source.exercise_id);
  const future=await db.getAllAsync(query+
    'WHERE d.plan_id=? AND e.exercise_id=? AND d.date>? AND d.date>=? AND e.is_completed=0 AND d.is_completed=0 '+
    'AND e.actual_weight IS NULL AND e.actual_reps IS NULL AND e.logged_sets IS NULL ORDER BY d.date,e.id',
    [source.plan_id,source.exercise_id,decision?.date>source.date ? decision.date : source.date,localDay()]);
  const gear=source.category==='dumbbell'?'dumbbells':source.category;
  const cap=parseFloat(profile?.equipmentDetails?.[gear]?.maxWeight) || Infinity;
  let first=null;
  for (const row of future) {
    if (!eligible(row) || row.swapped_from || repsOnly!==byReps(row)) continue;
    if (repsOnly) {
      if (row.adaptive_reps && row.reps!==row.adaptive_reps || !/^\d+x\d+$/.test(row.sets)) continue;
      const base=row.planned_reps || row.reps;
      const reps=String(decision ? deload(row) ? Math.min(Number(base),decision.next) : decision.next : base);
      if (decision && !first && !deload(row)) first={name:source.exercise_name,reps,date:row.date,reason:decision.reason};
      if (row.reps!==reps) await db.runAsync('UPDATE plan_exercises SET reps=?,sets=?,planned_reps=?,adaptive_reps=? WHERE id=?',
        [reps,parseInt(row.sets)+'x'+reps,decision?base:null,decision?reps:null,row.id]);
      continue;
    }
    // A coach edit after an adaptive update takes precedence.
    if (row.adaptive_weight && row.weight!==row.adaptive_weight) continue;
    const original=row.planned_weight || row.weight;
    const initial=pounds(original);
    if (!(initial>0)) continue;
    let desired=initial;
    if (decision) {
      const next=Math.min(decision.next,cap);
      const step=stepFor(next);
      if (deload(row)) desired=Math.min(initial,Math.max(step,Math.floor(.8*next/step)*step),next);
      else if (Number(row.reps)>decision.target) desired=Math.min(initial,next);
      else {
        // Once a step has actually been completed, its load becomes the new
        // baseline. Keeping the first generated week as a permanent ceiling
        // would stall every ongoing block after a single earned increase.
        const earned=Math.min(decision.base,pounds(row.adaptive_weight)||initial);
        desired=Math.min(next,Math.max(initial,earned)+step);
      }
      if (!first && !deload(row)) first={name:source.exercise_name,weight:desired+' lb',date:row.date,reason:decision.reason};
    }
    const weight=desired===initial ? original : desired+' lb';
    if (weight===row.weight) continue;
    await db.runAsync('UPDATE plan_exercises SET weight=?,planned_weight=?,adaptive_weight=? WHERE id=?',
      [weight,decision?original:null,decision?weight:null,row.id]);
  }
  if (!repsOnly && source.is_completed && source.actual_reps && decision?.id!==source.id && !history.some(r=>r.date>source.date))
    return {name:source.exercise_name,reason:'Check the logged reps and weight. This entry was not used.'};
  return first;
}

// Finish each blur/toggle in order, including when two inputs end editing in the
// same render. Read the last committed row inside the transaction, never stale props.
export function saveTrainingLog(id,change,adaptive) {
  const account=activeAccount();
  const task=async()=>{
    if (account!==activeAccount()) throw Error('Account changed');
    const db=await getDatabase();
    let profile=null;
    if (adaptive) {
      try { profile=JSON.parse(await AsyncStorage.getItem('userProfile') || '{}'); }
      catch { /* A broken preference should never lose the workout log. */ }
    }
    if (account!==activeAccount()) throw Error('Account changed');
    let result;
    await db.withTransactionAsync(async()=>{
      const row=await db.getFirstAsync(query+'WHERE e.id=?',[id]);
      // A stale blur has nothing to write. Resolve it as an ignored edit so it
      // cannot poison the next completion. Real storage errors still reject.
      if (!row || (change.expected && row.exercise_id!==change.expected) || (change.planId && change.planId!==row.plan_id)) return;
      const wasDone=!!row.is_completed;
      if (change.sets) {
        const summary=setSummary(change.sets);
        row.actual_reps=summary.reps;
        row.actual_weight=summary.weight;
        row.logged_sets=summary.logged;
      } else if ('reps' in change) {
        row.actual_reps=change.reps;
        row.actual_weight=change.weight;
        row.logged_sets=null;
      }
      if ('notes' in change) {
        row.notes=change.notes;
        row.has_user_note=Number(!!row.notes?.trim());
      }
      if ('done' in change) row.is_completed=Number(change.done);
      if (row.is_completed && !row.logged_sets && !row.actual_weight && !row.actual_reps && pounds(row.weight)>0)
        row.actual_weight=row.weight;
      await db.runAsync('UPDATE plan_exercises SET is_completed=?,actual_reps=?,actual_weight=?,logged_sets=?,notes=?,has_user_note=? WHERE id=?',
        [row.is_completed,row.actual_reps,row.actual_weight,row.logged_sets,row.notes,row.has_user_note || 0,id]);
      const shouldAdapt=profile && (wasDone || row.is_completed) && ('done' in change || change.sets || 'reps' in change);
      result={row,feedback:shouldAdapt ? await adapt(db,row,profile) : null};
    });
    return account===activeAccount()?result:null;
  };
  const pending=(queue.get(account)||Promise.resolve()).then(task,task);
  queue.set(account,pending);
  return pending;
}
