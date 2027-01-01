// The synthetic journey starts Tuesday Dec 29. Both logged days are
// deliberately outside the one-week window used for programming.
exports.seed=async({day,db,sql})=>{
  const ids=[];
  async function movement(planDayId,exerciseId,actual) {
    const planBlockId=await db.savePlanBlock({planDayId,sortOrder:0,name:'MAIN LIFTS',type:'STRENGTH',timeCap:null});
    const row=await db.savePlanExercise({planBlockId,exerciseId,sortOrder:0,sets:'2x4',reps:'4',weight:'BW',rest:null,notes:null});
    if (actual) sql.prepare('UPDATE plan_exercises SET is_completed=1,actual_reps=? WHERE id=?').run(actual,row);
    return row;
  }
  for (const date of ['2026-12-13','2026-12-20']) {
    const id=await db.savePlanDay({planId:day().plan_id,date,dayOfWeek:0,weekNumber:1,phase:'build',title:'Pull',focus:'back',color:'#abc'});
    ids.push(await movement(id,'pull_ups','3,2'));
    sql.prepare('UPDATE plan_days SET is_completed=1 WHERE id=?').run(id);
  }
  const next=sql.prepare('SELECT id FROM plan_days WHERE plan_id=? AND date=?').get(day().plan_id,'2026-12-30');
  sql.prepare('UPDATE plan_days SET is_rest_day=0 WHERE id=?').run(next.id);
  await movement(next.id,'farmer_walk',null);
  return ids;
};
exports.restore=({day,sql})=>sql.prepare('UPDATE plan_days SET is_rest_day=1 WHERE date=? AND plan_id=?').run('2026-12-30',day().plan_id);
