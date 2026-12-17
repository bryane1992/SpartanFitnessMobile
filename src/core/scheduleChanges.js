import {addDays,validateStart} from './planDates';
import {getDatabase,saveUserEquipment,loggedDaySQL as logged} from '../data/database';
export async function saveProfileGear(profile) {
  const items=(profile.equipment || []).map(id=>{
    const gear=profile.equipmentDetails?.[id];
    const availableWeights=String(gear?.weights || '').split(',').map(Number).filter(w=>Number.isFinite(w)&&w>0);
    return {type:id==='dumbbells'?'dumbbell':id,name:id.replace(/_/g,' '),
      maxWeight:parseFloat(gear?.maxWeight) || Math.max(0,...availableWeights) || null,availableWeights};
  });
  await saveUserEquipment(items);
}

async function activePlan(db,id) {
  const row=await db.getFirstAsync('SELECT * FROM plan_activation WHERE id=1');
  const meta=JSON.parse(row?.metadata || 'null');
  if (!meta || meta.planId!==id) throw Error('The active schedule changed. Reopen Settings.');
  return {meta,profile:JSON.parse(row.profile)};
}

export async function pauseSchedule(id,from,weeks) {
  validateStart(from);
  if (!Number.isInteger(weeks) || weeks<1 || weeks>6) throw Error('Choose a break of one to six weeks.');
  const db=await getDatabase();
  let result;
  await db.withTransactionAsync(async()=>{
    const {meta,profile}=await activePlan(db,id);
    if (profile.hasRaceDate) throw Error('A pause would move your race. Adjust your race plan in Settings.');
    const rows=await db.getAllAsync('SELECT d.id,d.date,d.is_rest_day,'+logged+' AS started FROM plan_days d '+
      'WHERE d.plan_id=? AND d.date>=? ORDER BY d.date DESC',[id,from]);
    if (!rows.some(d=>!d.is_rest_day)) throw Error('There are no upcoming sessions to move.');
    if (rows.some(d=>d.started)) throw Error('Pick a date after your last logged workout. No dates changed.');
    const shift=day=>day>=from ? addDays(day,weeks*7) : day;
    for (const d of rows) await db.runAsync('UPDATE plan_days SET date=? WHERE id=?',[shift(d.date),d.id]);
    const next={...meta,startDate:shift(meta.startDate),eventDate:shift(meta.eventDate),
      phases:meta.phases.map(p=>({...p,startDate:shift(p.startDate),endDate:shift(p.endDate)}))};
    const updated={...profile,planStartDate:next.startDate};
    await db.runAsync('UPDATE plan_activation SET metadata=?,profile=? WHERE id=1',[JSON.stringify(next),JSON.stringify(updated)]);
    result={meta:next,profile:updated,resume:shift(rows.filter(d=>!d.is_rest_day).at(-1).date)};
  });
  return result;
}

// Generate and validate a temporary copy inside the caller's transaction. Reuse actual
// dates and day IDs so previous logs, pauses, rest days and the plan horizon stay put.
export async function rebuildUpcoming(db,id,from,buildWindow) {
  const {meta}=await activePlan(db,id);
  const days=await db.getAllAsync('SELECT d.* FROM plan_days d WHERE d.plan_id=? AND d.date>=? '+
    "AND d.is_rest_day=0 AND COALESCE(d.focus,'')<>'mobility' AND NOT "+logged+' ORDER BY d.date',[id,from]);
  if (!days.length) throw Error('There are no unstarted training days left to update.');
  const width=meta.ongoing ? 12 : meta.totalWeeks;
  const offsets=new Set(days.map(d=>Math.floor((d.week_number-1)/width)*width));
  for (const offset of offsets) {
    const start=await db.getFirstAsync('SELECT MIN(date) AS date FROM plan_days WHERE plan_id=? AND week_number=?',[id,offset+1]);
    const targets=days.filter(d=>d.week_number>offset && d.week_number<=offset+width);
    const dates=new Map(targets.map(d=>[d.week_number+'-'+d.day_of_week,d.date]));
    const stage=await buildWindow(offset,start.date,dates);
    if (stage.totalWeeks!==offset+width || stage.planId===id) throw Error('Plan length changed. Regenerate from Settings.');
    const source=await db.getAllAsync('SELECT * FROM plan_days WHERE plan_id=? AND is_rest_day=0 ORDER BY date',[stage.planId]);
    // Match normal weekdays before handling workouts moved to a different weekday.
    const matches=new Map();
    for (const exact of [true,false]) for (const d of targets) {
      if (matches.has(d.id)) continue;
      const index=source.findIndex(s=>s.week_number===d.week_number && (!exact || d.day_of_week===s.day_of_week));
      if (index>=0) matches.set(d.id,source.splice(index,1)[0]);
    }
    for (const d of targets) {
      const src=matches.get(d.id);
      if (!src) throw Error('A training day could not be matched. Your schedule is unchanged.');
      await db.runAsync('DELETE FROM plan_exercises WHERE plan_block_id IN (SELECT id FROM plan_blocks WHERE plan_day_id=?)',[d.id]);
      await db.runAsync('DELETE FROM plan_blocks WHERE plan_day_id=?',[d.id]);
      await db.runAsync('UPDATE plan_blocks SET plan_day_id=? WHERE plan_day_id=?',[d.id,src.id]);
      await db.runAsync('UPDATE plan_days SET title=?,focus=?,phase=?,color=? WHERE id=?',[src.title,src.focus,src.phase,src.color,d.id]);
    }
    await db.runAsync('UPDATE plan_rationales SET plan_id=? WHERE plan_id=?',[id,stage.planId]);
    await db.runAsync('DELETE FROM plan_exercises WHERE plan_block_id IN (SELECT b.id FROM plan_blocks b JOIN plan_days d ON d.id=b.plan_day_id WHERE d.plan_id=?)',[stage.planId]);
    await db.runAsync('DELETE FROM plan_blocks WHERE plan_day_id IN (SELECT id FROM plan_days WHERE plan_id=?)',[stage.planId]);
    await db.runAsync('DELETE FROM plan_days WHERE plan_id=?',[stage.planId]);
    if (meta.ongoing) meta.selections=stage.selections;
  }
  return meta;
}
