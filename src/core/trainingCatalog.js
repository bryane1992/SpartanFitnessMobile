// One catalog for planned workouts, local alternatives, session previews and validation.
import {seedExercises,getMovementPattern} from '../data/exerciseSeed';
import {animatedGuides} from '../data/animatedGuides';

const run=/^(easy_run|long_run|interval_run|tempo_run|sprint_intervals|easy_jog|strides|a_skips|run_400m)$/;
const recoveryUpper=new Set(['arm_circles','wall_angels','wrist_circles','thoracic_rotation','shoulder_stretch',
  'chest_doorway_stretch','wrist_flexor_stretch','lat_stretch','neck_stretch','cat_cow']);
const recoveryLower=new Set(['ankle_circles','hip_90_90','knee_circles','seated_calf_stretch','glute_stretch_seated',
  'hamstring_stretch','calf_stretch_wall','hip_flexor_stretch','quad_stretch','adductor_stretch']);
const anchors=new Set(['bench_press','overhead_press','back_squat','deadlift','barbell_row',
  'db_bench_press','db_row','pull_ups','push_ups','air_squats','db_goblet_squat']);

function metadata(e) {
  const pattern=getMovementPattern(e);
  const muscles=[e.muscle_group,...(e.secondary_muscles || [])];
  const impact=/jump|burpee|sprint|high_knees|double_under|(?:^|_)run|strides/.test(e.id) ? 'high' : 'low';
  const lowerBodyDemand=muscles.some(m=>/^(legs|glutes|quads|calves|hamstrings|lower_legs)$/.test(m)) ||
    ['squat','hinge','cardio','olympic','plyometric','carry'].includes(pattern) ||
    /mountain_climber|sled|thruster|push_press|push_jerk/.test(e.id) ? 'high' : 'low';
  const preparation=pattern==='warmup';
  const eligibleBlocks=preparation ? ['warmup','cooldown'] : run.test(e.id) ? ['run'] : ['conditioning'];
  if (!preparation && !['cardio','plyometric','olympic','core'].includes(pattern)) {
    eligibleBlocks.push('accessory');
      if (e.is_compound || anchors.has(e.id) || pattern==='carry' || pattern==='calf') eligibleBlocks.push('strength');
  }
  if (pattern==='core') eligibleBlocks.push('core');
  if (recoveryUpper.has(e.id)) eligibleBlocks.push('upperMobility');
  if (recoveryLower.has(e.id)) eligibleBlocks.push('lowerMobility');
  return {...e,pattern,impact,lowerBodyDemand,eligibleBlocks,technicalDifficulty:e.difficulty || 'intermediate',
    progressionModel:preparation?'mobility':run.test(e.id)?'distance':/barbell|dumbbell|kettlebell|machine|cable/.test(e.category)?'load':'reps',
    demoAvailable:!!(animatedGuides[e.id] || e.gif_url),anchor:anchors.has(e.id)};
}

export const trainingCatalog=Object.fromEntries(seedExercises().map(e=>[e.id,metadata(e)]));

export function rotate(items,offset) {
  if (!items.length) return [];
  const pivot=offset%items.length;
  return items.slice(pivot).concat(items.slice(0,pivot));
}

// Each template comes from dayTemplates. Choose within the specified patterns only.
// The legacy selections field remains readable by the plan rationale/history screens.
export function programPools(configs,menu,archetype) {
  const days=configs.map((cfg,index)=>{
    const patterns=[...new Set([...(cfg.primary_patterns || []),...(cfg.secondary_patterns || [])])];
    const pool=menu.map(e=>trainingCatalog[e.id]).filter(e=>e && patterns.includes(e.pattern));
    const compounds=patterns.flatMap(p=>pool.filter(e=>e.pattern===p && e.eligibleBlocks.includes('strength'))
      .sort((a,b)=>Number(b.anchor)-Number(a.anchor)).slice(0,3).map(e=>e.id));
    const accessories=pool.filter(e=>e.eligibleBlocks.includes('accessory') && !compounds.includes(e.id)).map(e=>e.id);
    return {dayIndex:index,title:cfg.type || 'Training',compounds,accessories,
      rationale:[...patterns,cfg.run && 'run',cfg.wod && 'conditioning'].filter(Boolean).join(', ')};
  });
  return {version:6,planName:archetype.label || 'Training Program',days,wodPool:[],
    progressionNotes:'Anchor lifts stay consistent. Supporting movements rotate within each day’s training patterns.'};
}

export function validateProgramDay(day,allowed,patterns) {
  if (day.is_rest_day) return;
  for (const block of day.blocks) {
    for (const row of block.exercises) {
      const ex=trainingCatalog[row.exercise_id];
      if (!ex || !allowed.has(row.exercise_id)) throw new Error('Ineligible exercise '+row.exercise_id+' on '+day.date);
      if (block.name==='MAIN LIFTS' && (!patterns?.has(ex.pattern) || !ex.eligibleBlocks.includes('strength')))
        throw new Error('Invalid main lift '+ex.id+' on '+day.date);
      if (block.name==='CORE' && ex.pattern!=='core') throw new Error('Invalid core exercise '+ex.id);
      if (block.has_gps && !ex.eligibleBlocks.includes('run')) throw new Error('Invalid run '+ex.id);
    }
  }
}
