import { isDeloadWeek } from './phaseCalculator';

// Elite Progression Rules
// Implements: stimulus intent, tempo, energy systems, RPE-based autoregulation,
// mesocycle periodization, and equipment-aware weight scaling

// ═══════════════════════════════════════════════════════════════
// Stimulus Intent System
// ═══════════════════════════════════════════════════════════════

export const STIMULUS_TYPES = {
  strength: {
    label: 'STRENGTH',
    repRange: [3, 5],
    sets: [4, 5],
    restSeconds: '180-300s',
    rpe: 8,
    tempo: '2010', // 2s down, 0 pause, 1s up, 0 pause
    intensity: 0.85, // % of max
    description: 'Heavy, low rep, long rest. Neural adaptation.',
  },
  hypertrophy_mechanical: {
    label: 'HYPERTROPHY (MECHANICAL)',
    repRange: [6, 10],
    sets: [3, 4],
    restSeconds: '60-90s',
    rpe: 7,
    tempo: '3110', // 3s eccentric, 1s pause, 1s concentric, 0 pause
    intensity: 0.72,
    description: 'Moderate weight, controlled tempo. Muscle damage & tension.',
  },
  hypertrophy_metabolic: {
    label: 'HYPERTROPHY (METABOLIC)',
    repRange: [12, 20],
    sets: [3, 4],
    restSeconds: '30-45s',
    rpe: 7,
    tempo: '2010',
    intensity: 0.55,
    description: 'Lighter weight, short rest, pump. Metabolic stress.',
  },
  power: {
    label: 'POWER',
    repRange: [1, 3],
    sets: [5, 6],
    restSeconds: '180-300s',
    rpe: 9,
    tempo: 'X010', // eXplosive concentric
    intensity: 0.90,
    description: 'Explosive, low rep, full recovery. Rate of force development.',
  },
  conditioning: {
    label: 'CONDITIONING',
    repRange: [10, 20],
    sets: [3, 5],
    restSeconds: '30-60s',
    rpe: 8,
    tempo: null, // just go
    intensity: 0.50,
    description: 'Sustained elevated HR. Work capacity.',
  },
  skill: {
    label: 'SKILL / PRACTICE',
    repRange: [5, 8],
    sets: [3, 5],
    restSeconds: '60-120s',
    rpe: 5,
    tempo: '3110',
    intensity: 0.50,
    description: 'Technique focus. Light loads, perfect reps.',
  },
};

// ═══════════════════════════════════════════════════════════════
// Energy Systems
// ═══════════════════════════════════════════════════════════════

export const ENERGY_SYSTEMS = {
  phosphocreatine: { label: 'PHOSPHOCREATINE', duration: '5-15s', examples: 'Heavy singles, sprints, box jumps' },
  glycolytic: { label: 'GLYCOLYTIC', duration: '30s-2min', examples: 'AMRAPs, interval work, Tabata' },
  oxidative: { label: 'OXIDATIVE', duration: '3+ min', examples: 'Long WODs, steady state, endurance runs' },
};

// ═══════════════════════════════════════════════════════════════
// Mesocycle Periodization (12-week macrocycle)
// ═══════════════════════════════════════════════════════════════

export const MESOCYCLE_PHASES = {
  accumulation: {
    weeks: [1, 4],
    label: 'ACCUMULATION',
    volumeMultiplier: 1.1,
    intensityMultiplier: 0.70,
    defaultStimulus: 'hypertrophy_mechanical',
    description: 'Higher volume, moderate intensity. Building work capacity.',
    energyFocus: 'oxidative',
  },
  intensification: {
    weeks: [5, 8],
    label: 'INTENSIFICATION',
    volumeMultiplier: 0.85,
    intensityMultiplier: 0.85,
    defaultStimulus: 'strength',
    description: 'Lower volume, higher intensity. Converting capacity to strength.',
    energyFocus: 'glycolytic',
  },
  realization: {
    weeks: [9, 12],
    label: 'REALIZATION',
    volumeMultiplier: 0.65,
    intensityMultiplier: 1.0,
    defaultStimulus: 'power',
    description: 'Low volume, high intensity. Testing benchmarks.',
    energyFocus: 'phosphocreatine',
  },
};

export function getMesocyclePhase(weekNumber) {
  const cycleWeek = ((weekNumber - 1) % 12) + 1;
  if (cycleWeek <= 4) return MESOCYCLE_PHASES.accumulation;
  if (cycleWeek <= 8) return MESOCYCLE_PHASES.intensification;
  return MESOCYCLE_PHASES.realization;
}

// ═══════════════════════════════════════════════════════════════
// Body Comp Modifiers
// ═══════════════════════════════════════════════════════════════

const BODY_COMP_PARAMS = {
  bulk: { compoundReps: [4, 6], accessoryReps: [8, 10], compoundSets: [4, 5], accessorySets: [3, 4], restSeconds: '90-120s', weightMultiplier: 1.1, description: 'Heavy, build mass' },
  cut: { compoundReps: [10, 15], accessoryReps: [12, 15], compoundSets: [3, 4], accessorySets: [3, 4], restSeconds: '30-60s', weightMultiplier: 0.8, description: 'Higher reps, shorter rest' },
  maintain: { compoundReps: [8, 10], accessoryReps: [10, 12], compoundSets: [3, 4], accessorySets: [3, 3], restSeconds: '60-90s', weightMultiplier: 1.0, description: 'Balanced' },
  endurance: { compoundReps: [12, 20], accessoryReps: [15, 20], compoundSets: [2, 3], accessorySets: [2, 3], restSeconds: '30-45s', weightMultiplier: 0.7, description: 'High rep, stamina' },
};

const EXPERIENCE_MULTIPLIERS = {
  beginner: 0.65,
  intermediate: 0.85,
  advanced: 1.0,
  elite: 1.15,
};

export function getBodyCompParams(bodyCompGoal) {
  return BODY_COMP_PARAMS[bodyCompGoal] || BODY_COMP_PARAMS.maintain;
}

export function getPhaseModifier(phase) {
  // Map old phase names to mesocycle
  const map = {
    foundation: MESOCYCLE_PHASES.accumulation,
    build: MESOCYCLE_PHASES.intensification,
    peak: MESOCYCLE_PHASES.realization,
    race_prep: { volumeMultiplier: 0.6, intensityMultiplier: 0.75 },
  };
  return map[phase] || MESOCYCLE_PHASES.accumulation;
}

export function getExperienceMultiplier(experience) {
  return EXPERIENCE_MULTIPLIERS[experience] || EXPERIENCE_MULTIPLIERS.intermediate;
}

// ═══════════════════════════════════════════════════════════════
// Weight Calculation with Equipment Awareness
// ═══════════════════════════════════════════════════════════════

export {observedLoadLimits} from './loadFeedback';
export function calculateWeight(exercise, weekNumber, phase, bodyCompGoal, experience, equipmentDetails, workingWeights, sex, totalWeeks) {
  const seedWeight = parseFloat(exercise.default_weight) || 0;
  if (seedWeight === 0 || exercise.default_weight === 'BW') return exercise.default_weight;

  // Step 1: Get base from user's working weights (much better than seed defaults)
  // Working weights are 8-10RM — that's roughly 75% of 1RM
  // So estimated 1RM = working weight × 1.3
  const userBase = getUserBaseWeight(exercise, workingWeights);
  let baseWeight = userBase || seedWeight;
  const hasUserWeights = !!userBase;

  // Step 1b: Scale seed defaults for sex + experience when no user working weights
  // Seed defaults are calibrated for intermediate male — scale down for beginners/females
  // Lower body scales less for females (proportionally stronger legs vs upper body)
  if (!hasUserWeights) {
    const isLowerBody = /legs|glutes/i.test(exercise.muscle_group || '') ||
                        /squat|deadlift|leg_press|hip_thrust|lunge|rdl|leg_curl|leg_ext|calf/i.test(exercise.id || '');
    const sexScale = (sex === 'female') ? (isLowerBody ? 0.70 : 0.50) : 1.0;
    const expScale = { beginner: 0.60, intermediate: 0.75, advanced: 1.0, elite: 1.0 };
    baseWeight = baseWeight * sexScale * (expScale[experience] || 0.75);
  }

  // Step 2: Classify exercise — compound vs isolation
  const isCompound = exercise.is_compound;
  const category = isCompound ? 'compound' : 'isolation';

  // Step 3: Phase intensity as % of ESTIMATED 1RM
  // If we have user's working weights, estimate 1RM first then apply phase %
  // If no working weights, apply phase % to seed default directly
  const est1RM = hasUserWeights ? baseWeight * 1.3 : baseWeight;

  // Phase targets as % of estimated 1RM:
  // Foundation: 65-70% 1RM = moderate (≈ user's working weight for higher reps)
  // Build: 75-80% 1RM = challenging
  // Peak: 85-90% 1RM = heavy
  // Race prep: taper is volume (fewer sets/accessories), NOT load
  // Weights hold near peak — 85% 1RM with 3x5 = reduced volume, maintained intensity
  // Phase intensities calibrated to match PHASE_REPS rep targets:
  // Foundation 10 reps → ~75-78% 1RM
  // Build 8 reps → ~80-83% 1RM
  // Peak 6 reps → ~85% 1RM  (was 90%, which is a 3-4RM — too heavy for 6-rep sets)
  // Race prep 5 reps → 85% 1RM (held, volume reduced instead)
  const PHASE_INTENSITY = {
    foundation: { compound: 0.78, isolation: 0.65 },
    build:      { compound: 0.83, isolation: 0.75 },
    peak:       { compound: 0.85, isolation: 0.78 },
    race_prep:  { compound: 0.85, isolation: 0.75 },
  };
  const phaseKey = phase === 'race_prep' ? 'race_prep' : phase === 'peak' ? 'peak' : phase === 'build' ? 'build' : 'foundation';
  const phaseIntensity = PHASE_INTENSITY[phaseKey]?.[category] || 0.70;

  // Step 4: Weekly progression — scaled by experience level
  // Beginner: +2.5%/week (fast gains), Intermediate: +1.5%/week, Advanced: +1%/week (slow gains)
  const EXP_BUMP = {
    beginner:     { compound: 0.025, isolation: 0.015 },
    intermediate: { compound: 0.015, isolation: 0.010 },
    advanced:     { compound: 0.010, isolation: 0.005 },
    elite:        { compound: 0.008, isolation: 0.004 },
  };
  const expBumps = EXP_BUMP[experience] || EXP_BUMP.intermediate;
  const weeklyBump = isCompound ? expBumps.compound : expBumps.isolation;
  const progressionMultiplier = 1 + ((weekNumber - 1) * weeklyBump);

  // Step 5: Experience multiplier (only when no working weights AND no sex/exp scaling in step 1b)
  // Step 1b already scales seed defaults for sex + experience — don't double-dip
  const expMult = hasUserWeights ? 1.0 : (sex ? 1.0 : getExperienceMultiplier(experience));

  // Calendar progression alone cannot establish a new max. Limit the initial
  // projection for 10, 8 and 5–6 rep phases before applying the deload.
  const phaseLimit = { foundation: 0.80, build: 0.85, peak: 0.90, race_prep: 0.90 };
  const ceiling = hasUserWeights ? est1RM * phaseLimit[phaseKey] : Infinity;
  let weight = Math.min(ceiling, est1RM * phaseIntensity * progressionMultiplier * expMult);

  // Step 7: Deload — 75% of working weight (25% reduction, not 30%)
  if (isDeloadWeek(weekNumber, totalWeeks)) {
    weight *= 0.75;
  }

  // Step 8: Apply floor — prevents absurdly light weights
  const floor = getMinimumWeight(exercise, experience, userBase, baseWeight);
  if (!isDeloadWeek(weekNumber, totalWeeks)) {
    weight = Math.max(weight, floor);
  }

  // Step 9: Cap to equipment limits
  weight = capToEquipment(weight, exercise, equipmentDetails);

  // Step 10: Round to nearest practical increment
  if (exercise.category === 'kettlebell' && equipmentDetails?.kettlebell?.weights) {
    // Select a real bell. The generic minimum below must not invent a heavier one.
    const kbWeights = String(equipmentDetails.kettlebell.weights).split(',').map(Number).filter(w => w > 0 && w <= ceiling).sort((a, b) => a - b);
    if (kbWeights.length > 0) {
      weight = kbWeights.reduce((prev, curr) => Math.abs(curr - weight) < Math.abs(prev - weight) ? curr : prev);
      return `${weight} lb`;
    }
    return 'Choose lighter load';
  } else if (weight <= 25) {
    // Light weights: round to nearest 2.5 lb for visible progression
    weight = Math.round(weight / 2.5) * 2.5;
  } else {
    weight = Math.round(weight / 5) * 5;
  }

  // Equipment practical minimums — machines/cables can't go below their starting weight
  const EQUIP_MINIMUMS = {
    machine: 10,   // most machine stacks start at 10-20 lb
    cable: 5,      // cable stacks start at 5-10 lb
    barbell: 45,   // empty bar
    dumbbell: 5,   // lightest DB
    kettlebell: 15, // lightest common KB
    bodyweight: 0,
  };
  const equipMin = EQUIP_MINIMUMS[exercise.category] || 5;
  weight = Math.max(equipMin, weight);
  if (weight > ceiling) {
    const step = ceiling <= 25 ? 2.5 : 5;
    weight = Math.floor(ceiling / step) * step;
    if (!weight) return 'Choose lighter load';
  }
  // A fixed dumbbell or barbell maximum may fall between rounding increments.
  weight = capToEquipment(weight, exercise, equipmentDetails);

  return `${weight} lb`;
}

// Experience-aware minimum weights — prevents goblet squat at 15 lb for intermediate lifters
function getMinimumWeight(exercise, experience, userBase, baseWeight) {
  const cat = exercise.category;

  // If we have working weights, floors are based on them
  if (userBase) return userBase * 0.50;

  // Generic floors by experience and equipment type
  const floors = {
    beginner:     { barbell: 25, dumbbell: 10, kettlebell: 15, bodyweight: 0 },
    intermediate: { barbell: 45, dumbbell: 20, kettlebell: 25, bodyweight: 0 },
    advanced:     { barbell: 65, dumbbell: 30, kettlebell: 35, bodyweight: 0 },
    elite:        { barbell: 95, dumbbell: 40, kettlebell: 45, bodyweight: 0 },
  };

  const floor = floors[experience]?.[cat] || floors.intermediate?.[cat] || 10;
  // An experience label alone should not turn a light dumbbell into a heavy one.
  return cat === 'dumbbell' ? Math.min(floor, baseWeight) : floor;
}

// Cap weight to equipment limits
function capToEquipment(weight, exercise, equipmentDetails) {
  if (!equipmentDetails) return weight;
  const cat = exercise.category;

  if (cat === 'barbell' && equipmentDetails.barbell?.maxWeight) {
    const max = parseFloat(equipmentDetails.barbell.maxWeight);
    if (weight > max) weight = max;
  }
  if (cat === 'dumbbell' && equipmentDetails.dumbbells?.maxWeight) {
    const max = parseFloat(equipmentDetails.dumbbells.maxWeight);
    if (weight > max) weight = max;
  }
  return weight;
}

// ═══════════════════════════════════════════════════════════════
// Sets, Reps & Tempo
// ═══════════════════════════════════════════════════════════════

function prescribedReps(exercise, reps, taper = false) {
  // The seed's “Max hold” needs a concrete time for a planned set.
  if (exercise.id === 'plate_pinch') return '15s';
  const target = String(exercise.default_reps || '').trim();
  if (!target || /^\d+$/.test(target)) return String(reps);
  // Reduce counts during race prep without losing per-side instructions.
  if (taper && /^\d+\s+(?:ea|each|alt)\b/i.test(target))
    return target.replace(/^\d+/, n => String(Math.min(Number(n), reps)));
  // A carry distance, timed hold or crossing is already a complete target.
  return target;
}

export function calculateSetsReps(exercise, weekNumber, phase, bodyCompGoal, sessionMinutes, targetSets, totalWeeks) {
  const bodyComp = getBodyCompParams(bodyCompGoal);
  const isCompound = exercise.is_compound;
  const session = sessionMinutes || 60;

  // Race prep: fixed reduced volume
  if (phase === 'race_prep') {
    const sets = isCompound && !isDeloadWeek(weekNumber, totalWeeks) ? 3 : 2;
    const reps = isCompound ? 5 : 8;
    return { sets: `${sets}`, reps: prescribedReps(exercise, reps, true) };
  }

  const mesoPhase = getMesocyclePhase(weekNumber);
  const repRange = isCompound ? bodyComp.compoundReps : bodyComp.accessoryReps;
  const setRange = isCompound ? bodyComp.compoundSets : bodyComp.accessorySets;

  // Reps FIXED per phase — weight is the progression variable, not reps
  // Foundation: higher reps (10 compound, 12 isolation) for movement learning
  // Build: moderate reps (8 compound, 10 isolation) for strength building
  // Peak: lower reps (6 compound, 8 isolation) for peak expression
  const PHASE_REPS = {
    foundation: { compound: 10, isolation: 12 },
    build:      { compound: 8,  isolation: 10 },
    peak:       { compound: 6,  isolation: 8 },
  };

  // Phase-aware rest: heavier phases need longer rest for recovery
  // This is exported separately via getRestForPhase() for the builder
  const phaseReps = PHASE_REPS[phase] || PHASE_REPS.foundation;
  let reps = isCompound ? phaseReps.compound : phaseReps.isolation;

  // Sets: from time budget calculator, or range minimum
  const weekInPhase = weekNumber % 4 || 4;
  let sets = targetSets || setRange[0];

  // Minimum sets by goal — hypertrophy needs 3 sets minimum
  const MIN_SETS_BY_GOAL = { bulk: 3, build_muscle: 3, get_stronger: 3, cut: 2, maintain: 2, endurance: 2 };
  const goalMin = MIN_SETS_BY_GOAL[bodyCompGoal] || 2;

  // Session duration cap — but never below goal minimum
  if (session <= 60 && sets > 3) sets = 3;
  if (session <= 45 && sets > 3) sets = 3; // keep at 3 for muscle goals, reduce exercise count instead
  sets = Math.max(sets, goalMin);

  // Deload: fewer sets, lower reps
  // Deload: reduce sets, keep reps at phase working range (never below 8)
  if (isDeloadWeek(weekNumber, totalWeeks)) {
    sets = 2;
    reps = Math.max(8, reps); // never below 8 reps on deload — 2×4 is meaningless
  }

  return { sets: `${sets}`, reps: prescribedReps(exercise, reps) };
}

export function getTempoForExercise(exercise, weekNumber) {
  if (!exercise.is_compound) return null; // only prescribe tempo for compounds

  const mesoPhase = getMesocyclePhase(weekNumber);
  const stimulus = STIMULUS_TYPES[mesoPhase.defaultStimulus];
  return stimulus?.tempo || null;
}

// ═══════════════════════════════════════════════════════════════
// Phase-Aware Rest Times (for main compound lifts)
// ═══════════════════════════════════════════════════════════════

const PHASE_REST = {
  foundation: '45-60s',   // 3x10 — lighter weight, shorter rest
  build:      '60-90s',   // 3x8  — moderate weight
  peak:       '90-120s',  // 3x6  — heavy, needs full recovery
  race_prep:  '90-120s',  // 3x5  — heavy on main lifts
};

export function getRestForPhase(phase, isCompound = true) {
  if (!isCompound) return '30-45s'; // accessories always short rest
  return PHASE_REST[phase] || PHASE_REST.foundation;
}

// Near-Cap Strategy: when prescribed weight is within 15% of equipment max,
// use tempo/pause reps or AMRAP last set instead of adding weight
export function getNearCapStrategy(prescribedWeight, equipmentMax) {
  if (!equipmentMax || prescribedWeight < equipmentMax * 0.85) return null;
  if (prescribedWeight >= equipmentMax) {
    return { type: 'amrap_last_set', notes: `AMRAP last set at ${equipmentMax} lb — tempo 3-1-1` };
  }
  return { type: 'tempo', notes: `Tempo 3-1-1 (3s down, 1s pause, 1s up)` };
}

// Run Parameters
// ═══════════════════════════════════════════════════════════════

export function calculateRunParams(weekNumber, phase, totalWeeks, targetDistance) {
  const target = targetDistance || 6.2; // Default to 10K / Spartan Super distance
  const baseDistance = Math.max(1.5, target * 0.25); // Start at 25% of target
  const peakDistance = target * 1.10; // Build beyond race distance — overshoot so race feels manageable
  const progress = Math.min(1, (weekNumber - 1) / Math.max(1, totalWeeks - 3)); // Peak 3 weeks before end
  let distance = baseDistance + (peakDistance - baseDistance) * progress;

  // Race prep: taper down but not below 50% of target
  if (phase === 'race_prep') {
    const weeksLeft = totalWeeks - weekNumber;
    distance = target * (0.50 + weeksLeft * 0.08); // Week before race = ~50%, earlier = ~65%
  }

  // Deload: 50% of current distance, capped at 2 mi — a real recovery week
  const isDeload = isDeloadWeek(weekNumber, totalWeeks);
  if (isDeload) distance = Math.min(distance * 0.50, 2.0);

  // Round to nearest 0.5 for easy measurement
  distance = Math.round(distance * 2) / 2;

  // Deload intervals: halve the rounds and drop intensity label
  const baseIntervals = weekNumber <= 4 ? 4 : weekNumber <= 8 ? 6 : weekNumber <= 12 ? 8 : 6;
  const intervals = isDeload ? Math.max(2, Math.floor(baseIntervals / 2)) : baseIntervals;

  return {
    distance: `${distance} mi`,
    intervals,
    paceType: isDeload ? 'EASY' : phase === 'foundation' ? 'EASY' : phase === 'build' ? 'MODERATE' : phase === 'peak' ? 'RACE PACE' : 'TAPER',
  };
}

// ═══════════════════════════════════════════════════════════════
// RPE Autoregulation
// ═══════════════════════════════════════════════════════════════

// Ratios apply to the exact catalog movement. A dumbbell target is per hand.
// Keep unfamiliar implements and variations on the scaled seed until logged.
const WORKING_LOADS = {
  bench_press: ['bench', 1],
  back_squat: ['squat', 1],
  deadlift: ['deadlift', 1],
  overhead_press: ['overhead_press', 1],
  barbell_row: ['row', 1],

  incline_bench: ['bench', 0.80],
  incline_machine_press: ['bench', 0.80],
  floor_press: ['bench', 0.85],
  db_bench_press: ['bench', 0.50],
  db_incline_press: ['bench', 0.80 / 2],
  db_floor_press: ['bench', 0.85 / 2],
  db_fly: ['bench', 0.30],

  front_squat: ['squat', 0.80],
  db_goblet_squat: ['squat', 0.55],
  kb_goblet_squat: ['squat', 0.55],
  split_squat: ['squat', 0.40 / 2],
  db_lunges: ['squat', 0.40 / 2],
  leg_press: ['squat', 1.20],

  sumo_deadlift: ['deadlift', 0.95],
  romanian_deadlift: ['deadlift', 0.65],
  db_romanian_deadlift: ['deadlift', 0.65 / 2],
  trap_bar_deadlift: ['deadlift', 0.95],
  hip_thrust: ['deadlift', 0.80],
  good_morning: ['deadlift', 0.45],
  kb_swings: ['deadlift', 0.35],

  push_press: ['overhead_press', 1.15],
  db_push_press: ['overhead_press', 1.15 / 2],
  db_shoulder_press: ['overhead_press', 0.50],
  db_arnold_press: ['overhead_press', 0.50],
  lateral_raise: ['overhead_press', 0.25],
  cable_lateral_raise: ['overhead_press', 0.25],
  face_pulls: ['overhead_press', 0.25],
  db_reverse_fly: ['overhead_press', 0.25],

  db_row: ['row', 0.55],
  chest_supported_row: ['row', 0.85 / 2],
  db_seal_row: ['row', 0.85 / 2],
  cable_row: ['row', 0.80],
  single_arm_cable_row: ['row', 0.80 / 2],
  machine_row: ['row', 0.90],

  power_clean: ['deadlift', 0.60],
  hang_clean: ['deadlift', 0.60],
  db_hang_clean: ['deadlift', 0.60 / 2],
  clean_and_jerk: ['deadlift', 0.55],
  snatch: ['deadlift', 0.50],
  push_jerk: ['overhead_press', 1.25],

  bicep_curl: ['bench', 0.25],
  hammer_curl: ['bench', 0.25],
  preacher_curl: ['bench', 0.25],
  concentration_curl: ['bench', 0.25],
  cable_bicep_curl: ['bench', 0.25],
  cable_curl: ['bench', 0.25],
  skull_crushers: ['bench', 0.30],
  overhead_tricep_ext: ['bench', 0.30],
  cable_tricep_pushdown: ['bench', 0.30],
  tricep_pushdown: ['bench', 0.30],
};

function getUserBaseWeight(exercise, workingWeights) {
  const reference = WORKING_LOADS[exercise.id];
  if (!workingWeights || !Array.isArray(reference)) return null;
  const [key, ratio] = reference;
  let pounds = parseFloat(workingWeights[key]);
  if (key === 'row' && !(pounds > 0)) pounds = parseFloat(workingWeights.bench) * 0.85;
  return Number.isFinite(pounds) && pounds > 0 ? pounds * ratio : null;
}

export function adjustWeightByRpe(currentWeight, rpe, targetRpe = 8) {
  // RPE feedback: Too Easy (5-6), Just Right (7-8), Tough (9), Failed (10)
  const diff = rpe - targetRpe;
  if (diff <= -2) return Math.round((currentWeight * 1.05) / 5) * 5; // too easy, add 5%
  if (diff === -1) return Math.round((currentWeight * 1.025) / 5) * 5; // slightly easy
  if (diff === 0) return currentWeight; // just right
  if (diff === 1) return Math.round((currentWeight * 0.95) / 5) * 5; // tough, reduce 5%
  return Math.round((currentWeight * 0.90) / 5) * 5; // failed, reduce 10%
}

// ═══════════════════════════════════════════════════════════════
// Exercise Sequencing Rules
// ═══════════════════════════════════════════════════════════════

export const SEQUENCING_RULES = {
  // Power/explosive before strength before isolation
  orderPriority: {
    power: 1,       // plyometrics, olympic lifts
    compound: 2,    // squats, deadlifts, presses
    accessory: 3,   // isolation, machines
    core: 4,        // ab work
    conditioning: 5, // cardio, WODs
  },
  // Don't stack these back-to-back
  gripIntensive: ['deadlift', 'row', 'pull_up', 'farmer_walk', 'hang', 'clean', 'snatch', 'kb_swing'],
  // Warmup should prime these patterns
  warmupPatterns: {
    overhead: ['band_pull_apart', 'shoulder_dislocate', 'light_press', 'thoracic_rotation'],
    squat: ['hip_circle', 'goblet_squat', 'ankle_mobility', 'air_squat'],
    hinge: ['hip_hinge', 'glute_bridge', 'hamstring_sweep', 'rdl_light'],
    push: ['push_up', 'band_pull_apart', 'shoulder_rotation', 'light_press'],
    pull: ['band_pull_apart', 'scap_pull_up', 'lat_stretch', 'light_row'],
  },
};
