import {getDatabase} from '../data/database';
import {displayWeight} from '../utils/units';
import {trainingCatalog} from './trainingCatalog';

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
      s.reps+' reps'+(parseFloat(s.weight)>0?' at '+displayWeight(s.weight):'')).join(', ') :
      row.actual_reps ? row.actual_reps+' reps'+(row.actual_weight?' · '+displayWeight(row.actual_weight):'') : '';
    return (trainingCatalog[row.exercise_id]?.name || row.exercise_id)+(actual?' · '+actual:'');
  });
  return ['Last workout · '+previous.date+' · '+previous.title,...lines].join('\n');
}
