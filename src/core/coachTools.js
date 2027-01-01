import {getDatabase,getActiveInjuries,getWorkoutForDate,savePlanBlock,savePlanExercise,updateBlockRunType} from '../data/database';
import {addDays} from './planDates';
import {generateWorkoutCandidates} from './sessionEngine';
import {trainingCatalog} from './trainingCatalog';
import {started} from './coachFollowup';

// Keep the generator's one-week window stable. Comparison can inspect four
// weeks of repetitions without sending those records to the model.
export async function getTrainingHistory(day,forComparison=false) {
  const db=await getDatabase();
  const rows=await db.getAllAsync(
    'SELECT d.date,d.is_rest_day,d.focus,d.is_completed AS day_completed,b.id AS block_id,b.name,b.has_gps,b.type,'+
    'b.amrap_rounds,b.wod_elapsed,e.exercise_id,e.actual_weight,e.actual_reps,e.reps,e.is_completed,e.logged_sets,'+
    'd.title,d.week_number,e.sets,e.weight,b.is_amrap '+
    'FROM plan_days d LEFT JOIN plan_blocks b ON b.plan_day_id=d.id LEFT JOIN plan_exercises e ON e.plan_block_id=b.id '+
    'WHERE d.plan_id=? AND d.date BETWEEN ? AND ? AND d.date<>? ORDER BY d.date DESC,b.sort_order,e.sort_order',
    [day.plan_id,addDays(day.date,forComparison?-28:-7),addDays(day.date,1),day.date]);
  const days=new Map(),blocks=new Map();
  for (const r of rows) {
    if (!days.has(r.date)) days.set(r.date,{date:r.date,is_rest_day:r.is_rest_day,is_completed:r.day_completed,focus:r.focus,blocks:[]});
    if (!r.block_id || r.is_rest_day) continue;
    if (!blocks.has(r.block_id)) {
      const b={name:r.name,type:r.type,has_gps:r.has_gps,amrap_rounds:r.amrap_rounds,wod_elapsed:r.wod_elapsed,exercises:[]};
      blocks.set(r.block_id,b);
      days.get(r.date).blocks.push(b);
    }
    if (r.exercise_id) blocks.get(r.block_id).exercises.push({...trainingCatalog[r.exercise_id],...r});
  }
  return [...days.values()];
}

// A day changed to full rest may still own the old session. Inspect it only
// locally, and compare again inside the save transaction before replacing it.
async function reviewRest(day) {
  const saved=await getWorkoutForDate(day.date,day.plan_id,{reviewRestBlocks:true});
  if (saved?.id!==day.id || !saved.is_rest_day || started(saved) ||
      saved.blocks.some(b=>/^(BENCHMARK|RETEST)\b/i.test(b.name))) return null;
  return saved.blocks;
}

export async function proposeWorkouts(ctx,request) {
  if (!ctx.workout || !ctx.profile || !request || started(ctx.workout)) return [];
  let restBlocks;
  if (ctx.workout.is_rest_day && request.kind==='mobility') {
    restBlocks=await reviewRest(ctx.workout);
    if (!restBlocks) {
      ctx.restBlocker='This day contains logged work or a protected benchmark. I’ll leave it intact.';
      return [];
    }
  }
  const history=await getTrainingHistory(ctx.workout);
  const candidates=generateWorkoutCandidates({profile:ctx.profile,request,day:ctx.workout,
    today:ctx.today,history,injuries:ctx.injuries || []});
  ctx.program={request,candidates,restBlocks};
  return candidates;
}

export function sessionOptions(ctx,preferredId) {
  const candidates=ctx.program?.candidates || [];
  const preferred=candidates.find(c=>c.id===preferredId && c.score>=candidates[0].score-3) || candidates[0];
  return candidates.map(c=>({recommended:c===preferred,action:{type:'replaceSession',candidateId:c.id}}));
}

// Only called inside commitChoice's transaction. A saved preview is evidence of
// the selection, never authority to write exercises or loads from chat history.
export async function replaceSession(ctx,action,profile,db) {
  const day=ctx.workout;
  const saved=ctx.program?.candidates.find(c=>c.id===action.candidateId);
  const current=generateWorkoutCandidates({profile,day,request:ctx.program.request,today:ctx.today,
    history:await getTrainingHistory(day),injuries:await getActiveInjuries()}).find(c=>c.id===action.candidateId);
  if (!saved || !current || JSON.stringify(saved)!==JSON.stringify(current)) throw new Error('Stale workout candidate');
  const recovery=current.kind==='mobility';
  if (day.is_rest_day) {
    const blocks=await reviewRest(day);
    if (!recovery || ctx.program.request.kind!=='mobility' || !blocks ||
        JSON.stringify(blocks)!==JSON.stringify(ctx.program.restBlocks)) throw new Error('Stale rest day');
  }
  const title=current.title.toUpperCase();
  const result=await db.runAsync(
    'UPDATE plan_days SET title=?,focus=?,is_rest_day=0,color=?,emoji=? WHERE id=? AND date=? AND plan_id=? AND is_completed=0 AND is_rest_day=?',
    [title,current.kind,recovery?'#59DBC0':day.color,recovery?'':day.emoji,day.id,day.date,day.plan_id,day.is_rest_day?1:0]);
  if (result.changes!==1) throw new Error('Stale day');
  await db.runAsync('DELETE FROM plan_exercises WHERE plan_block_id IN (SELECT id FROM plan_blocks WHERE plan_day_id=?)',[day.id]);
  await db.runAsync('DELETE FROM plan_blocks WHERE plan_day_id=?',[day.id]);
  for (const [i,b] of current.blocks.entries()) {
    const id=await savePlanBlock({planDayId:day.id,sortOrder:i,name:b.name,type:b.type,timeCap:b.minutes+' min',isAmrap:b.timed,hasGps:b.gps});
    if (b.gps) await updateBlockRunType(id,b.type);
    for (const [j,m] of b.moves.entries()) {
      await savePlanExercise({planBlockId:id,exerciseId:m.id,sortOrder:j,sets:m.sets,reps:m.reps,weight:m.weight,rest:m.rest,notes:m.notes});
    }
  }
  const check=await getWorkoutForDate(day.date,day.plan_id);
  if (check?.id!==day.id || check.is_rest_day || check.title!==title || check.focus!==current.kind ||
      check.blocks.length!==current.blocks.length || check.blocks.some((b,i)=>{
    const expected=current.blocks[i];
    return b.name!==expected.name || b.type!==expected.type || b.time_cap!==expected.minutes+' min' ||
      !!b.is_amrap!==!!expected.timed || !!b.has_gps!==!!expected.gps || b.exercises.length!==expected.moves.length ||
      b.exercises.some((e,j)=>{
        const m=expected.moves[j];
        return e.exercise_id!==m.id || e.weight!==m.weight || e.reps!==m.reps || e.sets!==m.sets;
      });
  })) throw new Error('Saved session differs from preview');
  return true;
}
