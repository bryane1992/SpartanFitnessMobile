// Independent checks over the saved calendar and exercise rows. Hard failures
// are contract violations. Review signals are counts, never a clinical score.
const aliases={dumbbells:'dumbbell',squat_rack:'rack',machines:'machine',cables:'cable',bands:'band'};
const either={
  pull_ups:['pull_up_bar','rings'],chin_ups:['pull_up_bar','rings'],dips:['dip_bars','rings'],
  toes_to_bar:['pull_up_bar'],hanging_knee_raise:['pull_up_bar','rings'],bench_dips:['bench'],
  box_jumps:['box'],box_step_ups:['box'],burpee_box_jumps:['box'],step_ups:['box','bench'],
  farmer_walk:['kettlebell','dumbbell'],rowing_machine:['cardio_machines'],assault_bike:['cardio_machines'],
  plate_pinch:['barbell'],plate_carry:['barbell'],bucket_carry:['bucket'],sandbag_carry:['sandbag']
};
const noFloor=/^(?:turkish_getup|seated_calf_stretch|(?:db_)?floor_press|(?:single_leg_)?glute_bridge|(?:db_)?hip_thrust|bird_dog|inchworm|hip_90_90|dead_bug|sit_ups|plank.*|v_ups|burpees|push_ups|knee_push_ups|bear_crawl|mountain_climbers|pigeon_pose|cat_cow|cobra_stretch|clam_shells|fire_hydrants)$/;
const omit={
  jumping:/jump|burpee|double_under|a_skips|high_knees/,
  running:/(^|_)run($|_)|sprint|jog|strides|a_skips/,
  overhead:/overhead|shoulder_press|arnold_press|jerk|snatch|thruster|wall_balls|push_press|pike_push|handstand/,
  olympic_lift:/snatch|jerk|clean/
};
const lifts={bench_press:'bench',overhead_press:'overhead_press',back_squat:'squat',deadlift:'deadlift',barbell_row:'row'};
const seconds=e=>{
  // Count explicit holds and minimum rest between sequential sets only.
  const sets=Number(/^(\d+)x/.exec(e.sets)?.[1]||1);
  const hold=Number(/^(\d+)s\b/.exec(e.reps)?.[1]||0)*(/\b(ea|each|per side)\b/.test(e.reps)?2:1);
  return sets*hold + (sets-1)*(parseInt(e.rest,10)||0);
};
function inspect(plan,catalog,{weekday,addDays},{plannedSegments,wodStations,wodRecoveryMinute}) {
  const {id,profile:p,days,weeks}=plan, a=p.assessment;
  const style=p.workoutStyle, start=p.planStartDate;
  const onlyRuns=style==='running' || style==='bodyweight' && /running only/i.test(p.additionalNotes);
  const trainedBodyweight=style==='bodyweight' && !onlyRuns && !p.hasRaceDate &&
    ['advanced','elite'].includes(p.experience) && a.recent==='active' && a.push==='many' &&
    a.floor==='ok' && a.squat==='free' && a.walk==='long' && !p.exclusions.length &&
    a.pistolSquats!=='yes' && a.handstandPushUps!=='yes' && !p.returnWeeks;
  const gear=new Set(['bodyweight',...p.equipment,...p.equipment.map(x=>aliases[x])]);
  const stats={id,weeks,sessions:0,blocks:0,exercises:0,runs:0,wods:0,emoms:0,liftDays:0,practiceDays:0,workMovements:0};
  const errors=[],review=[],movements=new Set(),loads=new Map();
  const issue=(list,key,date,detail)=>list.push({key,date,detail});
  const first=p.trainingDays.includes(weekday(start))?0:Math.min(...p.trainingDays.map(n=>(7+n-weekday(start))%7));
  const expected=p.hasRaceDate?(Date.parse(p.eventDate)-Date.parse(start))/604800000:p.planWeeks||24;
  if (weeks!==expected || days.length!==expected*7) issue(errors,'horizon',start,days.length);
  let previousMain=[];
  const weekly=Array.from({length:weeks},()=>({sessions:0,wods:0,runs:0,mainSets:0}));
  for (const [i,d] of days.entries()) {
    const {date,blocks}=d, week=weekly[Math.floor(i/7)];
    const active=i===0 || i!==first && p.trainingDays.includes(weekday(date));
    if (date!==addDays(start,i) || active===d.rest || d.week!==Math.floor(i/7)+1)
      issue(errors,'calendar',date,d.title);
    if (d.rest) {previousMain=[];continue;}
    stats.sessions++;week.sessions++;stats.blocks+=blocks.length;
    const work=blocks.filter(b=>!/warm|cool/i.test(b.name));
    const run=work.some(b=>b.gps);
    const wod=work.some(b=>b.wod && /AMRAP|EMOM|FOR.?TIME/i.test(b.type));
    const main=work.filter(b=>b.name==='MAIN LIFTS').flatMap(b=>b.exercises);
    if (/no legs on Monday/i.test(p.additionalNotes) && weekday(date)===0 &&
        main.some(e=>['hinge','squat'].includes(catalog[e.id]?.pattern)))
      issue(errors,'weekdayRestriction',date,d.title);
    if (p.equipment.length===1 && gear.has('bands') && a.floor==='avoid' &&
        a.squat==='none' && a.push==='none' && style==='traditional') {
      const practice=work.find(b=>b.type==='PRACTICE');
      const ids=practice?.exercises.map(e=>e.id)||[];
      const expectedMoves=stats.sessions%2===1 ? ['band_pull_apart','tibialis_raise'] : ['calf_raise_bodyweight'];
      if (main.length || ids.join(',')!==expectedMoves.join(',') || !practice?.exercises[0]?.notes ||
          blocks[0].exercises.some(e=>ids.includes(e.id))) issue(errors,'restrictedPractice',date,ids);
    }
    const minutes=blocks.reduce((n,b)=>n+b.minutes,0);
    if (!work.length || !/warm/i.test(blocks[0]?.name) || !/cool/i.test(blocks.at(-1)?.name))
      issue(errors,'missingBlock',date,blocks.map(b=>b.name));
    if (minutes>p.sessionDuration) issue(errors,'sessionOverBudget',date,minutes);
    if (style==='crossfit' && (!wod || work.length!==1) ||
        onlyRuns && (!run || work.some(b=>!b.gps)) ||
        ['traditional','bodyweight'].includes(style) && wod ||
        style==='custom' && p.wodOnly && wod && work.length!==1)
      issue(errors,'style',date,work.map(b=>b.name));
    if (run && (a.walk==='short' || p.exclusions.includes('running') || p.goal==='get_stronger'))
      issue(errors,'unrequestedRun',date,d.title);
    stats.runs+=Number(run);stats.wods+=Number(wod);stats.liftDays+=Number(!!main.length);
    stats.practiceDays+=Number(work.some(b=>b.type==='PRACTICE'));
    week.runs+=Number(run);week.wods+=Number(wod);
    week.mainSets+=main.reduce((sum,e)=>sum+parseInt(e.sets,10),0);
    const mainIds=main.map(e=>e.id);
    if (trainedBodyweight && !run && !wod) {
      const light=/deload/i.test(d.title);
      const sets=main.reduce((n,e)=>n+parseInt(e.sets,10),0);
      const patterns=new Set(main.map(e=>catalog[e.id]?.pattern));
      const pressing=id=>/push/.test(catalog[id]?.pattern);
      const push=main.find(e=>e.id==='push_ups');
      const block=work.find(b=>b.name==='MAIN LIFTS');
      if (patterns.size<2 || sets<(light?3:5) || !light && push && parseInt(push.sets,10)<3)
        issue(errors,'sparseBodyweightStrength',date,main.map(e=>[e.id,e.sets]));
      if (light && main.some(e=>parseInt(e.sets,10)>2))
        issue(errors,'bodyweightDeload',date,sets);
      if (previousMain.some(id=>mainIds.some(other=>pressing(id)===pressing(other))))
        issue(errors,'consecutiveBodyweightGroup',date,[previousMain,mainIds]);
      if (block && (block.minutes>sets*2.5 || main.some(e=>!e.rest)))
        issue(errors,'bodyweightBlockTime',date,[sets,block.minutes]);
    }
    const repeat=mainIds.filter(x=>previousMain.includes(x));
    if (repeat.length) issue(review,'sameMainLiftConsecutiveDates',date,repeat);
    previousMain=mainIds;
    if (main.filter(e=>catalog[e.id]?.pattern==='hinge').length>=2)
      issue(review,'multipleMainHinges',date,mainIds);
    if (main.some(e=>catalog[e.id]?.pattern==='hinge' || catalog[e.id]?.pattern==='squat') &&
        work.some(b=>b.type==='INTERVALS')) issue(review,'lowerLiftsAndIntervals',date,mainIds);
    for (const b of blocks) {
      if (!(b.minutes>0) || !b.exercises.length) issue(errors,'emptyBlock',date,b.name);
      if (b.type==='EMOM') {
        stats.emoms++;
        const stations=wodStations(b.name,b.exercises);
        const recovery=wodRecoveryMinute(b.name,b.exercises);
        const off=/take minute (\d+) off/i.exec(b.exercises.map(e=>e.notes).join(' '));
        const cycle=(stations?.length||0)+Number(recovery);
        if (!stations?.length || b.minutes%cycle!==0 || off && Number(off[1])!==cycle ||
            b.name==='WOD · ENDURANCE EMOM' && recovery!==!!off)
          issue(errors,'emomCycle',date,[b.name,b.minutes,cycle,off?.[1]]);
      }
      if (!b.gps && !b.wod && b.type!=='SUPERSETS') {
        const timed=b.exercises.reduce((n,e)=>n+seconds(e),0);
        if (timed>b.minutes*60) issue(review,'holdsAndRestExceedBlock',date,[b.name,timed,b.minutes*60]);
      }
      if (b.gps) {
        // The timer clamps legacy segments to the block budget. Check the full
        // prescription first so silent clipping cannot pass this test.
        const sum=rows=>plannedSegments(rows).reduce((n,s)=>n+s.duration,0);
        const raw=sum(b.exercises),timer=sum(b.exercises.map(e=>({...e,block_time_cap:b.cap})));
        if (timer!==b.minutes*60 || raw!==timer) issue(errors,'timerMismatch',date,[raw,timer,b.cap]);
        if (b.exercises.some(e=>!/^(\d+ ?min|\d+s)$/.test(e.reps)))
          issue(errors,'untimedRun',date,b.exercises.map(e=>e.reps));
      }
      for (const e of b.exercises) {
        stats.exercises++;
        const x=e.id,ex=catalog[x];
        if (work.includes(b)) movements.add(x);
        if (!ex || !e.sets || !e.reps || /NaN|undefined/.test([e.sets,e.reps,e.weight].join(' '))) {
          issue(errors,'invalidExercise',date,e);continue;
        }
        if (either[x] && !either[x].some(k=>gear.has(k)) ||
            !['rowing_machine','assault_bike'].includes(x) && ex.equipment_required.some(k=>!gear.has(k)))
          issue(errors,'gear',date,x);
        const load=parseFloat(e.weight);
        const details=p.equipmentDetails[ex.category==='dumbbell'?'dumbbells':ex.category];
        if (load>0 && (load>Number(details?.maxWeight) || details?.weights && !details.weights.split(',').map(Number).includes(load)))
          issue(errors,'equipmentLoad',date,[x,e.weight]);
        if (p.exclusions.some(k=>ex.exclusion_tags.includes(k) || omit[k]?.test(x))) issue(errors,'excluded',date,x);
        if (a.push==='none' && (/press|push_up|dip|incline_bench|close_grip_bench|clean_and_jerk|turkish_getup/.test(x)) ||
            a.floor==='avoid' && noFloor.test(x) ||
            a.pull==='none' && /^(chin_ups|pull_ups|muscle_ups)$/.test(x) ||
            a.squat!=='free' && /squat|lunge|step_up|wall_sit/.test(x) && !(a.squat==='support' && x==='supported_squat') ||
            x==='handstand_push_ups' && a.handstandPushUps!=='yes' ||
            x==='pistol_squats' && a.pistolSquats!=='yes' ||
            x==='muscle_ups' && a.muscleUps!=='yes') issue(errors,'ability',date,x);
        if (main.includes(e) && load>0 && lifts[x]) {
          if (!loads.has(x)) loads.set(x,[]);
          loads.get(x).push([d.week,e.sets,load]);
          const base=Number(p.workingWeights[lifts[x]]);
          if (base && load>=base*1.3 && parseInt(e.reps,10)>1)
            issue(review,'multiRepAtInitialEstimatedMax',date,[x,e.sets,load,base]);
        }
      }
    }
  }
  for (const [i,w] of weekly.entries()) {
    const day=addDays(start,i*7);
    if (w.sessions!==p.trainingDaysPerWeek || style==='custom' && w.wods!==p.wodDaysPerWeek)
      issue(errors,'weeklyFrequency',day,w);
    if (p.goal==='endurance' && a.walk!=='short' && !w.runs) issue(review,'noWeeklyRun',day,w);
  }
  stats.workMovements=movements.size;
  if (movements.size<=2 && !stats.runs) issue(review,'limitedMovementPool',start,[...movements]);
  // Save one actual repeated anchor and weekly volume to make progression reviewable.
  const [lift,observations]=[...loads].sort((a,b)=>b[1].length-a[1].length)[0]||[];
  const anchor=lift && {lift,byWeek:weekly.map((_,i)=>observations.find(([w])=>w===i+1)?.slice(1)||null)};
  return {stats,errors,review,weekly,anchor};
}
module.exports=inspect;
