import {trainingCatalog as catalog} from './trainingCatalog';
import {getAthleteProfile} from './sessionEngine';
import {capacity,startingDose} from './fitnessAssessment';

// When a skill is out of reach, rank supported work ahead of unassisted
// variations. Rows are a specific pulling fallback for a limited home gym.
const supported=['band_assisted_pull_ups','lat_pulldown','close_grip_lat_pulldown'];
const rows=['inverted_row','db_row','chest_supported_row','machine_row','cable_row'];
const pull=[...supported,...rows];
// Movement relationships describe what changes. Capacity and eligibility
// still come from the assessment and the verified menu for this workout.
export const variations={
  band_assisted_pull_ups:{base:'pull_ups',test:'pull',effect:'The band takes some weight off each pull.'},
  knee_push_ups:{base:'push_ups',test:'push',effect:'Starting on your knees shortens the lever.'},
  incline_push_ups:{base:'push_ups',test:'push',effect:'Raising your hands reduces the load on each press.'},
  wall_push_ups:{base:'push_ups',test:'push',effect:'The upright position reduces the load on each press.'},
  supported_squat:{base:'air_squats',test:'squat',effect:'The support helps with balance during the squat.'},
  db_floor_press:{base:'db_bench_press',effect:'The floor limits how far your elbows travel and removes the need for a bench.'}
};
const progressions={
  muscle_ups:[...pull,'pull_ups','chin_ups'],
  pull_ups:pull,chin_ups:pull,towel_pull_ups:pull,
  handstand_push_ups:['machine_shoulder_press','db_shoulder_press','pike_push_ups'],
  pistol_squats:['supported_squat','air_squats','leg_press','db_goblet_squat'],
  dips:['machine_dip','machine_chest_press','db_floor_press','push_ups'],
};

export function compatibleSwap(from,to) {
  return !!from && !!to && (from.pattern===to.pattern ||
    from.pattern==='vertical_pull' && rows.includes(to.id) && !!progressions[from.id]);
}

export function easierOptions(row,options,profile) {
  const order=progressions[row.exercise_id];
  if (order) return order.flatMap(id=>{
    if (['pull_ups','chin_ups'].includes(id) && !['few','many'].includes(profile?.assessment?.pull)) return [];
    return options.filter(e=>e.id===id);
  });
  const level={beginner:1,intermediate:2,advanced:3,elite:4};
  const difficulty=id=>level[catalog[id]?.difficulty] || 2;
  return options.filter(e=>difficulty(e.id)<=difficulty(row.exercise_id) &&
    (difficulty(e.id)<difficulty(row.exercise_id) || catalog[e.id]?.progressionModel==='load'))
    .sort((a,b)=>difficulty(a.id)-difficulty(b.id));
}

// Preserve the original ceiling and apply the same ability limits as the
// planner. Recompute on the phone at save time instead of accepting model doses.
export function scaledDose(row,id,profile) {
  // Existing pistol squat sets use "5 ea". A bilateral replacement keeps
  // the lower per-leg count. Other timed or distance formats stay excluded.
  const perLeg=row.exercise_id==='pistol_squats' && /^(\d+) ea$/.exec(row.reps);
  const sets=parseInt(row.sets,10),reps=Number(perLeg ? perLeg[1] : row.reps);
  if (!(sets>0 && Number.isInteger(reps) && reps>0)) return null;
  const dose=startingDose(id,capacity(profile || {}),1,Math.min(2,sets),Math.min(6,reps));
  return {sets:dose.sets+'x'+dose.reps,reps:String(dose.reps)};
}

// The same pool feeds manual swaps, Charlie's previews, and the final write.
// Do not substitute timed stations or unrelated exercises sharing a muscle tag.
export function replacementPool(profile,request={}) {
  const {allowed}=getAthleteProfile(profile || {},request);
  return [...allowed].map(id=>catalog[id]).filter(e=>e && e.eligibleBlocks.includes('accessory') &&
    !['cardio','carry','core','unknown','mobility'].includes(e.pattern) &&
    !/^(monkey_bars|sled_|rope_climb)/.test(e.id));
}

export function replacements(id,pool,used=[]) {
  const from=catalog[id];
  if (!from?.eligibleBlocks.includes('accessory')) return [];
  const priority=e=>{
    const index=progressions[id]?.indexOf(e.id) ?? -1;
    return index>=0 ? 100-index : Number(e.category===from.category)*2+Number(e.progressionModel===from.progressionModel);
  };
  return pool.filter(e=>e.id!==id && compatibleSwap(from,e) && !used.includes(e.id) &&
      (!from.eligibleBlocks.includes('strength') || e.eligibleBlocks.includes('strength')))
    .sort((a,b)=>priority(b)-priority(a) || a.equipment_required.length-b.equipment_required.length ||
      a.id.localeCompare(b.id));
}
