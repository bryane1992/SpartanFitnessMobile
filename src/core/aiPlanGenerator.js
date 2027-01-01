import { getBenchmarks, standaloneWod, wodMinutes } from './benchmarkPlan';
import { conditioningMode, scheduleConditioning, mixedCircuit, focusedWod } from './conditioning';
import { localDay, addDays, validateStart, weekSlots, weekday } from './planDates';
// The public function name is retained for existing callers and saved plans.
import {programPools,rotate,trainingCatalog,validateProgramDay} from './trainingCatalog';
import { calculatePhases, getPhaseForWeek, isDeloadWeek, deloadFocus } from './phaseCalculator';
import {canScheduleRun,runningOnly,makeRunPlan} from './runPlan';
import { calculateWeight, observedLoadLimits, calculateSetsReps, getBodyCompParams, getMesocyclePhase, getRestForPhase, getNearCapStrategy, STIMULUS_TYPES } from './progressionRules';
import { savePlanDay, savePlanBlock, savePlanExercise, getWodsFromDb, updateBlockRunType, savePlanRationales } from '../data/database';
import { getRaceRequirements, getRaceDistance } from './raceRequirements';
import { detectArchetype, adjustArchetypeForEquipment } from './archetypes';
import { buildExerciseMenu, buildWodMenu } from './menuBuilder';
import { seedExercises, getMovementPattern } from '../data/exerciseSeed';
import { getWodMetadata } from '../data/wodSeed';
import { getDefaultDayConfigs } from './dayTemplates';
import { capacity,startingDose } from './fitnessAssessment';
import { movementPractice,practiceName } from './movementPractice';
import { rebuildUpcoming,saveProfileGear } from './scheduleChanges';
import { stepFor } from './loadFeedback';
import { orderForRecovery } from './weeklyRecovery';
import { bodyweightSplit,bodyweightDose,strengthMinutes } from './bodyweightStrength';

export async function generateAIPlan(userProfile, onStatus, previous = null, replaceId = null, upcomingFrom = null) {
  const ability=capacity(userProfile);
  if (upcomingFrom) validateStart(upcomingFrom);
  else if (!previous) {
    const day = validateStart(userProfile.planStartDate ?? localDay(), userProfile.hasRaceDate ? userProfile.eventDate || '' : null);
    userProfile = {...userProfile, planStartDate:day};
  }
  if (onStatus) onStatus('Analyzing your goals...');
  const savedProfile=userProfile;
  const styles=userProfile.workoutStyles || [userProfile.workoutStyle];
  if (styles.length===1 && styles[0]==='bodyweight') {
    userProfile={...userProfile,equipment:['outdoor'],equipmentDetails:{}};
  }

  // Step 1: Detect archetype (deterministic)
  let archetype = detectArchetype(userProfile);
  archetype = adjustArchetypeForEquipment(archetype, userProfile.equipment);
  console.log(`[Training] Archetype: ${archetype.archetype} (${archetype.label})`);

  // Step 2: Build filtered menus (deterministic)
  const runOnly=runningOnly(userProfile);
  if (runOnly && !canScheduleRun(userProfile)) throw Error('Running is excluded. Check your running preferences and walking assessment.');
  const mode=runOnly?'off':conditioningMode(userProfile,archetype);
  if (['mixed','only','custom'].includes(mode)) {
    if (mode==='mixed') userProfile={...userProfile,workoutStyles:[...new Set([...(userProfile.workoutStyles || []),'hybrid'])]};
    archetype={...archetype,conditioningStyle:'wod'};
  }
  let exerciseMenu, wodMenu;
  try {
    exerciseMenu = buildExerciseMenu(userProfile, archetype);
    wodMenu = buildWodMenu(userProfile, archetype);
    console.log(`[Training] Exercise menu: ${exerciseMenu.length} exercises, WOD menu: ${wodMenu.length} WODs`);
    console.log(`[Training] WOD menu IDs: ${wodMenu.map(w => `${w.id}(${w.tier})`).join(', ')}`);
  } catch (menuErr) {
    console.error('[Training] Menu building failed:', menuErr.message);
    throw new Error('Failed to build exercise menu — please try again. (' + menuErr.message + ')');
  }

  // Step 3: Race requirements
  const raceReqs = getRaceRequirements(userProfile);
  const targetDistance = getRaceDistance(userProfile);

  // Step 4: Get day structure
  const goals = (userProfile.goals || [userProfile.goal || '']).map(g => g.toLowerCase());
  const equip = (userProfile.equipment || []).map(e => e.toLowerCase());
  const hasBarbell = equip.some(e => /barbell|squat.?rack/i.test(e));
  const hasSpartanGoal = !!raceReqs || goals.some(g => /spartan|obstacle|athletic/i.test(g));
  const daysPerWeek = userProfile.trainingDaysPerWeek || 5;
  const templates = getDefaultDayConfigs(daysPerWeek, goals, hasBarbell, hasSpartanGoal, archetype, equip);
  const dayConfigs = Array.from({length:daysPerWeek},(_,i)=>({...templates[i%templates.length]}));

  // Step 5: Determine run eligibility
  const notes = (userProfile.additionalNotes || '').toLowerCase();
  const hasExplicitRunGoal = runOnly || raceReqs || /endurance|athletic|spartan|race|marathon|10k|5k|\brun(?:ning|s)?\b/i.test(goals.join(' ') + ' ' + notes);
  const shouldHaveRuns = mode!=='only' && !!hasExplicitRunGoal && canScheduleRun(userProfile);
  if (runOnly) {
    for (let i=0;i<daysPerWeek;i++) {
      const type=i===daysPerWeek-1?'long_run':i===0 && daysPerWeek>=3?'intervals':'easy';
      dayConfigs[i]={type:'run',runOnly:true,primary_patterns:[],secondary_patterns:[],run:{type}};
    }
  }

  // Apply run constraints to day configs
  for (const day of dayConfigs) {
    if (!shouldHaveRuns && day.run) {
      day.run = null;
      if (!day.wod) day.wod = { type: 'CIRCUIT' };
      // If the day had no lifting patterns (was a pure run day), give it full-body patterns
      // so expandPool can find exercises from the menu — otherwise the day starves (warmup only)
      if (!day.primary_patterns || day.primary_patterns.length === 0) {
        day.primary_patterns = ['horizontal_push', 'horizontal_pull'];
        day.secondary_patterns = day.secondary_patterns?.length ? day.secondary_patterns : ['core'];
      }
    }
  }
  // Ensure long run for racers
  if (shouldHaveRuns && !runOnly) {
    if (!dayConfigs.some(d => d.run?.type === 'long_run')) {
      dayConfigs[dayConfigs.length - 1].run = { type: 'long_run', label: 'LONG RUN' };
    }
    if (dayConfigs.filter(d => d.run).length < 2) {
      const midIdx = Math.floor(daysPerWeek / 2);
      if (!dayConfigs[midIdx].run) dayConfigs[midIdx].run = { type: 'intervals', label: 'INTERVALS' };
    }
  }

  // Step 5b: Reorder days based on user notes (e.g. "no legs Monday")
  const userNotes = (userProfile.additionalNotes || '').toLowerCase();
  const trainingDayNames = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
  const noLegsMatch = userNotes.match(/no\s+(?:legs?|lower|squat)\s+(?:on\s+)?(\w+day)/i);
  const weekdays=userProfile.trainingDays || dayConfigs.map((_,i)=>i);
  const avoidLower=noLegsMatch ? trainingDayNames.indexOf(noLegsMatch[1]) : -1;
  // A new plan may borrow the next training slot to start on a day off.
  // Apply that day's restriction to the borrowed slot before choosing lifts.
  const borrowed=avoidLower>=0 && !previous && weekday(userProfile.planStartDate)===avoidLower &&
    !weekdays.includes(avoidLower) ? weekSlots(userProfile.planStartDate,weekdays,true)[0] : -1;
  const ordered=orderForRecovery(dayConfigs,weekdays,borrowed>=0?weekdays[borrowed]:avoidLower);
  dayConfigs.splice(0,dayConfigs.length,...ordered);
  if (onStatus) onStatus('Designing your program...');

  const gentle=ability.walk==='short' || ability.avoidFloor || ['support','none'].includes(ability.squat) ||
    ['none','few','some','wall','knees','incline'].includes(userProfile.assessment?.push) ||
    ability.pull==='few' || ['new','break'].includes(ability.recent);
  scheduleConditioning(dayConfigs,mode,userProfile.experience==='beginner' || archetype.exerciseComplexity==='simple' || gentle,userProfile);
  // Keep a useful strength block even when the split's nominal patterns need gear
  // or a movement the athlete cannot do. Choose only from this person's menu.
  const simpleKit=!equip.some(e=>/^(barbell|dumbbells|cables|machines|squat_rack)$/.test(e));
  const split=bodyweightSplit(userProfile,ability,exerciseMenu,dayConfigs,weekdays,borrowed>=0?weekdays[borrowed]:avoidLower);
  if (split) dayConfigs.splice(0,dayConfigs.length,...split);
  else if (gentle || simpleKit) {
    const options=[ability.variant,ability.squat==='support'?'supported_squat':'air_squats','glute_bridge','calf_raise_bodyweight']
      .filter(id=>exerciseMenu.some(e=>e.id===id));
    dayConfigs.forEach((day,i)=>{
      if (day.run) return;
      const usable=exerciseMenu.some(e=>day.primary_patterns?.includes(e.pattern) && trainingCatalog[e.id]?.eligibleBlocks.includes('strength'));
      const hingeMissing=day.primary_patterns?.includes('hinge') && !exerciseMenu.some(e=>e.pattern==='hinge' && e.equipment!=='bodyweight');
      if (!usable || simpleKit && (ability.restricted || hingeMissing)) {
        const fallback=rotate(options,i).slice(0,2).map(id=>trainingCatalog[id].pattern);
        if (fallback.length) day.primary_patterns=[...new Set([...fallback,...(day.primary_patterns||[])])];
      }
    });
  }

  // Recompute from the current profile on every extension, including pre-v6 plans.
  const selections=programPools(dayConfigs,exerciseMenu,archetype);
  if (onStatus) onStatus('Building your workouts...');

  const { getDatabase, deletePlan } = require('../data/database');
  const db = await getDatabase();
  let result;
  await db.withTransactionAsync(async () => {
    const {getActiveInjuries}=require('../data/database');
    if ((await getActiveInjuries()).length) throw Error('Review active injury flags with Charlie before generating a new schedule. Your existing plan is unchanged.');
    const build=window=>buildProgram(selections,dayConfigs,userProfile,exerciseMenu,wodMenu,targetDistance,
      shouldHaveRuns,archetype,onStatus,window,replaceId,upcomingFrom);
    result=upcomingFrom ? await rebuildUpcoming(db,replaceId,upcomingFrom,(offset,start,dates)=>
      build({planId:generateUUID(),totalWeeks:offset,eventDate:start,phases:[],dates})) : await build(previous);
    if (replaceId && replaceId !== result.planId) await deletePlan(replaceId);
    if (!previous) await saveProfileGear(savedProfile);
    await db.runAsync('INSERT OR REPLACE INTO plan_activation (id, metadata, profile) VALUES (1, ?, ?)', [JSON.stringify(result), JSON.stringify(savedProfile)]);
  });
  return result;
}

async function buildProgram(selections, dayConfigs, userProfile, exerciseMenu, wodMenu, targetDistance, shouldHaveRuns, archetype, onStatus, previous,replaceId,upcomingFrom) {
  const ability=capacity(userProfile);
  const planId = previous?.planId || generateUUID();
  const offset = previous?.totalWeeks || 0;
  const startDate = previous?.eventDate || userProfile.planStartDate;
  const hasRace = !!userProfile.hasRaceDate;
  const ongoing = !hasRace && userProfile.planWeeks === 0;
  const duration = ongoing ? 12 : userProfile.planWeeks ?? 16;
  if (!hasRace && ![3,4,8,12,16].includes(duration)) throw Error('Choose 3, 4, 8, 12, 16 weeks or ongoing training.');
  const eventDate = hasRace ? userProfile.eventDate : addWeeks(startDate, duration);
  if (hasRace && (!eventDate || !Number.isFinite(Date.parse(eventDate)) || eventDate < addWeeks(startDate,4) || eventDate > addWeeks(startDate,52))) {
    throw new Error('Choose a race 4 to 52 weeks from the start, or use ongoing training.');
  }
  const { totalWeeks, phases } = calculatePhases(startDate, eventDate, hasRace);
  const trainingDays = userProfile.trainingDays || Array.from({ length: userProfile.trainingDaysPerWeek || 5 }, (_, i) => i);
  const sessionMinutes = parseInt(userProfile.sessionDuration) || 60;

  // Sanitize working weights — reset any that exceed equipment max (corrupted by coach)
  const sanitizedProfile = { ...userProfile, workingWeights:{...userProfile.workingWeights} };
  if (sanitizedProfile.workingWeights && sanitizedProfile.equipmentDetails) {
    const ed = sanitizedProfile.equipmentDetails;
    const barbellMax = ed.barbell?.maxWeight ? parseFloat(ed.barbell.maxWeight) : null;
    const dbMax = ed.dumbbells?.maxWeight ? parseFloat(ed.dumbbells.maxWeight) : null;
    for (const [lift, weight] of Object.entries(sanitizedProfile.workingWeights)) {
      const w = parseFloat(weight);
      // All barbell lifts: bench, squat, deadlift, ohp, row
      if (barbellMax && w > barbellMax) {
        console.log(`[PlanV5] Reset corrupted working weight: ${lift} ${w} lb → ${barbellMax} lb (exceeds barbell max)`);
        sanitizedProfile.workingWeights[lift] = barbellMax;
      }
    }
  }

  const limits=new Map();
  const historyEnd=upcomingFrom || startDate;
  if (previous || replaceId) {
    const {getDatabase}=require('../data/database');
    const db=await getDatabase();
    const rows=await db.getAllAsync(
      'SELECT e.exercise_id,e.is_completed,e.actual_reps,e.actual_weight,e.reps,e.sets,e.logged_sets,e.weight,d.title,d.date,d.week_number FROM plan_exercises e '+
      'JOIN plan_blocks b ON b.id=e.plan_block_id JOIN plan_days d ON d.id=b.plan_day_id '+
      "WHERE d.plan_id=? AND d.date>=? AND d.date<? AND d.is_rest_day=0 AND b.name IN ('MAIN LIFTS','STRENGTH','ACCESSORIES','ARM BLASTER') "+
      'AND e.is_completed=1 AND e.actual_weight IS NOT NULL ORDER BY d.date DESC,e.id DESC',
      [replaceId || planId,addDays(historyEnd,-56),historyEnd]);
    for (const [id,value] of observedLoadLimits(rows)) limits.set(id,value);
  }
  let returnCut=0;
  const prescribed=(ex,week,phase,goal)=>{
    if (/^(wall_balls|ball_slams)$/.test(ex.id)) return 'Available ball';
    let value=calculateWeight(ex,week,phase,goal,userProfile.experience,sanitizedProfile.equipmentDetails,
      sanitizedProfile.workingWeights,userProfile.sex,totalWeeks);
    const limit=limits.get(ex.id);
    if (returnCut && parseFloat(value)>0 && ['barbell','dumbbell','cable','machine','kettlebell'].includes(ex.category)) {
      const base=Math.min(parseFloat(value),limit ?? Infinity);
      const step=stepFor(base);
      const lower=Math.floor(base*(1-returnCut)/step)*step;
      value=lower>0 ? lower+' lb' : 'Choose lighter load';
    }
    if (ex.category==='kettlebell' && userProfile.equipmentDetails?.kettlebell?.weights) {
      const available=String(userProfile.equipmentDetails.kettlebell.weights).split(',').map(Number)
        .filter(n=>n>0 && n<=parseFloat(value));
      return available.length ? Math.max(...available)+' lb' : 'Choose lighter load';
    }
    return ['barbell','dumbbell','cable','machine'].includes(ex.category) && parseFloat(value)>limit ? limit+' lb' : value;
  };

  // Build exercise lookup from seed
  const allowedAll=new Set(buildExerciseMenu(userProfile,archetype,true).map(e=>e.id));
  const patternsByDay=new Map();
  const allExercises = seedExercises().filter(e=>allowedAll.has(e.id));
  const exerciseById = {};
  for (const ex of allExercises) exerciseById[ex.id] = ex;

  // Build WOD lookup
  const allWods = await getWodsFromDb().catch(() => []);
  const wodById = {};
  for (const w of allWods) wodById[w.id] = w;

  // WOD pool — expand based on user's equipment for maximum variety
  let wodPool = (selections.wodPool || []).filter(id => wodById[id]);

  // Build equipment set for WOD filtering
  const userEquipForWods = new Set((userProfile.equipment || []).map(e => e.toLowerCase()));
  userEquipForWods.add('bodyweight'); // everyone has bodyweight

  // Expand pool from ALL available WODs that match user's equipment
  if (wodPool.length < 15) {
    const equipMap = { dumbbells: 'dumbbell', barbell: 'barbell', kettlebell: 'kettlebell', pull_up_bar: 'pull_up_bar', bands: 'band', outdoor: 'outdoor', rings: 'rings', jump_rope: 'jump_rope', wall_ball: 'wall_ball', medicine_ball: 'medicine_ball' };
    const mappedEquip = new Set();
    userEquipForWods.forEach(eq => { if (equipMap[eq]) mappedEquip.add(equipMap[eq]); });
    mappedEquip.add('bodyweight');

    for (const wod of allWods) {
      if (wodPool.includes(wod.id) || !wodMenu.some(item => item.id === wod.id)) continue;
      // Check if WOD's equipment field is available
      let equipField = wod.equipment;
      if (typeof equipField === 'string') { try { equipField = JSON.parse(equipField); } catch { equipField = []; } }
      const wodEquip = Array.isArray(equipField) ? equipField : [];
      const canDo = wodEquip.length === 0 || wodEquip.every(e => mappedEquip.has(e) || userEquipForWods.has(e));
      if (!canDo) continue;

      // Movement-level equipment check — WOD equipment fields are often empty
      // but movements require specific gear (rope climb, barbell squat, rower, etc.)
      let movArr = wod.movements;
      if (typeof movArr === 'string') { try { movArr = JSON.parse(movArr); } catch { movArr = []; } }
      const movText = (Array.isArray(movArr) ? movArr.join(' ') : '').toLowerCase();
      let movementOk = true;
      if (/rope.?climb/i.test(movText) && !userEquipForWods.has('rope')) movementOk = false;
      if (/back.?squat|front.?squat.*barbell|barbell.*squat/i.test(movText) && !userEquipForWods.has('barbell') && !userEquipForWods.has('squat_rack')) movementOk = false;
      if (/handstand.?push|hspu/i.test(movText)) { if (!userEquipForWods.has('wall') && !userEquipForWods.has('outdoor')) movementOk = false; }
      if (/row\s*\d+.*meter|rower|rowing/i.test(movText) && !userEquipForWods.has('cardio_machines')) movementOk = false;
      if (/wall.?ball/i.test(movText) && !userEquipForWods.has('wall_ball')) movementOk = false;
      if (/barbell|clean.?and.?jerk|snatch.*\d+.*lb|power.?clean/i.test(movText) && !userEquipForWods.has('barbell')) movementOk = false;
      if (!movementOk) continue;

      wodPool.push(wod.id);
      if (wodPool.length >= 30) break;
    }
  }

  // Pre-filter WOD pool for beginners — remove dangerous WODs before the weekly loop
  // This prevents fallback code from ever selecting them
  // Check BOTH archetype complexity AND experience level (general_fitness beginners need safety too)
  const isBeginnerProfile = archetype?.exerciseComplexity === 'simple' || userProfile.experience === 'beginner' || ability.restricted;
  if (isBeginnerProfile) {
    const beforeCount = wodPool.length;
    wodPool = wodPool.filter(id => {
      const w = wodById[id];
      if (!w) return false;
      // Duration cap: no 20+ min WODs for beginners
      const timeFields = [w.estimated_time, w.estimatedTime, w.time_cap, w.timeCap].filter(Boolean);
      let estTime = 10;
      for (const tf of timeFields) { const parsed = parseInt(String(tf)); if (!isNaN(parsed) && parsed > estTime) estTime = parsed; }
      if (estTime > 20) return false;
      // Movement safety: no Olympic, gymnastics, or heavy barbell
      let movArr = w.movements;
      if (typeof movArr === 'string') { try { movArr = JSON.parse(movArr); } catch { movArr = []; } }
      const movText = (Array.isArray(movArr) ? movArr.join(' ') : '').toLowerCase();
      if (/clean|snatch|jerk|thruster|power.?clean|hang.?clean/i.test(movText)) return false;
      if (/deadlift.*\d+|deadlift.*lb|deadlift.*kg|\d+.*deadlift/i.test(movText)) return false;
      if (/handstand|muscle.?up|ring.?dip|toes.?to.?bar|chest.?to.?bar|kipping|rope.?climb/i.test(movText)) return false;
      if (/pistol.?squat/i.test(movText)) return false;
      return true;
    });
    console.log(`[PlanV5] Beginner WOD pre-filter: ${beforeCount} → ${wodPool.length} WODs`);
  }

  // Apply the same equipment and ability constraints even to expanded and fallback pools.
  const allowedIds = new Set(exerciseMenu.map(ex => ex.id));
  wodPool = wodPool.filter(id => {
    const w = wodById[id];
    return Array.isArray(w?.movements) && w.movements.length && w.movements.every((m,i) => {
      const movement = fuzzyMatchWodMovement(parseWodMovement(m,w.scheme,i).name);
      return allowedIds.has(movement) && (shouldHaveRuns || movement !== 'easy_run');
    });
  });
  wodPool = rotate(wodPool.sort(),offset);
  selections.wodPool=[...wodPool];

  console.log(`[PlanV5] WOD pool: ${wodPool.length} WODs — ${wodPool.slice(0, 8).join(', ')}`);

  const benchmarks=isBeginnerProfile || !dayConfigs.some(d=>d.wod?.mixed) ? [] : getBenchmarks({
    profile:sanitizedProfile,catalog:wodById,menu:wodMenu,allowed:allowedIds,runs:shouldHaveRuns,
    build:buildWodExercises,minutes:sessionMinutes,
  });

  const recentlyUsed = new Set();
  const weeklyExerciseCount = {}; // track how many times each exercise appears per week
  const wodUsageCount = {}; // track how many times each WOD is used across the plan
  const MAX_WOD_REPEATS = 2; // no WOD should appear more than twice in any plan
  const wodRecentWindow = []; // last 8 WOD IDs assigned (4-week recency window)
  let heroWodCount = 0; // max 3 hero WODs across entire plan

  let lastRunDate=previous && trainingDays.includes(weekday(addDays(startDate,-1))) ? addDays(startDate,-1) : null;
  let previousLifts=new Set(),lastLiftDate=null;
  for (let week = 1; week <= totalWeeks; week++) {
    const phase = getPhaseForWeek(phases, week);
    if (!phase) continue;
    const weekStartDate = addDays(startDate, (week - 1) * 7);
    const mesoPhase = getMesocyclePhase(week);
    const stimulus = STIMULUS_TYPES[mesoPhase.defaultStimulus];
    const weeksFromEnd = totalWeeks - week;

    const displayPhase = phase.phase;

    const weekWodIdx = (week - 1) % Math.max(1, wodPool.length);
    const weekWodTypesUsed = []; // track WOD types used this week for variety
    const weekWodIdsUsed = []; // track WOD IDs used this week — no same WOD twice in one week
    // Reset weekly exercise frequency counter
    for (const key of Object.keys(weeklyExerciseCount)) weeklyExerciseCount[key] = 0;

    const slots = weekSlots(weekStartDate, trainingDays, week + offset === 1);
    for (let dayOfWeek = 0; dayOfWeek < 7; dayOfWeek++) {
      const date = addDays(weekStartDate, dayOfWeek);
      const appDay = weekday(date);
      const tdi = slots[dayOfWeek];

      if (tdi === -1) {
        await savePlanDay({ planId, date, dayOfWeek: appDay, weekNumber: offset + week, phase: displayPhase, title: 'REST DAY', focus: 'Recovery & mobility', color: '#333', emoji: '', isRestDay: true });
        continue;
      }

      const dayConfig = dayConfigs[tdi % dayConfigs.length];
      // A return ramp lasts at most three weeks. Ongoing extensions must not restart it.
      const weeksOff=userProfile.returnWeeks || (ability.recent==='break' ? 4 : 0);
      const returnStart=userProfile.returnDate || userProfile.planStartDate;
      const workoutDate=previous?.dates?.get((week+offset)+'-'+appDay) || date;
      const elapsed=Math.floor((Date.parse(workoutDate)-Date.parse(returnStart))/604800000);
      returnCut=elapsed>=0 ? Math.max(0,Math.min(3,Math.ceil(weeksOff/2))-elapsed)*0.05 : 0;
      const daySelection = (selections.days || [])[tdi % (selections.days || []).length] || {};

      // Day name — themed pools per pattern type, rotated by week for variety
      const DAY_NAME_POOLS = {
        // Push patterns
        chest:    ['CHEST WARS', 'IRON CHEST', 'PUSH AUTHORITY', 'BENCH HEAVY', 'CHEST SIEGE', 'PUSH PROTOCOL', 'CHEST DAY', 'PUSH DOMINANCE'],
        push:     ['PUSH AUTHORITY', 'CHEST SIEGE', 'IRON CHEST', 'PUSH PROTOCOL', 'PRESS HEAVY', 'CHEST WARS', 'PUSH DOMINANCE', 'BENCH HEAVY'],
        shoulder: ['BOULDER SHOULDERS', 'SHOULDER ASSAULT', 'DELTA FORCE', 'SHOULDER PUSH', 'OVERHEAD AUTHORITY', 'SHOULDER SIEGE', 'PRESS DAY', 'DELTA BUILD'],
        // Pull patterns
        back:     ['BACK ATTACK', 'ROW HARD', 'BACK BUILDER', 'PULL PROTOCOL', 'THICKNESS SESSION', 'BACK SIEGE', 'ROW HEAVY', 'PULL NATION'],
        pull:     ['PULL PROTOCOL', 'BACK ATTACK', 'ROW HARD', 'PULL NATION', 'BACK BUILDER', 'PULL SIEGE', 'ROW HEAVY', 'BACK SIEGE'],
        // Leg patterns
        leg:      ['LEG DAY HELL', 'SQUAT HEAVY', 'QUAD ANNIHILATION', 'LEG SIEGE', 'SQUAT PROTOCOL', 'LEG DAY ALPHA', 'QUAD DESTROYER', 'LEG AUTHORITY'],
        posterior:['POSTERIOR POWER', 'DEADLIFT HEAVY', 'POSTERIOR CHAIN', 'HINGE PROTOCOL', 'GLUTE & HAMSTRING', 'POSTERIOR SIEGE', 'HINGE HEAVY', 'DEAD SERIOUS'],
        // Special
        upper:    ['UPPER BODY ASSAULT', 'PUSH & PULL', 'UPPER SIEGE', 'PUSH PULL PROTOCOL', 'UPPER AUTHORITY', 'PUSH PULL HEAVY', 'UPPER DOMINATION', 'TOTAL UPPER'],
        lower:    ['LOWER BODY ASSAULT', 'LEG DAY HELL', 'LOWER SIEGE', 'SQUAT HEAVY', 'LOWER AUTHORITY', 'QUAD ANNIHILATION', 'LOWER DOMINATION', 'TOTAL LOWER'],
        full:     ['FULL SEND', 'TOTAL DOMINATION', 'NO MERCY', 'FULL BODY ASSAULT', 'TOTAL WARFARE', 'FULL SIEGE', 'NO DAYS OFF', 'TOTAL PROTOCOL'],
        power:    ['POWER HOUR', 'OLYMPIC COMPLEX', 'POWER PROTOCOL', 'EXPLOSIVE SESSION', 'POWER SIEGE', 'CLEAN & BUILD', 'POWER AUTHORITY', 'EXPLOSIVE POWER'],
        run:      ['ROAD WARRIOR', 'TEMPO PROTOCOL', 'SPRINT WARFARE', 'ENDURANCE SIEGE', 'INTERVAL HELL', 'SPEED PROTOCOL', 'RUN HEAVY', 'CARDIO ASSAULT'],
      };

      // Map primary pattern(s) to a name pool key
      const primaryPatterns = (dayConfig.primary_patterns || []).slice(0, 2);
      const DAY_TYPE_KEYS = {
        lower_a: 'lower', lower_b: 'lower', upper_a: 'upper', upper_b: 'upper',
      };
      const getPoolKey = () => {
        const typeKey = DAY_TYPE_KEYS[dayConfig.type];
        if (typeKey) return typeKey;
        const p0 = primaryPatterns[0] || '';
        const p1 = primaryPatterns[1] || '';
        if (p0 === 'squat' && p1 === 'horizontal_push') return 'full';
        if (p0 === 'squat' || p1 === 'squat') return p0 === 'hinge' || p1 === 'hinge' ? 'leg' : 'leg';
        if (p0 === 'hinge' || p1 === 'hinge') return 'posterior';
        if ((p0 === 'horizontal_push' || p1 === 'horizontal_push') && (p0 === 'horizontal_pull' || p1 === 'horizontal_pull')) return 'upper';
        if (p0 === 'horizontal_push' || p1 === 'horizontal_push') return 'chest';
        if (p0 === 'vertical_push' || p1 === 'vertical_push') {
          if (p0 === 'horizontal_pull' || p1 === 'horizontal_pull' || p0 === 'vertical_pull' || p1 === 'vertical_pull' || p0 === 'pull_up' || p1 === 'pull_up') return 'upper';
          return 'shoulder';
        }
        if (p0 === 'horizontal_pull' || p1 === 'horizontal_pull' || p0 === 'vertical_pull' || p1 === 'vertical_pull' || p0 === 'pull_up' || p1 === 'pull_up') return 'back';
        if (p0 === 'olympic') return 'power';
        return 'full';
      };
      const poolKey = getPoolKey();
      const pool = DAY_NAME_POOLS[poolKey] || DAY_NAME_POOLS.full;
      const deload = isDeloadWeek(week, totalWeeks);
      const bt = calculateBlockTimes(sessionMinutes, dayConfig, archetype?.archetype);
      const reduced = !!returnCut || deload || displayPhase==='race_prep';
      const bodyweight=dayConfig.bodyweightFocus;
      if (bodyweight) {
        bt.mainLiftCount=dayConfig.primary_patterns.length;
        bt.accessories=bt.accessoryCount=bt.armBlaster=0;
        bt.core=reduced ? 3 : sessionMinutes>=75 ? 8 : 6;
      }
      const lowerLift=bt.mainLiftCount>0 && primaryPatterns.some(p=>/hinge|squat|olympic/.test(p));
      const run=dayConfig.run && shouldHaveRuns && makeRunPlan({
        profile:userProfile,requested:dayConfig.run.type?.toLowerCase(),minutes:bt.run,week:week+offset,targetDistance,
        reduced:reduced || lowerLift || userProfile.exclusions?.includes('max_effort'),
        adjacent:lastRunDate===addDays(workoutDate,-1)
      });
      if (run && run.title!=='RECOVERY WALK') lastRunDate=workoutDate;
      if (run?.type==='INTERVALS' && lowerLift) {
        // Keep a beginner's walk/jog session separate from loaded leg work.
        bt.mainLifts=bt.mainLiftCount=bt.accessories=bt.accessoryCount=bt.armBlaster=0;
      }
      const practice=!dayConfig.wod && !dayConfig.run && bt.mainLiftCount>0 && movementPractice({
        menu:exerciseMenu,allowed:allowedAll,ability,week:week+offset,reduced,minutes:bt.mainLifts,
        session:(week+offset-1)*trainingDays.length+slots.slice(0,dayOfWeek).filter(slot=>slot!==-1).length,
      });
      const baseTitle = bodyweight ? bodyweight.toUpperCase()+' BODY + CORE'
        : practice ? practice.title : run && (!bt.mainLiftCount || !primaryPatterns.length) ? run.title : pool[(week * dayConfigs.length + tdi) % pool.length];
      const featured=dayConfig.wod?.mixed && dayConfig.wod.index===0 && !dayConfig.run &&
        (!dayConfig.wod.exact || dayConfig.wod.standalone) &&
        !returnCut && !deload && displayPhase!=='race_prep' && !isBeginnerProfile ? standaloneWod({
          week,totalWeeks,offset,minutes:sessionMinutes,experience:userProfile.experience,allowed:allowedIds,benchmarks,
        }) : null;
      const standalone=featured || (dayConfig.wod?.standalone && focusedWod({
        allowed:allowedIds,week:week+offset,index:dayConfig.wod.index,minutes:sessionMinutes,ability,
        beginner:isBeginnerProfile || !!returnCut,reduced:deload || displayPhase==='race_prep',
      }));
      const sessionTitle=standalone ? standalone.title : dayConfig.wod?.mixed
        ? (isBeginnerProfile && !dayConfig.wod.exact ? 'STRENGTH + CIRCUIT' : 'STRENGTH + WOD')
        : baseTitle;
      const title = deload
        ? `${sessionTitle} — DELOAD`
        : sessionTitle;
      const focusLabel = returnCut && !deload ? 'RETURN · Week '+(offset+week) : deload
        ? deloadFocus(displayPhase, offset + week)
        : displayPhase === 'race_prep'
        ? `TAPER \u2022 RACE PREP \u2022 Week ${offset + week}`
        : dayConfig.runOnly ? run.title+' · Week '+(offset+week)
        : `${mesoPhase.label} \u2022 ${stimulus.label} \u2022 Week ${offset + week}`;

      const dayId = await savePlanDay({ planId, date, dayOfWeek: appDay, weekNumber: offset + week, phase: displayPhase, title, focus: focusLabel, color: phase.color, emoji: '', isRestDay: false });

      const usedToday = new Set();
      let blockOrder = 0;
      const bodyCompGoal = userProfile.bodyCompGoal || 'maintain';
      const dayPatterns = [...(dayConfig.primary_patterns || []), ...(dayConfig.secondary_patterns || [])];

      if (returnCut) bt.sets=Math.min(bt.sets,2);
      if (dayConfig.run && !shouldHaveRuns) bt.run=0;

      if (standalone) {
        bt.warmup=5;
        bt.warmupCount=3;
      }

      // ── WARMUP — matched to day's movement patterns ──
      const hasJumpRope = (userProfile.equipment || []).includes('jump_rope');
      const hasBands = (userProfile.equipment || []).includes('resistance_bands') || (userProfile.equipment || []).includes('bands');
      const WARMUP_BY_FOCUS = {
        // Lower: glute activation + hip mobility + posterior chain + knee prep
        lower: [
          'glute_bridge', 'clam_shells', 'fire_hydrants', 'banded_lateral_walk',
          'hip_90_90', 'hip_flexor_stretch', 'samson_stretch', 'adductor_stretch',
          'cat_cow', 'cobra_stretch', 'hamstring_stretch',
          'terminal_knee_ext', 'knee_circles', 'cossack_squats',
          'air_squats', 'lunge_matrix', 'inchworm',
          ...(hasJumpRope ? ['jump_rope'] : []),
        ],
        // Upper: shoulder mobility + chest opening + thoracic + pressing prep
        upper: [
          'wall_angels', 'arm_circles', 'shoulder_ext_rotation', 'shoulder_int_rotation',
          'chest_doorway_stretch', 'thoracic_rotation',
          ...(hasBands ? ['band_pull_apart'] : []),
          'push_up_to_t', 'bear_crawl', 'inchworm',
        ],
        // Full body / WOD: balanced mix
        full: [
          'inchworm', 'air_squats', 'push_up_to_t', 'lunge_matrix',
          'hip_90_90', 'glute_bridge', 'arm_circles', 'wall_angels', 'cat_cow',
          ...(hasJumpRope ? ['jump_rope'] : []),
        ],
      };
      // Detect hinge-heavy days (deadlift focus) → prioritise hip/hamstring work
      const isHingeDay = dayPatterns.filter(p => p === 'hinge').length > dayPatterns.filter(p => p === 'squat').length;
      const warmupFocus = dayPatterns.some(p => ['squat', 'hinge'].includes(p)) ? 'lower'
        : dayPatterns.some(p => ['horizontal_push', 'horizontal_pull', 'vertical_push', 'vertical_pull'].includes(p)) ? 'upper' : 'full';
      // For hinge-dominant days, move posterior chain exercises to the front of the pool
      if (isHingeDay && warmupFocus === 'lower') {
        const hingeFirst = ['cat_cow', 'glute_bridge', 'hip_90_90', 'hamstring_stretch', 'cobra_stretch'];
        WARMUP_BY_FOCUS.lower = [
          ...hingeFirst,
          ...WARMUP_BY_FOCUS.lower.filter(id => !hingeFirst.includes(id)),
        ];
      }
      let dayWarmupPool = WARMUP_BY_FOCUS[standalone?'full':warmupFocus].filter(id =>
        exerciseById[id] && (hasBands || !exerciseById[id].equipment_required?.includes('band'))
      );
      if (dayConfig.runOnly) dayWarmupPool=['ankle_circles','knee_circles','leg_swings','arm_circles'].filter(id=>exerciseById[id]);
      if (bodyweight) {
        const prep=bodyweight==='lower' ? ['ankle_circles','hip_90_90','knee_circles','cat_cow']
          : bodyweight==='upper' ? ['arm_circles','wrist_circles','thoracic_rotation','cat_cow']
          : ['arm_circles','hip_90_90','wrist_circles','knee_circles'];
        dayWarmupPool=prep.filter(id=>exerciseById[id]);
      }
      if (ability.avoidFloor) dayWarmupPool=['ankle_circles','arm_circles','knee_circles','wrist_circles'].filter(id=>exerciseById[id]);
      if (practice) dayWarmupPool=dayWarmupPool.filter(id=>!practice.moves.some(e=>e.id===id));
      if (!shouldHaveRuns) dayWarmupPool = dayWarmupPool.filter(id => id !== 'easy_jog' && id !== 'strides');

      const warmupBlockId = await savePlanBlock({ planDayId: dayId, sortOrder: blockOrder++, name: 'WARM-UP', type: 'MOVEMENT PREP', timeCap: `${bt.warmup} min`, isAmrap: false, hasGps: false });
      const warmupIds = rotate(dayWarmupPool,week+offset+tdi-1).slice(0,bt.warmupCount);
      for (let i = 0; i < warmupIds.length; i++) {
        const ex = exerciseById[warmupIds[i]];
        if (ex) await savePlanExercise({ planBlockId: warmupBlockId, exerciseId: ex.id, sortOrder: i, sets: `1x${ex.default_reps || '10'}`, reps: ex.default_reps || '10', weight: ex.default_weight || 'BW', rest: null, notes: null });
      }

      if (standalone) {
        if (standalone.minutes+bt.warmup+5>sessionMinutes) throw new Error('WOD over session budget');
        const block=await savePlanBlock({planDayId:dayId,sortOrder:blockOrder++,name:standalone.label,
          type:standalone.type,timeCap:standalone.cap,isAmrap:true,hasGps:false});
        for (const [i,move] of standalone.moves.entries()) {
          await savePlanExercise({planBlockId:block,exerciseId:move.id,sortOrder:i,sets:move.reps,reps:move.reps,
            weight:move.weight,rest:null,notes:i===0?standalone.guide:null});
        }
        const cool=await savePlanBlock({planDayId:dayId,sortOrder:blockOrder++,name:'COOLDOWN',
          type:'MOBILITY',timeCap:'5 min',isAmrap:false,hasGps:false});
        const stretches=ability.avoidFloor ? ['calf_stretch_wall','wrist_flexor_stretch','shoulder_stretch']
          : ['hip_flexor_stretch','thoracic_rotation','shoulder_stretch'];
        for (const [i,id] of stretches.entries()) {
          if (exerciseById[id]) await savePlanExercise({planBlockId:cool,exerciseId:id,sortOrder:i,
            sets:'1x30s',reps:'30s',weight:'BW',rest:null,notes:null});
        }
        continue;
      }

      // ── COMPOUNDS — expand pool, filter out non-compound exercises ──
      const NEVER_MAIN_LIFT = /plank|dead.?bug|bird.?dog|v.?up|sit.?up|mountain.?climb|russian.?twist|cable.?wood|pallof|wall.?ball|ball.?slam|battle.?rope|lunge.?matrix|cossack|dead.?hang|farmer.?walk|cat.?cow|child.?pose|cobra|superman|stretch|circles|clam|hydrant|wall.?angel|pull.?apart|face.?pull|lateral.?raise|reverse.?fly|cable.?fly|chest.?fly|curl|tricep|pushdown|kickback|extension/i;
      // BW exercises shouldn't be main lifts when the user has real equipment (machines/barbell/DB)
      const hasRealEquip = (userProfile.equipment || []).some(e => /machine|barbell|dumbbell|squat.?rack|cable/i.test(e));
      const BW_NOT_MAIN = hasRealEquip ? /air.?squat|pike.?push|^push.?up|burpee|high.?knee|jump.?jack|jumping.?jack/i : null;
      const rawCompoundPool = expandPool(daySelection.compounds || [], exerciseMenu, dayConfig, archetype, week);
      const allowedDayPatterns = new Set([...(dayConfig.primary_patterns || []), ...(dayConfig.secondary_patterns || [])]);
      // Sprint/run-only days with no patterns = no compound block (run IS the workout)
      patternsByDay.set(date,allowedDayPatterns);
      const compoundPool = allowedDayPatterns.size === 0 && !!dayConfig.run ? [] : rawCompoundPool.filter(id => {
        const ex = exerciseById[id];
        if (!ex) return false;
        if (!trainingCatalog[id]?.eligibleBlocks.includes("strength") || NEVER_MAIN_LIFT.test(ex.name)) return false;
        if (BW_NOT_MAIN && BW_NOT_MAIN.test(ex.name)) return false;
        const pattern = getMovementPattern(ex);
        if (pattern === 'warmup' || pattern === 'cardio') return false;
        // Compounds must match this day's movement patterns — no squats on pull day
        if (allowedDayPatterns.size > 0 && !allowedDayPatterns.has(pattern)) return false;
        // On pull days (has horizontal_pull or pull_up), only allow pulling hinge exercises
        // Deadlift/RDL are pulls; hip thrust, glute bridge, leg curl are NOT
        const isPullDay = allowedDayPatterns.has('horizontal_pull') || allowedDayPatterns.has('pull_up');
        if (isPullDay && pattern === 'hinge' && !(id==='glute_bridge' && (ability.restricted || !hasRealEquip))) {
          const PULL_HINGES = new Set(['deadlift', 'romanian_deadlift', 'db_romanian_deadlift', 'db_single_leg_deadlift', 'back_extension']);
          if (!PULL_HINGES.has(id)) return false;
        }
        // Olympic lifts (push_jerk, snatch, clean_and_jerk) shouldn't be main lifts on push/pull days
        // They belong on conditioning/sprint days only
        const isPushDay = allowedDayPatterns.has('horizontal_push');
        if ((isPushDay || isPullDay) && ['olympic', 'plyometric'].includes(pattern)) return false;
        if ((isPushDay || isPullDay) && /push_jerk|snatch|clean_and_jerk|power_clean|hang_clean|db_thrusters|thrusters|db_clean_press|kb_clean_press/.test(id)) {
          // Blocked from push/pull day — silent
          return false;
        }
        return true;
      });

      // Sort compoundPool by equipment preference so barbell exercises are anchored first.
      const equipPref = archetype?.equipmentPreference || ['barbell', 'dumbbell', 'kettlebell', 'machine', 'cable', 'bodyweight'];
      compoundPool.sort((a, b) => {
        const aEquip = exerciseById[a]?.category || 'bodyweight';
        const bEquip = exerciseById[b]?.category || 'bodyweight';
        const aRank = equipPref.indexOf(aEquip);
        const bRank = equipPref.indexOf(bEquip);
        return (aRank >= 0 ? aRank : 99) - (bRank >= 0 ? bRank : 99);
      });

      // Pattern-balanced compound selection: ensure each primary pattern gets at least 1 exercise
      // Without this, a day with [h_push, v_pull] could get 2 push exercises and 0 pull
      let compoundIds;
      const dayPrimaryPatterns = dayConfig.primary_patterns || [];
      if (bodyweight) {
        const bridge=!reduced && (week+tdi)%2===0 && allowedIds.has('single_leg_glute_bridge')
          ? 'single_leg_glute_bridge' : 'glute_bridge';
        const anchors={horizontal_push:'push_ups',vertical_push:'pike_push_ups',squat:'air_squats',hinge:bridge,calf:'calf_raise_bodyweight'};
        compoundIds=dayPrimaryPatterns.map(pattern=>anchors[pattern]);
      } else if (compoundPool.length > 0 && bt.mainLiftCount >= 2 && dayPrimaryPatterns.length >= 2) {
        // Group pool by pattern
        const byPattern = {};
        for (const id of compoundPool) {
          const ex = exerciseById[id];
          if (!ex) continue;
          const p = getMovementPattern(ex);
          if (!byPattern[p]) byPattern[p] = [];
          byPattern[p].push(id);
        }
        // Pick 1 from each primary pattern
        // First pattern = anchor (same exercise every week for visible weight progression)
        // Second pattern = rotates for variety (different exercise each week)
        const picks = [];
        for (let pi = 0; pi < dayPrimaryPatterns.length; pi++) {
          if (picks.length >= bt.mainLiftCount) break;
          const pattern = dayPrimaryPatterns[pi];
          const group = byPattern[pattern] || [];
          if (group.length > 0) {
            const pick = pi === 0 ? group[0] : group[(week - 1) % group.length];
            picks.push(pick);
            usedToday.add(pick);
          }
        }
        // If we still need more (rare), fill from pool — enforce niche dedup against all already-picked
        if (picks.length < bt.mainLiftCount) {
          const pickedNiches = new Set(picks.map(id => getMovementNiche(id)).filter(Boolean));
          const remaining = compoundPool.filter(id => {
            if (picks.includes(id)) return false;
            const niche = getMovementNiche(id);
            if (niche && pickedNiches.has(niche)) return false; // skip same-niche as any picked compound
            return true;
          });
          const extra = rotateExercises(remaining, week, recentlyUsed, usedToday, bt.mainLiftCount - picks.length, weeklyExerciseCount);
          picks.push(...extra);
        }
        compoundIds = picks;
      } else if (compoundPool.length > 0 && bt.mainLiftCount > 1) {
        // Single-pattern day: anchor + rotate (filter out same-niche duplicates)
        const anchor = compoundPool[0];
        const anchorNiche = getMovementNiche(anchor);
        const remaining = compoundPool.slice(1).filter(id => {
          if (!anchorNiche) return true;
          const niche = getMovementNiche(id);
          return !niche || niche !== anchorNiche; // skip same niche as anchor
        });
        const rotated = rotateExercises(remaining, week, recentlyUsed, usedToday, bt.mainLiftCount - 1, weeklyExerciseCount);
        compoundIds = [anchor, ...rotated];
        usedToday.add(anchor);
      } else {
        compoundIds = rotateExercises(compoundPool, week, recentlyUsed, usedToday, bt.mainLiftCount, weeklyExerciseCount);
      }
      const hinge=id=>trainingCatalog[id]?.pattern==='hinge';
      const yesterday=lastLiftDate===addDays(workoutDate,-1);
      // Avoid consecutive repeats when the menu permits a substitute. Keep one
      // feasible anchor if a restricted athlete has only a single movement.
      if (yesterday) {
        const fresh=compoundPool.filter(id=>!previousLifts.has(id));
        const selected=compoundIds.filter(id=>!previousLifts.has(id));
        for (const id of compoundIds.filter(id=>previousLifts.has(id))) {
          const replacement=fresh.find(candidate=>!selected.includes(candidate) &&
            trainingCatalog[candidate]?.pattern===trainingCatalog[id]?.pattern);
          if (replacement) selected.push(replacement);
        }
        if (selected.length || fresh.length) compoundIds=selected.length?selected:[fresh[0]];
      }
      compoundIds=compoundIds.filter((id,index,list)=>!hinge(id) || index===list.findIndex(hinge));
      // With very little equipment, tomorrow may have just one viable
      // pattern. Leave that lift for tomorrow when today's other lifts fit.
      const nextIndex=dayOfWeek<6?slots[dayOfWeek+1]:trainingDays.indexOf((appDay+1)%7);
      const next=dayConfigs[nextIndex];
      if (!bodyweight && compoundIds.length>1 && next && !next.run && !next.wod?.standalone) {
        const tomorrowPatterns=new Set(next.primary_patterns||[]);
        const distinct=compoundIds.filter(id=>!tomorrowPatterns.has(trainingCatalog[id]?.pattern));
        if (distinct.length && compoundPool.length<=5) compoundIds=distinct;
        else if (!distinct.length && compoundPool.length===compoundIds.length && compoundPool.length<=3)
          compoundIds=compoundIds.slice(0,1);
      }
      const repeat=yesterday && compoundIds.length && compoundIds.every(id=>previousLifts.has(id));
      if (repeat) {
        // No new main lift fits. Do not repeat a high-skill movement.
        compoundIds=compoundIds.filter(id=>!['pistol_squats','handstand_push_ups','muscle_ups'].includes(id)).slice(0,1);
        bt.accessories=bt.accessoryCount=bt.armBlaster=0;
      }
      if (practice) {
        const block=await savePlanBlock({planDayId:dayId,sortOrder:blockOrder++,name:practiceName,
          type:'PRACTICE',timeCap:practice.minutes+' min',isAmrap:false,hasGps:false});
        for (const [i,move] of practice.moves.entries()) {
          const {id,...dose}=move;
          await savePlanExercise({planBlockId:block,exerciseId:id,sortOrder:i,...dose});
          usedToday.add(id);
        }
      } else if (bt.mainLiftCount>0 && compoundIds.length > 0) {
        previousLifts=new Set(compoundIds);
        lastLiftDate=workoutDate;
        const moves=[];
        for (let i = 0; i < compoundIds.length; i++) {
          const ex = exerciseById[compoundIds[i]];
          if (!ex) continue;
          const dose = bodyweight ? bodyweightDose(ex.id,reduced,sessionMinutes)
            : calculateSetsReps(ex, week, displayPhase, bodyCompGoal, sessionMinutes, bt.sets, totalWeeks);
          const scaled=bodyweight ? dose : startingDose(ex.id,ability,week,returnCut?Math.min(2,dose.sets):dose.sets,dose.reps);
          const sets=repeat?1:scaled.sets;
          const weight=repeat && trainingCatalog[ex.id]?.progressionModel==='load' ? 'Choose lighter load' : prescribed(ex,week,displayPhase,bodyCompGoal);
          const rest = bodyweight ? (sessionMinutes<=30 ? '60-75s' : '75-90s') : getRestForPhase(displayPhase, true);
          // Near-cap strategy: if weight is close to equipment max, add tempo/AMRAP notes
          // Check equipment ceiling: barbell max for barbell exercises, DB max for dumbbell exercises
          const isBarbellEx = ex.category === 'barbell';
          const isDBEx = ex.category === 'dumbbell';
          const equipMax = isBarbellEx ? sanitizedProfile.equipmentDetails?.barbell?.maxWeight
            : isDBEx ? sanitizedProfile.equipmentDetails?.dumbbells?.maxWeight
            : null;
          const weightNum = parseFloat(weight) || 0;
          const capStrategy = equipMax && !isBeginnerProfile && !reduced && !userProfile.exclusions?.includes('max_effort')
            ? getNearCapStrategy(weightNum, parseFloat(equipMax)) : null;
          const notes = repeat ? 'You trained this movement yesterday. One easy practice set only. Skip it if still fatigued.' : capStrategy?.notes || null;
          moves.push({exerciseId:ex.id,sets,reps:String(scaled.reps),weight,rest,notes});
          usedToday.add(ex.id); recentlyUsed.add(ex.id);
        }
        if (bodyweight || (moves.length===1 && moves[0].weight==='BW'))
          bt.mainLifts=strengthMinutes(moves,bt.mainLifts);
        const compBlockId = await savePlanBlock({ planDayId: dayId, sortOrder: blockOrder++, name: 'MAIN LIFTS', type: 'COMPOUND', timeCap: `${bt.mainLifts} min`, isAmrap: false, hasGps: false });
        for (const [i,move] of moves.entries()) {
          await savePlanExercise({...move,planBlockId:compBlockId,sortOrder:i,sets:move.sets+'x'+move.reps});
        }
      }

      // ── RUN (if applicable) ──
      if (run) {
        const runBlockId=await savePlanBlock({planDayId:dayId,sortOrder:blockOrder++,name:run.title,type:run.type,
          timeCap:run.minutes+' min',isAmrap:false,hasGps:true});
        await updateBlockRunType(runBlockId,run.type);
        for (const [i,ex] of run.exercises.entries()) {
          await savePlanExercise({planBlockId:runBlockId,exerciseId:ex.id,sortOrder:i,sets:ex.sets,
            reps:ex.reps,weight:ex.weight,rest:ex.rest,notes:ex.notes});
        }
      }

      // ── WOD — skip entirely on run days (the run IS the conditioning) ──
      const hasRunBlock = !!dayConfig.run;
      const mixed = dayConfig.wod?.mixed;
      let savedWod=false;
      // Other eligible catalog workouts can still fill a short conditioning slot.
      const benchmarkWeek = !reduced && dayConfig.wod?.index===0 && (week+offset)%3===2;
      if (!returnCut && !isBeginnerProfile && dayConfig.wod && wodPool.length && bt.wod>0 && !hasRunBlock &&
          (!mixed || benchmarkWeek)) {
        // Phase-tier filtering: hero WODs only in Peak, standard in Foundation/Deload
        // Foundation allows standard + intermediate (Helen, The Chief are fine for base building)
        // Only hero WODs (Grace, DT, Fran) are restricted to Peak
        const isBeginner = archetype?.exerciseComplexity === 'simple';
        const PHASE_ALLOWED_TIERS = {
          foundation: isBeginner ? ['standard'] : ['standard', 'intermediate'],
          build: isBeginner ? ['standard'] : ['standard', 'intermediate'],
          peak: isBeginner ? ['standard', 'intermediate'] : ['standard', 'intermediate', 'hero'],
          race_prep: isBeginner ? ['standard'] : ['standard', 'intermediate'],
        };
        const allowedTiers = PHASE_ALLOWED_TIERS[displayPhase] || ['standard', 'intermediate'];
        const isDeload = isDeloadWeek(week, totalWeeks);
        const effectiveTiers = isDeload ? ['standard'] : allowedTiers;

        // Filter pool: tier + repeat cap + recency + no same WOD twice in one week + equipment + duration
        let eligibleWods = wodPool.filter(id => {
          if (mixed && benchmarks.some(b=>b.id===id)) return false;
          if ((wodUsageCount[id] || 0) >= MAX_WOD_REPEATS) return false;
          if (weekWodIdsUsed.includes(id)) return false;
          if (wodRecentWindow.includes(id)) return false;
          const w = wodById[id];
          if (!w) return false;
          // Phase tier
          const meta = getWodMetadata(w);
          if (!effectiveTiers.includes(meta.phaseTier)) return false;
          // Duration cap: WODs on days with other blocks max 20 min
          // Check all possible field names (DB snake_case vs seed camelCase)
          const timeFields = [w.estimated_time, w.estimatedTime, w.time_cap, w.timeCap].filter(Boolean);
          let estTime = 10;
          for (const tf of timeFields) {
            const parsed = parseInt(String(tf));
            if (!isNaN(parsed) && parsed > estTime) estTime = parsed;
          }
          if (estTime > 20) return false; // skip 30-min WODs like Chelsea/Murph
          // Must have 2+ distinct movements (no single-exercise WODs like Grace, Isabel)
          let wMov = w.movements;
          if (typeof wMov === 'string') { try { wMov = JSON.parse(wMov); } catch { wMov = []; } }
          if (!Array.isArray(wMov) || wMov.length === 0) return false;
          // Running-only WODs (Griff, Jerry) excluded for everyone — run days cover running
          // Mixed WODs with some running (Helen, Nancy) allowed for racers only
          const allRunning = wMov.every(m => /run|mile|meter|sprint|jog|swim|row|bike/i.test(m));
          if (allRunning) return false;
          if (meta.containsRunning && !shouldHaveRuns) return false;
          // Movement ability check: skip WODs with movements user can't do
          let movArr = w.movements;
          if (typeof movArr === 'string') { try { movArr = JSON.parse(movArr); } catch { movArr = []; } }
          const movText = (Array.isArray(movArr) ? movArr.join(' ') : '').toLowerCase();
          if (/handstand push.?up|hspu/i.test(movText) && !userEquipForWods.has('rings')) return false;
          if (/pistol squat/i.test(movText)) return false;
          if (/muscle.?up/i.test(movText) && !userEquipForWods.has('rings')) return false;
          if (/rope climb/i.test(movText) && !userEquipForWods.has('rope')) return false;
          // Beginners: no WODs with Olympic lifts, heavy barbell, or advanced gymnastics
          if (isBeginner) {
            if (/clean|snatch|jerk|thruster|power.?clean|hang.?clean/i.test(movText)) return false;
            if (/deadlift.*\d+|deadlift.*lb|deadlift.*kg|\d+.*deadlift/i.test(movText)) return false;
            if (/handstand|muscle.?up|ring.?dip|toes.?to.?bar|chest.?to.?bar|kipping/i.test(movText)) return false;
          }
          return true;
        });
        // Do not bypass tier, duration, equipment or repeat limits to fill a slot.
        eligibleWods = eligibleWods.filter(id=>{
          const w=wodById[id];
          const counts=[w.estimated_time,w.time_cap].flatMap(t=>String(t||'').match(/\d+/g)||[]).map(Number);
          return counts.length && Math.max(...counts)<=bt.wod && /amrap|emom|for.?time/i.test(w.type) &&
            new Set(w.movements.map((m,i)=>fuzzyMatchWodMovement(parseWodMovement(m,w.scheme,i).name))).size>=2;
        });

        // Type diversity within the week
        if (weekWodTypesUsed.length > 0) {
          const diverseWods = eligibleWods.filter(id => {
            const w = wodById[id];
            return w && !weekWodTypesUsed.includes((w.type || '').toLowerCase());
          });
          if (diverseWods.length > 0) eligibleWods = diverseWods;
        }

        // Hero WOD cap: max 2-3 across entire plan
        if (heroWodCount >= 3) {
          eligibleWods = eligibleWods.filter(id => {
            const w = wodById[id];
            if (!w) return true;
            return getWodMetadata(w).phaseTier !== 'hero';
          });

        }

        // Day-focus scoring: score each WOD by how well it matches today's focus
        // Higher score = better match. Allows some variety (mixed WODs still appear)
        // but prevents pure squat WODs on chest day or pure run WODs on pull day
        const isPushDay = allowedDayPatterns.has('horizontal_push') || allowedDayPatterns.has('vertical_push');
        const isPullDay = allowedDayPatterns.has('horizontal_pull') || allowedDayPatterns.has('pull_up');
        const isLegDay = allowedDayPatterns.has('squat') || allowedDayPatterns.has('hinge');

        const scoredWods = eligibleWods.map(id => {
          const w = wodById[id];
          if (!w) return { id, score: 0 };
          let movArr = w.movements;
          if (typeof movArr === 'string') { try { movArr = JSON.parse(movArr); } catch { movArr = []; } }
          const movText = (Array.isArray(movArr) ? movArr.join(' ') : '').toLowerCase();

          const hasPush = /push.?up|press|dip|burpee|hspu/i.test(movText);
          const hasPull = /pull.?up|row|chin|climb/i.test(movText);
          const hasSquat = /squat|lunge|thruster|wall.?ball/i.test(movText);
          const hasHinge = /deadlift|swing|clean|snatch/i.test(movText);
          const hasRun = /run|row.*meter|mile|sprint/i.test(movText);
          const isMixed = [hasPush, hasPull, hasSquat || hasHinge, hasRun].filter(Boolean).length >= 2;

          let score = 0;
          // Reward matching movements
          if (isPushDay && hasPush) score += 3;
          if (isPullDay && hasPull) score += 3;
          if (isLegDay && (hasSquat || hasHinge)) score += 3;
          // Mixed WODs are always decent (Cindy, Helen-style)
          if (isMixed) score += 1;
          // Penalize pure mismatches
          if (isPushDay && !isLegDay && hasSquat && !hasPush) score -= 3;
          if (isPushDay && !isLegDay && hasRun && !hasPush) score -= 2;
          if (isPullDay && !isLegDay && hasSquat && !hasPull) score -= 3;
          if (isLegDay && !isPushDay && !isPullDay && hasPush && !hasSquat && !hasHinge) score -= 2;

          return { id, score };
        });

        // Sort by score (best match first), then by least-used for variety
        scoredWods.sort((a, b) => {
          if (b.score !== a.score) return b.score - a.score;
          return (wodUsageCount[a.id] || 0) - (wodUsageCount[b.id] || 0);
        });

        // Take top half by score, then pick from those for variety
        const topHalf = scoredWods.slice(0, Math.max(3, Math.ceil(scoredWods.length / 2)));
        eligibleWods = topHalf.map(s => s.id);

        // Select WOD — pick least-used from eligible pool for maximum variety
        eligibleWods.sort((a, b) => (wodUsageCount[a] || 0) - (wodUsageCount[b] || 0));
        // Among least-used, add some rotation variety
        const minUsage = wodUsageCount[eligibleWods[0]] || 0;
        const leastUsed = eligibleWods.filter(id => (wodUsageCount[id] || 0) === minUsage);
        const rotIdx = ((week - 1) * dayConfigs.length + tdi) % Math.max(1, leastUsed.length);
        const wodId = leastUsed[rotIdx] || eligibleWods[0];
        const selectedWod = wodById[wodId];
        if (selectedWod) {
          wodUsageCount[wodId] = (wodUsageCount[wodId] || 0) + 1;
          wodRecentWindow.push(wodId);
          if (wodRecentWindow.length > 8) wodRecentWindow.shift();
          weekWodIdsUsed.push(wodId);
          weekWodTypesUsed.push((selectedWod.type || '').toLowerCase());
          const selectedMeta = getWodMetadata(selectedWod);
          if (selectedMeta.phaseTier === 'hero') heroWodCount++;

          // Long/hero WODs (35+ min) are the ENTIRE workout — skip main lifts
          const timeFields = [selectedWod.estimated_time, selectedWod.estimatedTime].filter(Boolean);
          let wodEstMin = 0;
          for (const tf of timeFields) { const m = String(tf).match(/(\d+)/); if (m) wodEstMin = Math.max(wodEstMin, parseInt(m[1])); }
          const isLongWod = wodEstMin >= 35 || selectedMeta.phaseTier === 'hero';
          if (isLongWod) { bt.mainLiftCount = 0; bt.accessoryCount = 0; bt.armBlaster = 0; }

          if (week <= 2) console.log(`[PlanV5] WOD: ${selectedWod.name} (${selectedMeta.phaseTier}) wk${week}${isLongWod ? ' [STANDALONE]' : ''}`);
          const wodBlockType = selectedWod.type || dayConfig.wod.type || 'CIRCUIT';
          const isAmrap = /amrap/i.test(wodBlockType);
          const isEmom = /emom/i.test(wodBlockType);
          const isForTime = /for.?time/i.test(wodBlockType);
          const wodTimeCap = selectedWod.time_cap || selectedWod.timeCap;
          const wodScheme = selectedWod.scheme || null; // e.g. "10 rounds", "21-15-9"
          // AMRAP/EMOM: use time cap or default 10 min. FOR TIME: store scheme (e.g. "10 rounds") so UI can show target.
          const effectiveTimeCap = isForTime
            ? (wodScheme?wodScheme+' · ':'')+bt.wod+' min cap'
            : wodTimeCap || (isAmrap || isEmom ? '10 min' : null);
          // All timed WODs (AMRAP, EMOM, FOR TIME) get is_amrap:1 so the timer shows
          const isTimedBlock = isAmrap || isEmom || isForTime;
          const wodBlockId = await savePlanBlock({ planDayId: dayId, sortOrder: blockOrder++, name: 'WOD · '+selectedWod.name, type: wodBlockType, timeCap: effectiveTimeCap, isAmrap: isTimedBlock ? 1 : 0, hasGps: false });
          savedWod=true;
          const wodExercises = buildWodExercises(selectedWod, sanitizedProfile.equipmentDetails, sanitizedProfile.workingWeights, userProfile.experience);
          for (let i = 0; i < wodExercises.length; i++) {
            await savePlanExercise({ planBlockId: wodBlockId, exerciseId: wodExercises[i].id, sortOrder: i, sets: wodExercises[i].sets, reps: wodExercises[i].reps, weight: wodExercises[i].weight, rest: null, notes: wodExercises[i].notes });
          }
        }
      }

      if (mixed && !savedWod && !hasRunBlock) {
        const circuit=mixedCircuit({allowed:allowedIds,used:usedToday,week:week+offset,index:dayConfig.wod.index,
          minutes:bt.wod,reduced,beginner:isBeginnerProfile,ability,exact:dayConfig.wod.exact});
        const block=await savePlanBlock({planDayId:dayId,sortOrder:blockOrder++,name:circuit.type==='CIRCUIT' ? 'FINISHER' : 'WOD · '+circuit.type,
          type:circuit.type,timeCap:circuit.cap+' min',isAmrap:true,hasGps:false});
        for(const [i,move] of circuit.chosen.entries()) {
          await savePlanExercise({planBlockId:block,exerciseId:move.id,sortOrder:i,sets:move.reps,reps:move.reps,
            weight:move.weight,rest:null,notes:i===0?circuit.guide:null});
          usedToday.add(move.id);
        }
      }

      // ── ACCESSORIES — expand pool, dedup movement niches vs compounds ──
      // Skip accessories on beginner finisher days to stay within session time
      const willHaveFinisher = isBeginnerProfile && archetype?.periodization === 'fat_loss' && tdi % 2 === 0 && !isDeloadWeek(week, totalWeeks) && bt.wod === 0;
      if (willHaveFinisher) { bt.accessoryCount = 0; bt.accessories = 0; }
      // Track which movement niches are already covered by compounds
      const usedNiches = new Set();
      for (const id of compoundIds) {
        const niche = getMovementNiche(id);
        if (niche) usedNiches.add(niche);
      }
      // Filter template accessory picks to match day's patterns (no squats on pull day)
      const filteredAccPicks = (daySelection.accessories || []).filter(id => {
        const ex = exerciseById[id];
        if (!ex) return false;
        const p = getMovementPattern(ex);
        return !allowedDayPatterns.size || allowedDayPatterns.has(p) || p === 'core';
      });
      const accPool = bt.accessoryCount > 0 ? expandPool(filteredAccPicks, exerciseMenu, dayConfig, archetype, week)
        .filter(id=>trainingCatalog[id]?.eligibleBlocks.includes('accessory') && !(hinge(id) && compoundIds.some(hinge))) : [];
      // Filter out accessories that duplicate a compound's movement niche
      const dedupedAccPool = accPool.filter(id => {
        const niche = getMovementNiche(id);
        if (!niche) return true; // unknown niche = allow
        return !usedNiches.has(niche);
      });
      const accIds = rotateExercises(dedupedAccPool.length > 0 ? dedupedAccPool : accPool, week, recentlyUsed, usedToday, bt.accessoryCount, weeklyExerciseCount);
      // Rotate specialty equipment through one existing slot, preserving the time budget.
      const hybrid = userProfile.workoutStyles?.some(style => /hybrid|crossfit/.test(style)) || archetype.archetype === 'obstacle_racer';
      if (hybrid && !deload && bt.accessoryCount > 0 && !weeklyExerciseCount.specialty && !willHaveFinisher &&
          !isBeginnerProfile && !hasRunBlock && !/pull|back/i.test(dayConfig.type)) {
        const pool = ['wall_balls','ball_slams','battle_ropes','tire_flip','sled_push','sandbag_carry','bucket_carry']
          .filter(id => exerciseMenu.some(ex => ex.id === id) && !usedToday.has(id));
        if (pool.length) {
          accIds[Math.max(0, accIds.length - 1)] = pool[(week - 1 + Math.floor(offset / 12)) % pool.length];
          weeklyExerciseCount.specialty = 1;
        }
      }
      if (accIds.length > 0) {
        const accBlockId = await savePlanBlock({ planDayId: dayId, sortOrder: blockOrder++, name: 'ACCESSORIES', type: 'ISOLATION', timeCap: `${bt.accessories} min`, isAmrap: false, hasGps: false });
        for (let i = 0; i < accIds.length; i++) {
          const ex = exerciseById[accIds[i]];
          if (!ex) continue;
          const dose=calculateSetsReps(ex,week,displayPhase,bodyCompGoal,sessionMinutes,bt.sets,totalWeeks);
          const {sets,reps}=startingDose(ex.id,ability,week,returnCut?Math.min(2,dose.sets):dose.sets,dose.reps);
          const weight=prescribed(ex,week,displayPhase,bodyCompGoal);
          await savePlanExercise({ planBlockId: accBlockId, exerciseId: ex.id, sortOrder: i, sets: `${sets}x${reps}`, reps: `${reps}`, weight, rest: '45-60s', notes: null });
          usedToday.add(ex.id); recentlyUsed.add(ex.id);
        }
      }

      // ── ARM FINISHER — only if time budget allows ──
      // Filter template arm picks: must be arm isolation, cap at 2 per session (1 pull + 1 push)
      let armIds = (daySelection.arms || []).filter(id => {
        const ex = exerciseById[id];
        if (!ex) return false;
        const pattern = getMovementPattern(ex);
        return pattern === 'arm_pull' || pattern === 'arm_push';
      });
      // Cap at 2 exercises: 1 bicep + 1 tricep (rotate across weeks for variety)
      if (armIds.length > 2) {
        const pulls = armIds.filter(id => getMovementPattern(exerciseById[id]) === 'arm_pull');
        const pushes = armIds.filter(id => getMovementPattern(exerciseById[id]) === 'arm_push');
        armIds = [
          pulls[week % pulls.length] || pulls[0],
          pushes[week % pushes.length] || pushes[0],
        ].filter(Boolean);
      }
      // Ensure arm blaster always has 2 exercises (1 bicep + 1 tricep) for a proper superset
      if (armIds.length < 2 && dayConfig.arm_finisher && bt.armBlaster > 0) {
        const armPullOptions = exerciseMenu.filter(e => e.pattern === 'arm_pull').map(e => e.id);
        const armPushOptions = exerciseMenu.filter(e => e.pattern === 'arm_push').map(e => e.id);
        const hasPull = armIds.some(id => getMovementPattern(exerciseById[id]) === 'arm_pull');
        const hasPush = armIds.some(id => getMovementPattern(exerciseById[id]) === 'arm_push');
        if (!hasPull && armPullOptions.length > 0) armIds.push(armPullOptions[week % armPullOptions.length]);
        if (!hasPush && armPushOptions.length > 0) armIds.push(armPushOptions[week % armPushOptions.length]);
      }
      if (armIds.length > 0 && bt.armBlaster > 0) {
        const armBlockId = await savePlanBlock({ planDayId: dayId, sortOrder: blockOrder++, name: 'ARM BLASTER', type: 'SUPERSETS', timeCap: `${bt.armBlaster} min`, isAmrap: false, hasGps: false });
        for (let i = 0; i < armIds.length; i++) {
          const ex = exerciseById[armIds[i]];
          if (!ex) continue;
          const { sets, reps } = calculateSetsReps(ex, week, displayPhase, bodyCompGoal, sessionMinutes, bt.sets, totalWeeks);
          const weight=prescribed(ex,week,displayPhase,bodyCompGoal);
          await savePlanExercise({ planBlockId: armBlockId, exerciseId: ex.id, sortOrder: i, sets: `${sets}x${reps}`, reps: `${reps}`, weight, rest: '30-45s', notes: null });
        }
      }

      // ── CORE — present when time budget allows ──
      if (bt.core <= 0) { /* skip core on days with no time budget for it (e.g. carry + long run) */ } else {
      const userEquipSet = new Set((userProfile.equipment || []).map(e => e.toLowerCase()));
      const hasCables = userEquipSet.has('cables') || userEquipSet.has('cable');
      const hasBands = userEquipSet.has('bands') || userEquipSet.has('band');
      const CORE_CATEGORIES = {
        anti_extension: ['plank', 'dead_bug', 'bird_dog', 'plank_to_pushup'],
        flexion: ['sit_ups', 'v_ups', 'mountain_climbers', 'russian_twists'],
        anti_rotation: hasBands ? ['bird_dog', 'pallof_press', 'dead_bug'] : hasCables ? ['bird_dog', 'cable_woodchop', 'dead_bug'] : ['bird_dog', 'dead_bug', 'plank', 'plank_to_pushup'],
        rotation: hasCables ? ['russian_twists', 'cable_woodchop'] : ['russian_twists', 'mountain_climbers'],
      };
      const corePairs = [
        ['anti_extension', 'flexion'],
        ['anti_rotation', 'rotation'],
        ['anti_extension', 'anti_rotation'],
        ['flexion', 'rotation'],
      ];
      const corePair = corePairs[tdi % corePairs.length];
      // Filter template core picks: must be actual core exercises, not carries/compounds
      const VALID_CORE_IDS = new Set(Object.values(CORE_CATEGORIES).flat());
      const maxCoreExercises = sessionMinutes >= 75 ? 3 : 2;
      let coreIds = (daySelection.core || []).filter(id => {
        if (VALID_CORE_IDS.has(id)) return true;
        const ex = exerciseById[id];
        if (!ex) return false;
        const pattern = getMovementPattern(ex);
        return pattern === 'core' && ex.muscle_group === 'core';
      }).slice(0, maxCoreExercises); // Cap template picks to session-appropriate count
      if (bodyweight) {
        const choices=bodyweight==='lower' ? ['dead_bug','russian_twists','sit_ups']
          : ['bird_dog','plank','dead_bug'];
        coreIds=rotate(choices,week+tdi-1).filter(id=>allowedIds.has(id)).slice(0,2);
      }
      if (coreIds.length === 0) {
        // Auto-select from category rotation
        for (const cat of corePair) {
          const pool = CORE_CATEGORIES[cat].filter(id => exerciseById[id] && !usedToday.has(id));
          if (pool.length > 0) {
            const pick = pool[(week + tdi) % pool.length];
            coreIds.push(pick);
            usedToday.add(pick);
          }
        }
        // Add a third from remaining categories (only for 75+ min sessions — 2 exercises is enough for ≤60 min)
        if (sessionMinutes >= 75) {
          const usedCats = new Set(corePair);
          const remaining = Object.keys(CORE_CATEGORIES).filter(c => !usedCats.has(c));
          if (remaining.length > 0) {
            const extraCat = remaining[week % remaining.length];
            const extraPool = CORE_CATEGORIES[extraCat].filter(id => exerciseById[id] && !coreIds.includes(id));
            if (extraPool.length > 0) coreIds.push(extraPool[week % extraPool.length]);
          }
        }
      }
      if (!coreIds.length && exerciseById.standing_march) coreIds.push('standing_march');
      if (bt.core>0 && coreIds.length > 0) {
        // Scale core sets by session length: 2 sets for ≤60 min, 3 sets for 75+ min
        const coreSets = bodyweight && reduced ? 1 : (sessionMinutes <= 60 || userProfile.experience === 'beginner') ? 2 : 3;
        const coreBlockId = await savePlanBlock({ planDayId: dayId, sortOrder: blockOrder++, name: 'CORE', type: 'CIRCUIT', timeCap: `${bt.core} min`, isAmrap: false, hasGps: false });
        for (let i = 0; i < coreIds.length; i++) {
          const ex = exerciseById[coreIds[i]];
          if (!ex) continue;
          const weight=trainingCatalog[ex.id]?.progressionModel==='load' || ex.category==='cable'
            ? 'Choose lighter load' : 'BW';
          await savePlanExercise({ planBlockId: coreBlockId, exerciseId: ex.id, sortOrder: i, sets: `${coreSets}x${ex.default_reps || '15'}`, reps: ex.default_reps || '15', weight, rest: null, notes: null });
        }
      }
      } // end core time budget check

      // ── BEGINNER FINISHER — metabolic conditioning for fat loss (no named WODs) ──
      // Added on alternating training days for overweight_beginner archetype
      const isBeginnerFinisher = isBeginnerProfile && archetype?.periodization === 'fat_loss' && !ability.avoidFloor &&
        ability.walk!=='short' && !['support','none'].includes(ability.squat);
      const isFinisherDay = tdi % 2 === 0; // days 0 and 2 get finishers
      const isDeload = isDeloadWeek(week, totalWeeks);
      if (!dayConfigs.some(d=>d.wod?.mixed) && isBeginnerFinisher && isFinisherDay && !isDeload && bt.wod===0 && !hasRunBlock &&
          bt.warmup+bt.mainLifts+bt.accessories+bt.armBlaster+bt.core+bt.cooldown+8<=sessionMinutes) {
        const listed=userProfile.equipmentDetails?.kettlebell?.weights;
        // Never round a beginner's finisher up to a heavier bell. Use eligible
        // bodyweight stations when the specified loads do not include a light one.
        const bells=String(listed || '').split(',').map(Number).filter(n=>n>0 && n<=15);
        const bell=listed ? Math.max(0,...bells) : 15;
        const stations=[
          {id:'air_squats',sets:'2x8',reps:'8',weight:'BW'},
          {id:'standing_march',sets:'2x6 ea',reps:'6 ea',weight:'BW'},
          {id:'dead_bug',sets:'2x5 ea',reps:'5 ea',weight:'BW'},
          {id:'glute_bridge',sets:'2x8',reps:'8',weight:'BW'},
        ];
        if (bell) stations.push({id:'kb_swings',sets:'2x8',reps:'8',weight:bell+' lb'});
        const eligible=stations.filter(e=>allowedIds.has(e.id));
        const fresh=eligible.filter(e=>!usedToday.has(e.id));
        const circuit=rotate(fresh.length>=2?fresh:eligible,week-1).slice(0,3);
        if (circuit.length>=2) {
          const finBlockId=await savePlanBlock({planDayId:dayId,sortOrder:blockOrder++,name:'FINISHER',
            type:'CIRCUIT',timeCap:'8 min',isAmrap:true,hasGps:false});
          for (const [i,move] of circuit.entries()) {
            await savePlanExercise({planBlockId:finBlockId,exerciseId:move.id,sortOrder:i,sets:move.sets,
              reps:move.reps,weight:move.weight,rest:null,notes:'Move at a comfortable pace. Rest between stations.'});
          }
        }
      }
      // ── COOLDOWN ──
      if (bt.cooldown>0) {
        const focus = dayConfig.runOnly || (dayConfig.primary_patterns || []).some(p => ['squat', 'hinge'].includes(p)) ? 'lower' : 'upper';
        const cooldownExs = bodyweight==='full' ? ['hip_flexor_stretch','shoulder_stretch','hamstring_stretch']
          : bodyweight==='upper' ? ['shoulder_stretch','wrist_flexor_stretch','thoracic_rotation']
          : ability.avoidFloor ? ['calf_stretch_wall','shoulder_stretch','neck_stretch'] : focus === 'lower'
          ? ['hip_flexor_stretch', 'pigeon_pose', 'hamstring_stretch']
          : ['shoulder_stretch', 'thoracic_rotation', 'chest_doorway_stretch'];
        const cdBlockId = await savePlanBlock({ planDayId: dayId, sortOrder: blockOrder++, name: 'COOLDOWN', type: 'MOBILITY', timeCap: bt.cooldown+' min', isAmrap: false, hasGps: false });
        for (let i = 0; i < cooldownExs.length; i++) {
          const ex = exerciseById[cooldownExs[i]];
          if (!ex) continue;
          const seconds=Math.max(5,5*Math.floor((bt.cooldown*60-30)/(cooldownExs.length*2*5)));
          const reps=/^\d+s/.test(ex.default_reps) ? Math.min(parseInt(ex.default_reps),seconds)+'s each' : ex.default_reps || '15s each';
          await savePlanExercise({ planBlockId: cdBlockId, exerciseId: ex.id, sortOrder: i, sets: '1x'+reps, reps, weight: 'BW', rest: null, notes: null });
        }
      }
    }

    if (week % 2 === 0) recentlyUsed.clear();
    if (onStatus && week % 4 === 0) onStatus(`Week ${week}/${totalWeeks}...`);
  }

  // Save rationales for coach awareness and future regeneration
  try {
    await savePlanRationales(planId, archetype?.archetype, selections);
  } catch (e) {
    console.warn('[Training] Failed to save rationales:', e.message);
  }

  // ── POST-GENERATION VALIDATION ──
  // Run all 10 checks, auto-fix what we can, log results
  try {
    const { getDatabase: getDb } = require('../data/database');
    const db = await getDb();
    // Load the plan we just saved for validation
    const savedDays = await db.getAllAsync(
      'SELECT * FROM plan_days WHERE plan_id = ? AND week_number > ? ORDER BY date', [planId, offset]
    );
    for (const day of savedDays) {
      day.blocks = await db.getAllAsync('SELECT * FROM plan_blocks WHERE plan_day_id = ? ORDER BY sort_order', [day.id]);
      for (const block of day.blocks) {
        block.exercises = await db.getAllAsync('SELECT * FROM plan_exercises WHERE plan_block_id = ? ORDER BY sort_order', [block.id]);
      }
    }
    for (const day of savedDays) {
      validateProgramDay(day,allowedAll,patternsByDay.get(day.date));
      const duration=day.blocks.reduce((sum,b)=>sum+wodMinutes(b.time_cap),0);
      if (duration>sessionMinutes) throw new Error(day.date+' exceeds the session budget ('+duration+' min)');
    }
    const { validatePlan, applyAutoFixes } = require('./planValidator');
    const expected=dayConfigs.filter(d=>d.wod?.mixed).length;
    if (expected && (!isBeginnerProfile || dayConfigs.some(d=>d.wod?.exact))) {
      for (let w=1;w<=totalWeeks;w++) {
        const workouts=savedDays.filter(day=>day.week_number===offset+w && day.blocks.some(block=>
          block.is_amrap && /AMRAP|EMOM|FOR.?TIME/i.test(block.type) &&
          (new Set(block.exercises.map(e=>e.exercise_id)).size>=2 || (/^(BENCHMARK|RETEST) · KAREN/.test(block.name) && block.exercises[0]?.exercise_id==='wall_balls' && block.exercises[0].reps==='150'))));
        if(workouts.length!==expected) throw new Error('Incorrect WOD count in week '+w);
      }
    }
    const validation = validatePlan(savedDays, userProfile);
    if (validation.auto_fixes_applied > 0) {
      const applied=await applyAutoFixes(validation.violations, db);
      if (applied!==validation.auto_fixes_applied) throw new Error('Incomplete plan corrections');
      const removed=new Set(validation.violations.filter(v=>v.fix?.action==='remove').map(v=>v.fix.id));
      for (const day of savedDays) for (const block of day.blocks)
        block.exercises=block.exercises.filter(e=>!removed.has(e.id));
    }
    if (validation.needs_regeneration || savedDays.length !== totalWeeks * 7 ||
        savedDays.some(day => !day.is_rest_day && !day.blocks.some(b => !/warm|cool/i.test(b.name) && b.exercises.length))) {
      throw new Error('Incomplete training schedule. Check equipment and schedule, then retry.');
    }
  } catch (error) {
    throw new Error('Plan validation failed: ' + error.message);
  }

  // The optional AI review is available in Settings. Never hold a DB transaction open for it.
  console.log('[Training] Plan generated successfully');
  return { planId, totalWeeks: offset + totalWeeks, ongoing, selections: ongoing ? selections : undefined,
    phases: [...(previous?.phases || []), ...phases.map(p => ({...p, startWeek:p.startWeek+offset, endWeek:p.endWeek+offset}))],
    startDate: previous?.startDate || startDate, eventDate, planName: selections.planName || 'Training Program', programNotes: selections.progressionNotes || '' };
}

// ═══════════════════════════════════════════════════════════════
// Session duration scaling — adapts blocks to 30/45/60/90+ min
// ═══════════════════════════════════════════════════════════════

function calculateBlockTimes(sessionMinutes, dayConfig, archetypeKey) {
  if (dayConfig.runOnly) return {warmup:5,cooldown:5,run:sessionMinutes-10,warmupCount:3,mainLifts:0,
    mainLiftCount:0,accessories:0,accessoryCount:0,armBlaster:0,wod:0,core:0,coreCount:0,sets:1};
  const hasWod = !!dayConfig.wod && !dayConfig.run;
  const hasRun = !!dayConfig.run;
  const hasArms = !!dayConfig.arm_finisher;
  const noArmsArchetypes = ['overweight_beginner', 'endurance'];
  const wantArms = hasArms && !noArmsArchetypes.includes(archetypeKey);
  const isSprintDay = hasRun && /interval|sprint/i.test(dayConfig.run?.type || '');
  const isLongRunDay = hasRun && /long/i.test(dayConfig.run?.type || '');
  const isCarryDay = dayConfig.primary_patterns?.includes('carry');

  let bt;

  // ── Day-type specific templates ──

  if (isLongRunDay || (isCarryDay && hasRun)) {
    // Carry + Long Run day: carries + run + cooldown, no accessories/core/arms
    bt = { warmup: 8, mainLifts: isCarryDay ? 20 : 15, wod: 0, accessories: 0, armBlaster: 0, core: 0, cooldown: 5,
      sets: 3, mainLiftCount: isCarryDay ? 3 : 2, accessoryCount: 0, coreCount: 0, warmupCount: 4, rest: '60-90s' };
  } else if (isSprintDay) {
    // Sprint day: 2 explosive lifts + sprints + core, no accessories/arms
    bt = { warmup: 8, mainLifts: 15, wod: 0, accessories: 0, armBlaster: 0, core: 5, cooldown: 5,
      sets: 3, mainLiftCount: 2, accessoryCount: 0, coreCount: 2, warmupCount: 3, rest: '45-60s' };
  } else if (hasWod) {
    // WOD day: 2 main lifts + WOD + arms if session allows (60+ min)
    const wodArmTime = (wantArms && sessionMinutes >= 60) ? 6 : 0;
    bt = { warmup: 6, mainLifts: 15, wod: wodArmTime > 0 ? 8 : 10, accessories: 0, armBlaster: wodArmTime, core: 5, cooldown: 5,
      sets: 3, mainLiftCount: 2, accessoryCount: 0, coreCount: 2, warmupCount: 3, rest: '45-60s' };
  } else {
    // Pure lifting day (no WOD, no run): 3 main lifts + accessories + core + arms
    const armTime = wantArms ? 6 : 0;
    bt = { warmup: 5, mainLifts: 25, wod: 0, accessories: 8, armBlaster: armTime, core: 5, cooldown: 5,
      sets: 3, mainLiftCount: 3, accessoryCount: 2, coreCount: 2, warmupCount: 4, rest: '45-60s' };
  }

  // ── Scale for session duration ──
  if (sessionMinutes <= 30) {
    bt.warmup = 3; bt.mainLifts = 15; bt.wod = 0; bt.accessories = 0; bt.armBlaster = 0; bt.core = 3; bt.cooldown = 3;
    bt.mainLiftCount = 2; bt.accessoryCount = 0; bt.coreCount = 2; bt.warmupCount = 2; bt.rest = '30-45s';
  } else if (sessionMinutes <= 45) {
    bt.warmup = Math.min(bt.warmup, 5); bt.cooldown = 4;
    bt.mainLiftCount = Math.min(bt.mainLiftCount, 2);
    bt.armBlaster = 0;
    bt.core = Math.min(bt.core, 5);
    if (bt.wod > 0) {
      // WOD day: drop accessories, cap WOD
      bt.accessories = 0; bt.accessoryCount = 0;
      bt.wod = Math.min(bt.wod, 8);
      bt.mainLifts = Math.min(bt.mainLifts, 15);
    } else {
      // No WOD: allow 1 accessory, more time for main lifts
      bt.accessories = Math.min(bt.accessories, 8); bt.accessoryCount = Math.min(bt.accessoryCount, 1);
      bt.mainLifts = Math.min(bt.mainLifts, 20);
    }
    bt.rest = '30-60s';
  } else if (sessionMinutes >= 90) {
    // 90 min: more rest between sets, 4 sets per exercise, but same exercise count
    bt.sets = 4; bt.rest = '90-120s';
    bt.warmup = 8; bt.warmupCount = 3;
    if (!hasWod && !hasRun) { bt.mainLiftCount = 3; bt.accessoryCount = 2; bt.accessories = 12; }
    bt.core = 5; bt.coreCount = 2;
  } else if (sessionMinutes >= 75) {
    bt.sets = 4; bt.rest = '60-90s';
    if (!hasWod && !hasRun) { bt.mainLiftCount = 3; bt.accessoryCount = 2; bt.accessories = 10; }
  }

  if (dayConfig.wod?.mixed && sessionMinutes<=30) {
    Object.assign(bt,{mainLifts:12,mainLiftCount:1,sets:2,wod:8,core:0,coreCount:0});
  }
  // Reserve the run before deciding how many lifts will fit. Include the
  // preparation and cooldown even in a short session.
  bt.run=hasRun ? Math.min(isLongRunDay?30:20,sessionMinutes-bt.warmup-bt.cooldown) : 0;
  if (hasRun) {
    bt.armBlaster=bt.accessories=bt.accessoryCount=0;
    const available=sessionMinutes-bt.run-bt.warmup-bt.cooldown;
    if (available<bt.core+6) bt.core=bt.coreCount=0;
    bt.mainLifts=Math.min(bt.mainLifts,available-bt.core);
    bt.mainLiftCount=Math.min(bt.mainLiftCount,Math.floor(bt.mainLifts/6));
    if (!bt.mainLiftCount) bt.mainLifts=0;
  }
  return enforceSessionTime(bt, sessionMinutes);
}

// Enforce session time — drop blocks in tier order if total exceeds budget
// Drop order: accessories → arm blasters → WOD. Never drop warmup, main lifts, core, cooldown.
function enforceSessionTime(bt, sessionMinutes) {
  const total = () => bt.run + bt.warmup + bt.mainLifts + bt.wod + bt.accessories + bt.armBlaster + bt.core + bt.cooldown;
  if (total() <= sessionMinutes) return bt;
  // Tier 1: drop accessories
  if (bt.accessories > 0 && total() > sessionMinutes) {
    console.log(`[TimeBudget] Over by ${total() - sessionMinutes}min — dropping accessories (${bt.accessories}min)`);
    bt.accessories = 0; bt.accessoryCount = 0;
  }
  // Tier 2: drop arm blasters
  if (bt.armBlaster > 0 && total() > sessionMinutes) {
    console.log(`[TimeBudget] Still over by ${total() - sessionMinutes}min — dropping arm blaster (${bt.armBlaster}min)`);
    bt.armBlaster = 0;
  }
  // Tier 3: drop WOD (rare — only very short sessions)
  if (bt.wod > 0 && total() > sessionMinutes) {
    console.log(`[TimeBudget] Still over by ${total() - sessionMinutes}min — dropping WOD (${bt.wod}min)`);
    bt.wod = 0;
  }
  // Tier 1: reduce accessories
  if (bt.accessories > 0 && total() > sessionMinutes) {
    const overage = total() - sessionMinutes;
    const cut = Math.min(bt.accessories, overage);
    console.log(`[TimeBudget] Still over by ${overage}min — trimming accessories by ${cut}min`);
    bt.accessories -= cut;
    if (bt.accessories <= 0) { bt.accessories = 0; bt.accessoryCount = 0; }
  }
  if (total() > sessionMinutes) {
    console.log(`[TimeBudget] WARNING: Session still ${total() - sessionMinutes}min over ${sessionMinutes}min budget after all cuts`);
  }
  return bt;
}

// Pick a SUBSET from template exercise pool, rotating across weeks
// Pool of 6 exercises → pick 2-3 per week, different each week
// weeklyCount tracks frequency to prevent any exercise appearing 3+ times in a week
// Movement niche — finer than movement pattern, prevents same-angle/same-motion duplication
// e.g. incline_bench and db_incline_press are both "incline_push" — shouldn't appear in same session
// Pattern matching catches variants not explicitly listed (e.g. db_romanian_deadlift, single_arm_row)
function getMovementNiche(exerciseId) {
  const id = exerciseId?.toLowerCase() || '';

  const NICHE_MAP = {
    // Incline push
    incline_bench: 'incline_push', db_incline_press: 'incline_push', incline_machine_press: 'incline_push',
    // Flat push
    bench_press: 'flat_push', db_bench_press: 'flat_push', machine_chest_press: 'flat_push',
    floor_press: 'floor_push', db_floor_press: 'floor_push',
    // Fly
    db_chest_fly: 'fly', cable_fly: 'fly', db_fly: 'fly',
    // Overhead press
    overhead_press: 'overhead_press', db_shoulder_press: 'overhead_press', machine_shoulder_press: 'overhead_press', push_press: 'overhead_press', db_arnold_press: 'overhead_press', arnold_press: 'overhead_press',
    // Row
    barbell_row: 'row', db_row: 'row', machine_row: 'row', cable_row: 'row', chest_supported_row: 'row', seated_cable_row: 'row', single_arm_cable_row: 'row',
    // Vertical pull
    pull_ups: 'pull_up', chin_ups: 'pull_up', band_assisted_pull_ups: 'pull_up',
    // Squat
    back_squat: 'squat_main', front_squat: 'squat_main',
    goblet_squat: 'squat_light', kb_goblet_squat: 'squat_light', db_goblet_squat: 'squat_light',
    // Hinge — explicit entries
    deadlift: 'hinge_main', sumo_deadlift: 'hinge_main', trap_bar_deadlift: 'hinge_main',
    romanian_deadlift: 'hinge_accessory', db_rdl: 'hinge_accessory', db_romanian_deadlift: 'hinge_accessory', db_stiff_leg_deadlift: 'hinge_accessory',
    // Curl
    bicep_curl: 'curl', hammer_curl: 'curl', cable_bicep_curl: 'curl', concentration_curl: 'curl', barbell_curl: 'curl',
    // Tricep extension
    skull_crushers: 'tricep_ext', overhead_tricep_ext: 'tricep_ext', cable_tricep_pushdown: 'tricep_ext',
    // Lateral raise
    lateral_raise: 'lateral_raise', cable_lateral_raise: 'lateral_raise',
    // Glute/hip extension — hip thrust variants should never pair with each other
    hip_thrust: 'glute_hip_ext', db_hip_thrust: 'glute_hip_ext', glute_bridge: 'glute_hip_ext',
    single_leg_glute_bridge: 'glute_hip_ext',
    // Lunge/split squat — don't pair walking lunges with split squats
    db_lunges: 'lunge_split', barbell_lunge: 'lunge_split',
    split_squat: 'lunge_split', bulgarian_split_squat: 'lunge_split', db_lunge: 'lunge_split',
    // Thruster (squat+press combo) — don't pair barbell and DB thrusters
    thrusters: 'thruster', db_thrusters: 'thruster', kb_thruster: 'thruster',
  };

  if (NICHE_MAP[id]) return NICHE_MAP[id];

  // Pattern-based fallback — catches DB variants, single-arm versions, machine variants
  if (id.includes('romanian_deadlift') || id.includes('_rdl') || id.includes('stiff_leg_deadlift')) return 'hinge_accessory';
  if (id.includes('deadlift')) return 'hinge_main';
  if (id.includes('incline') && (id.includes('press') || id.includes('bench'))) return 'incline_push';
  if ((id.includes('bench_press') || id.includes('chest_press')) && !id.includes('incline')) return 'flat_push';
  if (id.includes('overhead_press') || id.includes('shoulder_press') || id.includes('arnold_press')) return 'overhead_press';
  if (id.includes('_row') || id.startsWith('row_')) return 'row';
  if (id.includes('pull_up') || id.includes('pullup') || id.includes('chin_up')) return 'pull_up';
  if (id.includes('lateral_raise')) return 'lateral_raise';
  if (id.endsWith('_curl') || id.includes('curl_')) return 'curl';
  if (id.includes('tricep') && (id.includes('ext') || id.includes('pushdown') || id.includes('press'))) return 'tricep_ext';

  return null;
}

function rotateExercises(pool, week, recentlyUsed, usedToday, pickCount, weeklyCount) {
  if (pool.length === 0) return [];
  const count = pickCount || Math.min(3, pool.length);

  if (pool.length <= count) {
    return pool.filter(id => !usedToday.has(id));
  }

  const offset = (week - 1) * count;
  const result = [];
  let attempts = 0;
  for (let i = 0; result.length < count && attempts < pool.length * 2; i++) {
    const idx = (offset + i) % pool.length;
    const id = pool[idx];
    attempts++;
    if (usedToday.has(id)) continue;
    // Cap weekly frequency at 2 appearances per exercise
    if (weeklyCount && (weeklyCount[id] || 0) >= 2) continue;
    result.push(id);
    usedToday.add(id);
    if (weeklyCount) weeklyCount[id] = (weeklyCount[id] || 0) + 1;
  }
  return result;
}

// Expand template exercise picks by adding similar exercises from the menu
// Respects archetype equipment preference AND phase progression
// Beginners: machines only in weeks 1-4, add DB in weeks 5-8, barbell in 9+
function expandPool(slotPicks, exerciseMenu, dayConfig, archetype, week) {
  const patterns = [...(dayConfig.primary_patterns || []), ...(dayConfig.secondary_patterns || [])];
  const equipPref = archetype?.equipmentPreference || ['barbell', 'dumbbell', 'kettlebell', 'machine', 'cable', 'bodyweight'];
  const isBeginner = archetype?.exerciseComplexity === 'simple';

  // Re-sort template picks by equipment preference so barbell exercises
  // come first even if a template returned DB variants first
  const exerciseById = Object.fromEntries(exerciseMenu.map(e => [e.id, e]));
  const orderedPicks = [...slotPicks].sort((a, b) => {
    const aEquip = exerciseById[a]?.equipment || 'bodyweight';
    const bEquip = exerciseById[b]?.equipment || 'bodyweight';
    const aRank = equipPref.indexOf(aEquip);
    const bRank = equipPref.indexOf(bEquip);
    return (aRank >= 0 ? aRank : 99) - (bRank >= 0 ? bRank : 99);
  });

  const pool = [];
  const poolSet = new Set();

  // For beginners: restrict equipment by phase
  // 'simple' complexity (overweight_beginner) WITH alternatives: DB/KB/machine/cable/BW only
  //   — barbell introduces form complexity + sudden weight jumps (45 lb floor)
  //   — but if barbell is their ONLY loaded equipment, keep it (better than BW-only)
  // Other beginners: barbell unlocked at week 9 after building confidence
  const userEquipSet = new Set((archetype?.equipmentPreference || []).map(e => e.toLowerCase()));
  const hasAlternatives = exerciseMenu.some(e => e.equipment === 'dumbbell' || e.equipment === 'machine' || e.equipment === 'cable');
  let allowedEquipment;
  if (isBeginner) {
    if (week <= 4 && hasAlternatives) {
      // Weeks 1-4: machines/DBs/KBs only (learn movement patterns safely)
      allowedEquipment = new Set(['machine', 'cable', 'dumbbell', 'kettlebell', 'bodyweight']);
    } else if (week <= 8 && archetype?.exerciseComplexity === 'simple' && hasAlternatives) {
      // Overweight beginners: extend DB/machine preference through week 8
      allowedEquipment = new Set(['machine', 'cable', 'dumbbell', 'kettlebell', 'bodyweight']);
    } else {
      allowedEquipment = null; // week 5+ (or week 9+ for overweight) — barbell unlocked
    }
  }

  // Slot seeds and rotation candidates use the same phase restrictions.
  const eligible = ex=>patterns.includes(ex.pattern) && (!allowedEquipment || allowedEquipment.has(ex.equipment)) &&
    !(isBeginner && /ab.?wheel|toes.?to.?bar|muscle.?up|pistol|handstand|jump.?squat|thruster|clean.?press|push.?press|snatch/i.test(ex.id));
  for (const id of orderedPicks) {
    if (exerciseById[id] && eligible(exerciseById[id]) && !poolSet.has(id)) {
      pool.push(id);
      poolSet.add(id);
    }
  }
  const sorted = exerciseMenu
    .filter(ex=>!poolSet.has(ex.id) && eligible(ex))
    .sort((a, b) => {
      const aRank = equipPref.indexOf(a.equipment);
      const bRank = equipPref.indexOf(b.equipment);
      const aScore = aRank >= 0 ? aRank : 99;
      const bScore = bRank >= 0 ? bRank : 99;
      const aSource = a.source === 'seed' || !a.source ? 0 : 1;
      const bSource = b.source === 'seed' || !b.source ? 0 : 1;
      return (aScore + aSource * 10) - (bScore + bSource * 10);
    });

  for (const ex of sorted) {
    pool.push(ex.id);
    poolSet.add(ex.id);
    if (pool.length >= 10) break;
  }

  return pool;
}

// ═══════════════════════════════════════════════════════════════
// WOD exercise builder — from seed data
// ═══════════════════════════════════════════════════════════════

export function buildWodExercises(wod, equipmentDetails, workingWeights, experience) {
  if (!wod) return [];
  // Parse movements — could be JSON string from DB or array from seed
  let movements = wod.movements;
  if (typeof movements === 'string') {
    try { movements = JSON.parse(movements); } catch { movements = [movements]; }
  }
  if (!Array.isArray(movements) || movements.length === 0) {
    console.warn(`[WOD] ${wod.name} has no parseable movements:`, wod.movements);
    return [];
  }

  // Extract rounds from scheme
  const scheme = (wod.scheme || '').toLowerCase();
  let rounds = '';
  const roundMatch = scheme.match(/(\d+)\s*round/i);
  if (roundMatch) rounds = `${roundMatch[1]} rounds`;
  else if (/amrap/i.test(scheme)) rounds = scheme.toUpperCase();
  else if (/^\d+[-\/]/.test(scheme)) rounds = scheme; // "21-15-9"

  const exercises = [];
  for (let i = 0; i < movements.length; i++) {
    const movement = movements[i];
    const parsed = parseWodMovement(movement, wod.scheme, i);
    const exerciseId = fuzzyMatchWodMovement(parsed.name);
    if (!exerciseId) throw new Error("Unrecognized WOD movement");
    // Individual WOD movement parsing — silent (use [PlanV5] WOD assigned log for tracking)
    let weight = parsed.weight || wod.rxWeight || wod.rx_weight;
    if (/^(wall_balls|ball_slams)$/.test(exerciseId)) weight = 'Available ball';
    // If no weight specified but it's a barbell exercise, estimate from working weights
    if (!weight || weight === 'BW') {
      const isBarbell = /clean|jerk|snatch|deadlift|squat|press|thruster/i.test(exerciseId);
      if (isBarbell && workingWeights) {
        const ww = workingWeights.squat || workingWeights.deadlift || workingWeights.bench;
        if (ww) {
          const wodWeight = Math.round(parseFloat(ww) * 0.55 / 5) * 5; // 55% for conditioning
          weight = `${wodWeight} lb`;
        } else {
          weight = 'BW';
        }
      } else {
        weight = 'BW';
      }
    }
    // Strip non-weight parentheticals like "(max reps)", "(each arm)", "(alternating)"
    if (weight && !/\d/.test(weight) && weight !== 'Available ball') weight = 'BW';
    weight = scaleWodWeight(weight, exerciseId, equipmentDetails, workingWeights, experience);
    let reps = parsed.reps;
    if (/^\d+\s*m$/i.test(reps) && !/run|row|bike|ski|sprint/i.test(exerciseId)) {
      reps = `${Math.max(5, Math.round(parseInt(reps) / 10))}`;
    }
    // WOD format: no "1x" prefix — just reps. Rounds shown in block header.
    exercises.push({
      id: exerciseId, sets: reps, reps, weight,
      notes: i === 0 ? `${wod.name} \u2014 ${wod.type}${rounds ? ` \u2022 ${rounds}` : ''}${wod.timeCap ? ` (${wod.timeCap})` : ''}` : null,
    });
  }
  return exercises;
}

function parseWodMovement(movement, scheme, index) {
  const distance = movement.match(/^(\d+(?:\.\d+)?)\s*(miles?|mi|km|meters?|m)\s+(run|row|bike|jog)\b/i);
  if (distance) {
    const unit=/^mi/i.test(distance[2])?'mi':/^km/i.test(distance[2])?'km':'m';
    return {name:distance[3],reps:distance[1]+unit,weight:null};
  }
  // Format: "155/105 pound Deadlift, 12 reps" (weight first, reps at end)
  const weightFirstMatch = movement.match(/^(\d+\/?\d*)\s*(?:pound|lb|#)\s+(.+?)(?:,\s*(\d+)\s*reps?)?$/i);
  if (weightFirstMatch) {
    const weight = weightFirstMatch[1] + ' lb';
    const name = weightFirstMatch[2].replace(/,\s*$/, '').trim();
    const reps = weightFirstMatch[3] || '10';
    return { name, reps, weight };
  }

  // Format: "12 Deadlifts (225 lb)"
  const repNameMatch = movement.match(/^(\d+)\s+(.+)$/);
  if (repNameMatch) {
    const name = repNameMatch[2].replace(/\s*\([^)]+\)/, '').trim();
    const weightMatch = movement.match(/\(([^)]+)\)/);
    return { name, reps: repNameMatch[1], weight: weightMatch ? weightMatch[1] : null };
  }

  // Format: "400m Run"
  const distMatch = movement.match(/^(\d+\s*m)\s+(.+)$/i);
  if (distMatch) return { name: distMatch[2].trim(), reps: distMatch[1], weight: null };

  // Format: "Run 800 meters" or "Run 800m" or "Run 6 miles" (name first, distance at end)
  const nameDistMatch = movement.match(/^(.+?)\s+(\d+)\s*(?:meters?|yards?|feet|ft|miles?|m)$/i);
  if (nameDistMatch) {
    const unit = /mile/i.test(movement) ? 'mi' : 'm';
    return { name: nameDistMatch[1].trim(), reps: nameDistMatch[2] + unit, weight: null };
  }

  // Format: "Run 800m" with no space between number and m
  const compactDistMatch = movement.match(/^(.+?)\s+(\d+)(m|mi|km)\b/i);
  if (compactDistMatch) return { name: compactDistMatch[1].trim(), reps: compactDistMatch[2] + compactDistMatch[3], weight: null };

  // Fallback: exercise name only, reps from scheme
  const nameOnly = movement.replace(/\s*\([^)]+\)/, '').replace(/\s*\d+\/\d+#?\s*$/, '').trim();
  const weightMatch = movement.match(/(\d+\/\d+)\s*(?:#|lb)/i) || movement.match(/\(([^)]+)\)/);
  const schemeNums = (scheme || '').match(/\d+/g);
  return { name: nameOnly, reps: schemeNums ? schemeNums.join('-') : '10', weight: weightMatch ? weightMatch[1] + ' lb' : null };
}

function fuzzyMatchWodMovement(name) {
  // Normalize: lowercase, hyphens→spaces, & → and, strip non-alpha except spaces
  const n = name.toLowerCase().replace(/[-_]/g, ' ').replace(/&/g, 'and').replace(/[^a-z\s]/g, '').trim();

  // Unsupported variants must not silently become different exercises.
  if (/overhead squat|sumo deadlift high pull|ski erg|skin the cat|inverted hang|triple under|ghd sit|squat clean|hip touch|hanging hip|sandbag over|weighted pull up|^max |power snatch|toes through ring|bar muscle up/.test(n)) return null;
  // Ordered from most specific to least — first match wins
  const MAP = [
    ['kb snatch', 'kb_snatch'], ['kettlebell snatch', 'kb_snatch'], ['burpee box jump', 'burpee_box_jumps'],
    ['dumbbell thruster', 'db_thrusters'], ['dumbbell snatch','db_snatches'],
    // Gymnastics
    ['handstand push ups', 'handstand_push_ups'], ['handstand push up', 'handstand_push_ups'],
    ['hspu', 'handstand_push_ups'], // acronym
    ['muscle ups', 'muscle_ups'], ['muscle up', 'muscle_ups'],
    ['pistol squats', 'pistol_squats'], ['pistol squat', 'pistol_squats'],
    ['one legged squat', 'pistol_squats'], ['single leg squat', 'pistol_squats'],
    ['toes to bar', 'toes_to_bar'],
    ['knees to elbow', 'hanging_knee_raise'], ['knees to chest', 'hanging_knee_raise'],
    ['rope climb', 'rope_climb'], ['rope ascent', 'rope_climb'],
    ['ring dip', 'dips'],
    ['l pull up', 'pull_ups'], ['chest to bar', 'pull_ups'],
    ['strict pull up', 'pull_ups'],
    ['wall climb', 'wall_climb'],
    // Bodyweight
    ['pull ups', 'pull_ups'], ['pullups', 'pull_ups'], ['pull up', 'pull_ups'],
    ['chin ups', 'chin_ups'],
    ['push ups', 'push_ups'], ['pushups', 'push_ups'], ['push up', 'push_ups'],
    ['air squats', 'air_squats'], ['airsquats', 'air_squats'],
    ['burpees', 'burpees'], ['burpee', 'burpees'],
    ['sit ups', 'sit_ups'], ['situps', 'sit_ups'],
    ['box jumps', 'box_jumps'], ['box jump', 'box_jumps'],
    ['box step', 'box_step_ups'],
    ['double under', 'double_unders'],
    ['dips', 'dips'], ['step ups', 'step_ups'],
    ['bear crawl', 'bear_crawl'],
    ['broad jump', 'broad_jump'], ['standing broad', 'broad_jump'],

    ['walking lunge', 'db_walking_lunges'], ['lunge step', 'db_walking_lunges'], ['lunges', 'db_walking_lunges'],
    ['back extension', 'back_extension'],
    // Barbell — specific before general
    ['clean and jerk', 'clean_and_jerk'], ['cleanand jerk', 'clean_and_jerk'],
    ['hang power clean', 'hang_clean'],
    ['power clean', 'power_clean'],
    ['hang clean', 'hang_clean'],
    ['benchpress', 'bench_press'], ['bench press', 'bench_press'], // no-space variant
    ['shoulder to overhead', 'overhead_press'], ['overhead press', 'overhead_press'],
    ['push press', 'push_press'], ['push jerk', 'push_jerk'],
    ['jerk', 'push_jerk'], // generic jerk after specific
    ['front squat', 'front_squat'], ['back squat', 'back_squat'],

    ['sumo deadlift', 'sumo_deadlift'],
    ['deadlift', 'deadlift'],
    ['thruster', 'thrusters'], ['snatch', 'snatch'],
    ['clean', 'power_clean'], // generic clean — after specific cleans
    ['weighted lunge', 'db_walking_lunges'],
    // KB
    ['kb swing', 'kb_swings'], ['kettlebell swing', 'kb_swings'], ['kettle swing', 'kb_swings'],
    ['russian kettle', 'kb_swings'], ['swings', 'kb_swings'],
    ['kb snatch', 'kb_snatch'], ['kettlebell snatch', 'kb_snatch'],
    ['turkish get up', 'turkish_getup'], ['turkish getup', 'turkish_getup'],
    // DB
    ['dumbbell snatch', 'snatch'], ['dumbbell thruster', 'db_thrusters'],
    ['dumbbell walking lunge', 'db_walking_lunges'],
    ['dumbbell waiter walk', 'farmer_walk'],
    // Other
    ['wall ball', 'wall_balls'], ['wallball', 'wall_balls'],
    ['ball slam', 'ball_slams'], ['med ball', 'wall_balls'],
    ['farmer walk', 'farmer_walk'], ['farmer carry', 'farmer_walk'], ['farmers carry', 'farmer_walk'],
    ['sandbag carry', 'sandbag_carry'],
    ['battle rope', 'battle_ropes'],

    ['squats', 'air_squats'], // generic "squats" → air squats
    // Cardio
    ['shuttle sprint', 'easy_run'], ['sprint', 'easy_run'],
    ['mile run', 'easy_run'], ['meter run', 'easy_run'], ['run', 'easy_run'],
    ['jog', 'easy_run'],
    ['row', 'rowing_machine'], ['bike', 'assault_bike'],
  ];

  for (const [key, id] of MAP) { if (n.includes(key)) return id; }

  return null;
}

export function scaleWodWeight(weight, exerciseId, equipmentDetails, workingWeights, experience) {
  if (/^(air_squats|push_ups|pull_ups|sit_ups|burpees|easy_run|jump_rope|handstand_push_ups|muscle_ups|dips|box_jumps|box_step_ups|burpee_box_jumps|double_unders|rowing_machine|assault_bike|toes_to_bar|rope_climb|mountain_climbers|plank|pistol_squats|v_ups)$/.test(exerciseId)) return 'BW';
  if (!weight || weight === 'BW') return weight;
  equipmentDetails = equipmentDetails || {};
  const match = weight.match(/(\d+)(?:\/(\d+))?\s*(?:lb|lbs|#)?/i);
  if (!match) return weight;
  const rxWeight = parseInt(match[1]);
  if (!rxWeight) return weight;

  const isBarbell = !/^db_|^kb_/.test(exerciseId) && /deadlift|squat|clean|snatch|jerk|press|thruster/i.test(exerciseId);
  const isKB = /kb|swing|kettlebell/i.test(exerciseId) || /kb|pood/i.test(weight.toLowerCase());
  const isDB = /dumbbell|db/i.test(exerciseId);

  if (isBarbell) {
    const max = equipmentDetails.barbell?.maxWeight ? parseFloat(equipmentDetails.barbell.maxWeight) : null;
    let scaled = rxWeight;

    if (workingWeights) {
      // Scale based on user's actual working weight for this pattern
      const ww = /deadlift/i.test(exerciseId) ? workingWeights.deadlift
        : /squat|thruster/i.test(exerciseId) ? workingWeights.squat
        : /clean|snatch|jerk/i.test(exerciseId) ? workingWeights.squat
        : /press/i.test(exerciseId) ? workingWeights.overhead_press
        : null;
      if (ww) {
        const userMax = parseFloat(ww) * 1.3;
        const wodTarget = Math.round(userMax * 0.55 / 5) * 5; // 55% of 1RM for conditioning
        scaled = Math.min(rxWeight, wodTarget);
      } else {
        // Has some working weights but not for this pattern — use experience fallback
        const EXP_SCALE = { beginner: 0.50, intermediate: 0.65, advanced: 0.85, elite: 1.0 };
        scaled = Math.round(rxWeight * (EXP_SCALE[experience] || 0.65) / 5) * 5;
      }
    } else {
      // No working weights at all — scale by experience level
      const EXP_SCALE = { beginner: 0.50, intermediate: 0.65, advanced: 0.85, elite: 1.0 };
      scaled = Math.round(rxWeight * (EXP_SCALE[experience] || 0.65) / 5) * 5;
    }

    scaled = Math.min(scaled, rxWeight, max || Infinity);
    if (scaled < 45) return 'Technique bar or lighter variation';
    const isScaled = scaled !== rxWeight;
    return `${scaled} lb${isScaled ? ' (scaled)' : ' (Rx)'}`;
  }

  if (isKB && equipmentDetails.kettlebell?.weights) {
    const kbWeights = equipmentDetails.kettlebell.weights.split(',').map(w => parseFloat(w.trim())).filter(w => w > 0).sort((a, b) => b - a);
    if (kbWeights.length > 0) {
      const available = kbWeights.filter(w => w <= rxWeight);
      if (!available.length) return 'Lighter kettlebell or substitute';
      const bestKB = available[0];
      return bestKB === rxWeight ? `${bestKB} lb KB (Rx)` : `${bestKB} lb KB (scaled)`;
    }
  }

  if (isDB && equipmentDetails.dumbbells?.maxWeight) {
    const dbMax = parseFloat(equipmentDetails.dumbbells.maxWeight);
    if (dbMax > 0 && rxWeight > dbMax) return `${dbMax} lb (scaled)`;
    return `${rxWeight} lb (Rx)`;
  }

  return `${rxWeight} lb`;
}


function generateUUID() { return 'xxxx-xxxx-xxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16)); }
function addWeeks(d, w) { return addDays(d, w * 7); }
