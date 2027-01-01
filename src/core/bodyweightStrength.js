// Plan around movements the athlete can actually do without a rack, bench or bar.
// Keep the existing practice, skill, mixed and return-to-training plans intact.
export function bodyweightSplit(profile,ability,menu,days,weekdays,avoidLower) {
  const styles=profile.workoutStyles || [profile.workoutStyle];
  if (styles.length!==1 || styles[0]!=='bodyweight' || days.some(d=>d.run || d.wod) ||
      weekdays.length!==days.length || weekdays.length>6 || profile.hasRaceDate ||
      !['advanced','elite','intermediate'].includes(profile.experience) ||
      ability.restricted || ability.recent!=='active' || ability.push!=='many' ||
      ability.squat!=='free' || ability.floor!=='ok' ||
      ability.pistolSquats==='yes' || ability.handstandPushUps==='yes') return null;

  const ids=new Set(menu.map(e=>e.id));
  if (!['air_squats','glute_bridge','push_ups'].every(id=>ids.has(id))) return null;
  const upper=['horizontal_push'];
  if (ids.has('pike_push_ups') && profile.experience!=='intermediate') upper.push('vertical_push');
  const lower=['squat','hinge'];
  if (ids.has('calf_raise_bodyweight')) lower.push('calf');

  // Count from the last day off even across Sunday or an ongoing extension.
  // If one day is upper-only, anchor its entire streak around that constraint.
  return weekdays.map(day=>{
    let before=0,after=0;
    while (weekdays.includes((day+6-before)%7)) before++;
    while (weekdays.includes((day+1+after)%7)) after++;
    const first=(day-before+7)%7;
    const reserved=(avoidLower-first+7)%7;
    const pinned=avoidLower>=0 && reserved<=before+after;
    const focus=!before && !after && !pinned ? 'full'
      : before%2===(pinned ? reserved%2 : 1) ? 'upper' : 'lower';
    const patterns=focus==='upper' ? upper : focus==='lower' ? lower : ['horizontal_push','squat','hinge'];
    return {type:focus,bodyweightFocus:focus,primary_patterns:patterns,secondary_patterns:[]};
  });
}

// The assessment is a capacity band, not permission to prescribe a max set.
// Progress from logs. More available time alone shouldn't multiply pressing volume.
export function bodyweightDose(id,reduced,sessionMinutes) {
  const sets=reduced ? 2 : sessionMinutes>=75 ? 4 : 3;
  switch (id) {
    case 'push_ups': return {sets:reduced?2:3,reps:reduced?6:8};
    case 'pike_push_ups': return {sets:reduced?1:2,reps:reduced?3:5};
    case 'single_leg_glute_bridge': return {sets,reps:reduced?'4 ea':'6 ea'};
    case 'air_squats':
    case 'glute_bridge':
    case 'calf_raise_bodyweight': return {sets,reps:reduced?8:10};
    default: throw Error('Unexpected bodyweight lift '+id);
  }
}

// Estimate three seconds per rep, the upper rest interval between sets,
// and a transition between exercises. A block budget is a ceiling.
export function strengthMinutes(moves,budget) {
  let seconds=0;
  for (const {sets,reps,rest} of moves) {
    if (!/^\d+(?: ea| each)?$/.test(reps) || !/^\d+(?:-\d+)?s$/.test(rest)) return budget;
    const pause=parseInt(rest.split('-').at(-1),10);
    seconds+=sets*parseInt(reps,10)*(/ ea/.test(reps)?2:1)*3+(sets-1)*pause;
  }
  return Math.min(budget,Math.ceil((seconds+60*(moves.length-1)+30)/60));
}
