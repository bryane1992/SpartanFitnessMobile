// Optional, user-reported capabilities. Never infer a movement test from body size.
export const questions = [
  ['push','Which push-ups can you comfortably repeat?',[
    ['none','No pressing'],['wall','Wall'],['incline','Stable counter'],['knees','Knees'],
    ['few','1–5 regular'],['some','6–10 regular'],['many','11+ regular']]],
  ['squat','How do squats feel?',[['none','Skip squats'],['support','Need support'],['free','Comfortable']]],
  ['floor','Can you get down to the floor and back up?',[['avoid','Avoid floor work'],['ok','Yes']]],
  ['pull','How many unassisted pull-ups can you do?',[['none','None'],['few','1–4'],['many','5+']]],
  ['muscleUps','Can you already do ring muscle-ups comfortably?',[['no','Not yet'],['yes','Yes, include them']]],
  ['walk','How long can you comfortably walk?',[['short','Under 10 min'],['medium','10–30 min'],['long','30+ min']]],
  ['recent','When did you last train consistently?',[['new','New to training'],['break','Over a month ago'],['active','Within a month']]],
  ['handstandPushUps','Can you already do handstand push-ups comfortably?',[['no','Not yet'],['yes','Yes, include them']]],
  ['pistolSquats','Can you already do pistol squats comfortably on both legs?',[['no','Not yet'],['yes','Yes, include them']]],
];

// Use the same prerequisites when editing a profile and building a new plan.
function skillReady(key,c,experience) {
  if (c.restricted || !['advanced','elite'].includes(experience)) return false;
  return key==='handstandPushUps' ? c.push==='many' : c.squat==='free';
}
export function assessmentQuestions(assessment,experience) {
  const c=capacity({assessment,experience});
  return questions.filter(([key])=>{
    if (key==='muscleUps') return c.pull==='many';
    if (key==='handstandPushUps' || key==='pistolSquats') return skillReady(key,c,experience);
    return true;
  });
}
const versions={wall:'wall_push_ups',incline:'incline_push_ups',knees:'knee_push_ups'};
const lower=/squat|leg_press|thruster|wall_balls|lunge|step_up|box_jump|clean|snatch|wall_sit|burpee/;
const floor=/^(push_ups|knee_push_ups|pike_push_ups|handstand_push_ups|push_up_to_t|bear_crawl|burpees|burpee_box_jumps|mountain_climbers|plank.*|v_ups|russian_twists|sit_ups|dead_bug|inchworm|pigeon_pose|hip_flexor_stretch|hamstring_stretch|thoracic_rotation|samson_stretch|.*glute_bridge|.*floor_press|bird_dog|hip_90_90|glute_stretch_seated|adductor_stretch|clam_shells|fire_hydrants|cat_cow|child_pose|cobra_stretch|superman_hold|ab_wheel.*|.*hip_thrust|.*kneeling.*)$/;
const jumping=/jump|burpee|double_under|high_knees|a_skips/;
export function capacity(profile) {
  const a=profile.assessment || {};
  const starting=profile.experience==='beginner'||['new','break'].includes(a.recent)||a.walk==='short';
  const note=/(?:cannot|can['’]?t|unable to|not able to)\s+(?:yet\s+)?(?:do\s+)?(?:a\s+|any\s+)?(?:full\s+|regular\s+)?push[- ]?ups?\b/i.test(profile.additionalNotes||'');
  const push=a.push || (note || starting ? 'wall' : 'regular');
  const avoidFloor=a.floor==='avoid';
  const variant=push==='none'?null:avoidFloor && !['wall','incline'].includes(push)?versions.wall:versions[push] || 'push_ups';
  return {...a,starting,avoidFloor,variant,push,restricted:starting || avoidFloor || !!a.squat && a.squat!=='free' ||
    (!!a.push && !['many','regular'].includes(push)) || note};
}
export function compatible(ex,c,omit,experience) {
  const id=ex.id;
  if (id==='pvc_pass_throughs') return false; // No PVC equipment selector.
  if (omit.has('jumping') && jumping.test(id)) return false;
  if (omit.has('overhead') && /arnold_press|jerk|snatch|overhead|shoulder_press|push_press|thruster|wall_balls|pass_throughs|ball_slams|pike_push|handstand/.test(id)) return false;
  if (omit.has('olympic_lift') && /snatch|jerk|clean/.test(id)) return false;
  if (omit.has('running') && /(^|_)run($|_)|sprint|easy_jog|strides|a_skips/.test(id)) return false;
  if (c.avoidFloor && (floor.test(id) || id==='turkish_getup' || id==='seated_calf_stretch')) return false;
  if (c.squat==='none' || c.squat==='support') {
    if (lower.test(id)) return c.squat==='support' && id==='supported_squat';
  } else if (id==='supported_squat') return false;
  if (id==='standing_march') return c.restricted;
  if (id==='push_ups' || Object.values(versions).includes(id)) return id===c.variant;
  // A few catalog IDs omit the press described in the movement name or guide.
  if (c.push==='none' && /press|chest|fly|dip|push|burpee|plank|thruster|wall_ball|incline_bench|close_grip_bench|clean_and_jerk|turkish_getup/.test(id)) return false;
  if ((c.variant!=='push_ups' || c.push==='few') && /push_up|pushup|burpee|bear_crawl|mountain_climber|inchworm/.test(id)) return false;
  if (c.pull==='none' && /^(pull_ups|chin_ups|muscle_ups|toes_to_bar|hanging_knee_raise)$/.test(id)) return false;
  // Rings and pull-up capacity alone never establish a gymnastics skill.
  if (id==='muscle_ups' && (c.muscleUps!=='yes' || c.pull!=='many' || c.restricted)) return false;
  if (id==='handstand_push_ups' && (c.handstandPushUps!=='yes' || !skillReady('handstandPushUps',c,experience))) return false;
  if (id==='pistol_squats' && (c.pistolSquats!=='yes' || !skillReady('pistolSquats',c,experience))) return false;
  if (c.starting && (jumping.test(id)||/pike_push|plank_to_push|v_ups|pistol|muscle_up|push_up_to_t|ab_wheel|handstand/.test(id))) return false;
  return true;
}
export function startingDose(id,c,week,sets,reps) {
  if (id==='pistol_squats' || id==='handstand_push_ups') {
    const count=Math.min(2,parseInt(reps,10));
    return {sets:Math.min(2,Number(sets)),reps:id==='pistol_squats'?count+' ea':count};
  }
  const goal=id===c.variant ? ({wall:6,incline:6,knees:5,few:1,some:5,many:8})[c.push] :
    id==='supported_squat'?5:id==='muscle_ups'?1:id==='pull_ups'||id==='chin_ups'?({few:1,many:4})[c.pull]:null;
  if (goal || id===c.variant && c.avoidFloor)
    return {sets:Math.min(2,Number(sets)),reps:Math.min(Number(reps),goal||5)};
  if (c.starting && week<=2) return {sets:Math.min(2,Number(sets)),reps};
  return {sets,reps};
}
