import {getDatabase} from '../data/database';
import {addDays, validateStart, weekday, weekSlots} from './planDates';

export async function moveUnstartedPlan(planId, oldStart, newStart) {
  validateStart(newStart);
  const db=await getDatabase();
  let next;
  await db.withTransactionAsync(async()=>{
    const active=await db.getFirstAsync('SELECT metadata, profile FROM plan_activation WHERE id=1');
    const meta=JSON.parse(active?.metadata || 'null');
    const profile=JSON.parse(active?.profile || '{}');
    if (!meta || meta.planId!==planId || meta.startDate!==oldStart || profile.hasRaceDate)
      throw new Error('Choose your start date in Settings and regenerate the plan to keep race dates and preferences aligned.');
    const logs=await db.getFirstAsync(
      'SELECT d.id FROM plan_days d LEFT JOIN plan_blocks b ON b.plan_day_id=d.id LEFT JOIN plan_exercises e ON e.plan_block_id=b.id '+
      'WHERE d.plan_id=? AND (d.is_completed=1 OR e.is_completed=1 OR e.actual_weight IS NOT NULL OR e.actual_reps IS NOT NULL '+
      'OR b.amrap_rounds IS NOT NULL OR b.wod_elapsed IS NOT NULL) LIMIT 1',[planId]);
    if (logs) throw new Error('This plan already has workout logs. Your dates were left unchanged.');
    const days=await db.getAllAsync('SELECT * FROM plan_days WHERE plan_id=? ORDER BY date',[planId]);
    const training=profile.trainingDays || days.slice(0,7).filter(d=>!d.is_rest_day).map(d=>d.day_of_week);
    if(days.length!==meta.totalWeeks*7 || !training.length) throw new Error('Incomplete schedule.');
    for (let w=0;w<meta.totalWeeks;w++) {
      const week=days.slice(w*7,w*7+7);
      const start=addDays(newStart,w*7);
      const slots=weekSlots(start,training,w===0);
      // Keep workouts on matching weekdays wherever possible, including any custom swaps.
      const assigned=slots.map((slot,i)=>week.find(day=>day.day_of_week===weekday(addDays(start,i)) && !!day.is_rest_day===(slot===-1)));
      const pool=week.filter(day=>!assigned.includes(day));
      for (const [i,slot] of slots.entries()) {
        const index=pool.findIndex(day=>!!day.is_rest_day===(slot===-1));
        const day=assigned[i] || (index>=0 ? pool.splice(index,1)[0] : null);
        if (!day) throw new Error('Weekly training days changed. Regenerate this plan from Settings.');
        const date=addDays(start,i);
        await db.runAsync('UPDATE plan_days SET date=?, day_of_week=? WHERE id=?',[date,weekday(date),day.id]);
      }
    }
    next={...meta,startDate:newStart,eventDate:addDays(newStart,days.length),
      phases:meta.phases.map(p=>({...p,startDate:addDays(newStart,(p.startWeek-1)*7),endDate:addDays(newStart,p.endWeek*7-1)}))};
    await db.runAsync('UPDATE plan_activation SET metadata=?, profile=? WHERE id=1',
      [JSON.stringify(next),JSON.stringify({...profile,planStartDate:newStart})]);
  });
  return next;
}
