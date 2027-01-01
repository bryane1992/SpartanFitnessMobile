// Training templates and a pure, offline candidate generator. No AI response enters these functions.
import {trainingCatalog as catalog,rotate} from './trainingCatalog';
import {buildExerciseMenu} from './menuBuilder';
import {detectArchetype,adjustArchetypeForEquipment} from './archetypes';
import {calculateWeight} from './progressionRules';
import {isDeloadWeek} from './phaseCalculator';
import {mixedCircuit,conditioningMode,bellyBurner,coreFinisher,pacedWod} from './conditioning';
import {capacity,startingDose} from './fitnessAssessment';
import {muscleTargets} from './daySwaps';
import {started,injuryLanguage} from './coachFollowup';
import {canScheduleRun,runningOnly,makeRunPlan} from './runPlan';
import {usesEquipment} from './sessionLimits';

export const weights={recovery:30,balance:20,goal:20,preference:10,variety:10,continuity:10};

const prep=['arm_circles','wall_angels','wrist_circles','cat_cow'];
const cool=['shoulder_stretch','lat_stretch','chest_doorway_stretch','wrist_flexor_stretch'];
const lowerPrep=['ankle_circles','knee_circles','hip_90_90'];
const lowerCool=['seated_calf_stretch','glute_stretch_seated','hamstring_stretch'];
const presses=['db_floor_press','db_bench_press','machine_chest_press'];
const pushups=['push_ups','wall_push_ups','incline_push_ups','knee_push_ups'];
const push=[...presses,...pushups];
const pull=['chest_supported_row','machine_row','cable_row','db_seal_row'];
const slot=(pattern,ids)=>({pattern,ids});
const overhead=slot('vertical_push',['db_shoulder_press','machine_shoulder_press']);
const pulldown=slot('vertical_pull',['lat_pulldown','band_assisted_pull_ups','pull_ups','chin_ups']);
const squat=['db_goblet_squat','kb_goblet_squat','leg_press','air_squats','supported_squat'];
const hinge=['db_romanian_deadlift','romanian_deadlift','glute_bridge'];
const core=['dead_bug','bird_dog','plank','standing_march'];
const pressSlot=slot('horizontal_push',push),rowSlot=slot('horizontal_pull',pull);
const squatSlot=slot('squat',squat),hingeSlot=slot('hinge',hinge),coreSlot=slot('core',core);

// Include bench-free and limited-equipment options in shorter sessions.
const quickPress=slot('horizontal_push',[...presses,'bench_press',...pushups]);
const quickRow=slot('horizontal_pull',[...pull,'db_row','barbell_row']);
const upperMobility=['wall_angels','thoracic_rotation','cat_cow'];
// Preserve the same preview identifiers so confirmations are rebuilt using
// the athlete's current assessment, with no floor movements sneaking back in.
function uprightMobility(template) {
  if (template.id==='restore-upper') return {...template,title:'Standing upper-body mobility',
    warm:'arm_circles',cool:'wrist_flexor_stretch',
    slots:['wrist_circles','shoulder_stretch','neck_stretch'].map(id=>slot('upperMobility',[id]))};
  if (template.id==='restore-full') return {...template,title:'Gentle standing mobility',
    warm:'arm_circles',cool:'calf_stretch_wall',
    slots:[slot('upperMobility',['wrist_circles']),slot('upperMobility',['shoulder_stretch']),slot('lowerMobility',['ankle_circles'])]};
  return template;
}
const upperCoreTemplates=[
  {id:'upper-core',title:'Upper body + Belly Burner',slots:[quickPress,quickRow]},
  {id:'push-core',title:'Upper push + Belly Burner',slots:[quickPress]},
  {id:'pull-core',title:'Upper pull + Belly Burner',slots:[quickRow]},
  {id:'mobility-core',title:'Upper mobility + Belly Burner',slots:[],warm:'arm_circles',extendedPrep:true},
  {id:'core-only',title:'Belly Burner only',slots:[]},
].map(t=>({...t,area:'upper',kind:t.slots.length || t.extendedPrep?'hybrid':'wod',coreFinisher:true}));

// Explicit ordered slots keep even an unusual catalog row out of unrelated sessions.
const biceps=slot('arm_pull',['bicep_curl','hammer_curl','cable_curl']);
const triceps=slot('arm_push',['overhead_tricep_ext','cable_tricep_pushdown']);
// Fallbacks for equipment requests when only one movement group is free
// or a full template would exceed the time budget.
const gearPairs=[
  {id:'short-upper',area:'upper',title:'Upper-body strength',slots:[quickPress,quickRow]},
  {id:'short-push',area:'upper',title:'Chest and triceps',slots:[quickPress,triceps]},
  {id:'short-pull',area:'upper',title:'Back and biceps',slots:[quickRow,biceps]},
  {id:'short-lower',area:'lower',title:'Lower-body strength',slots:[squatSlot,hingeSlot]},
].map(t=>({...t,kind:'strength'}));
const pairedTemplates=[
  {id:'legs-back',area:'full',title:'Legs and back',slots:[squatSlot,hingeSlot,quickRow]},
  {id:'chest-arms',area:'upper',title:'Chest and arms',slots:[quickPress,biceps,triceps]},
];

// Compose a small set of goal-specific routines, using the same curated
// slots as the standard templates. Every variant must cover every target.
const goalSlots={
  chest:[quickPress],back:[quickRow,pulldown],arms:[biceps,triceps],shoulders:[overhead],
  legs:[squatSlot,hingeSlot],glutes:[hingeSlot],core:[coreSlot]
};
const approaches=['balanced','alternate','compact'];
function goalTemplates(request,allowed) {
  const targets=request.targets;
  if (request.kind!=='strength' || !Array.isArray(targets) || !targets.length || targets.length>3 ||
      new Set(targets).size!==targets.length || !targets.every(t=>Object.hasOwn(goalSlots,t))) return [];
  const lower=targets.some(t=>['legs','glutes'].includes(t));
  const upper=targets.some(t=>!['legs','glutes','core'].includes(t));
  const area=lower ? upper?'full':'lower' : 'upper';
  const label=targets.map(t=>t[0].toUpperCase()+t.slice(1)).join(' + ');
  const order=[...new Set([...(request.approaches || []),...approaches])].filter(id=>approaches.includes(id));
  // The second short variant is a fallback for a blocked pattern or a
  // rejected preview. It is never a command the model can supply.
  return [...order,'express'].flatMap(approach=>{
    const alternate=approach==='alternate' || approach==='express',compact=approach==='compact' || approach==='express';
    const pools=targets.map(t=>goalSlots[t].filter(s=>s.ids.some(id=>allowed.has(id)))
      .filter(s=>t!=='legs' || !targets.includes('glutes') || s!==hingeSlot));
    if (pools.some(pool=>!pool.length)) return [];
    const slots=pools.map(pool=>alternate ? pool.at(-1) : pool[0]);
    if (!compact) {
      for (const s of pools.flat()) if (slots.length<3 && !slots.includes(s)) slots.push(s);
    }
    return [{id:'goal-'+approach,kind:'strength',area,slots,compact,alternate,goal:true,
      title:label+' · '+(compact?(alternate?'Express B':'Express'):alternate?'Alternate lifts':'Strength')}];
  });
}

const templates=[
  {id:'restore-full',title:'Gentle full-body stretch',kind:'mobility',area:'full',
    warm:'arm_circles',cool:'hamstring_stretch',slots:[
      slot('upperMobility',['thoracic_rotation']),slot('upperMobility',['shoulder_stretch']),
      slot('lowerMobility',['glute_stretch_seated'])]},
  {id:'restore-upper',title:'Upper-body mobility',kind:'mobility',area:'upper',
    slots:upperMobility.map(id=>slot('upperMobility',[id]))},
  {id:'restore-lower',title:'Gentle leg mobility',kind:'mobility',area:'lower',slots:[
    slot('lowerMobility',['hip_90_90']),slot('lowerMobility',['glute_stretch_seated']),slot('lowerMobility',['hamstring_stretch'])]},
  {id:'upper',title:'Upper-body strength',kind:'strength',area:'upper',slots:[pressSlot,rowSlot,coreSlot]},
  {id:'lower',title:'Lower-body strength',kind:'strength',area:'lower',slots:[squatSlot,hingeSlot,coreSlot]},
  {id:'strength',title:'Full-body strength',kind:'strength',area:'full',slots:[squatSlot,pressSlot,rowSlot]},
  {id:'obstacle',title:'Grip and carry',kind:'spartan',area:'full',slots:[
    slot('carry',['db_farmer_walk','farmer_walk','kb_carry','sandbag_carry']),rowSlot,coreSlot]},
  {id:'easy-run',title:'Easy run',kind:'run',area:'lower',slots:[slot('cardio',['easy_run'])]},
  {id:'circuit',title:'Mixed conditioning',kind:'wod',area:'full',slots:[]},
  {id:'hybrid',title:'Strength and conditioning',kind:'hybrid',area:'full',slots:[squatSlot,rowSlot]},
];

export const avoidLegWork=text=>/\b(?:(?:no|avoid|skip|rest|spare|(?:don['’]?t|do not) (?:use|train|work|stretch)) (?:any |my |the )?(?:legs?|lower[ -]body)|leave my legs alone|give my legs a break)\b/i.test(text);
export const avoidUpperWork=text=>/\b(?:(?:no|avoid|skip|rest|spare|(?:don['’]?t|do not) (?:use|train|work|stretch)) (?:any |my |the )?(?:upper[ -]body|arms?|shoulders?)|leave my upper body alone)\b/i.test(text);

export function offlineSeverity(text) {
  if (/\b(?:barely slept|no sleep|(?:slept|got) (?:maybe |only |about |just )?(?:one|two|three|[0-3]) (?:hours?|hrs?)\b(?: of sleep)?|(?:one|two|three|[0-3]) (?:hours?|hrs?) of sleep)\b/i.test(text)) return 'high';
  if (/\b(?:(?:extremely|very|incredibly) (?:sore|tired)|exhausted|utterly spent)\b/i.test(text)) return 'high';
  return /\b(?:mild(?:ly)?|slight(?:ly)?|a (?:little|bit)) (?:sore(?:ness)?|tired|fatigue)\b/i.test(text)?'mild':'moderate';
}

// Restrict spelling corrections to workout phrases. Preserve the user's chat.
const spokenMinutes=Object.fromEntries(
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ').map((word,i)=>[word,i]));
const tens={twenty:20,thirty:30,forty:40,fifty:50,sixty:60,seventy:70,eighty:80,ninety:90};
const minuteWords=new RegExp('\\b(?:('+Object.keys(tens).join('|')+')(?:[ -]('+Object.keys(spokenMinutes).slice(1,10).join('|')+'))?|('+
  Object.keys(spokenMinutes).join('|')+'))(?=[ -]+(?:mins?|minutes?)\\b)','gi');
export function normalizeSession(text) {
  return text.replace(/\bupp?[a-z]?er(?=[ -]body\b)/gi,'upper')
    .replace(/\b(?:a )?quarter (?:of )?(?:an? )?hour\b/gi,'15 minutes')
    .replace(/\bhalf (?:an? )?hour\b/gi,'30 minutes')
    .replace(minuteWords,(_,t,n,s)=>String((t?tens[t.toLowerCase()]:0)+spokenMinutes[(n || s || 'zero').toLowerCase()]))
    .replace(/\bchain(?= (?:my |the )?(?:main )?(?:workout|session) (?:to|into) )/gi,'change');
}

// An elapsed duration describes past work. It must never become a new time ceiling.
function elapsed(text) {
  return /\b(?:took(?: me)?|lasted|finished(?: (?:it|(?:my |the )?(?:session|workout|wod)))? in|(?:was|got) done in|(?:workout|session|wod) was)\s+(?:(?:only|just|about|around|under) )*(\d{1,3})[ -]*(?:minutes?|mins?|m)\b/i.exec(text);
}
export function durationReport(input) {
  const text=normalizeSession(input);
  const report=elapsed(text);
  if (!report || !Number(report[1]) ||
      /\b(?:give me|make|build|add|change|adjust|swap|replace|shorten|longer|next time|time left|i (?:only )?have|instead|another|can you|more work|more time)\b/i.test(text)) return null;
  return Number(report[1]);
}

// The time available for the whole workout and a requested finisher length
// are different constraints. Apply these to local and model-routed turns.
export function sessionDetails(text) {
  text=normalizeSession(text);
  const normalized=text.replace(elapsed(text)?.[0] || '','');
  const upper=/\bupper[ -]body\b/i.test(text) && !avoidUpperWork(text) &&
    !/\b(?:without|not|exclude) (?:any |my |the )?upper[ -]body\b/i.test(text);
  const core=/\b(?:belly[ -]burner|abs?|core|abdominals?)\b/i.test(text) &&
    !/\b(?:avoid|skip|no|without|exclude) (?:any |the )?(?:belly|abs?|core|finisher)\b/i.test(text);
  const untimed=/\b(?:avoid|skip|no|without|exclude) (?:any |the )?(?:wods?|conditioning|timers?)\b|\buntimed\b/i.test(text);
  const easy=/\b(?:easy|chill|conversational|[1-3] (?:out of|\/) 10|light(?:er)?|gentle|low[ -]intensity|deload|take it easy|(?:nothing|not|isn['’]?t|won['’]?t be) (?:(?:too|very|super|that) )?(?:hard|heavy|intense|difficult|crazy|brutal))\b/i.test(text);
  // A request for a WOD can also contain a time limit. "I have a WOD"
  // by itself describes the current plan and does not request a replacement.
  const standalone=!untimed && !(upper && core) && !/\b(?:finisher|strength|lifts?|hybrid|plus|after|before|add|instead of a wod|not a wod)\b/i.test(text) &&
    /(?:^(?:a |just |an? easy )?|\b(?:give me|want|need|make|generate|build|do|schedule|plan|create|only have|got|(?:can|could|may) (?:i|we) (?:actually |just |please )*(?:have|get|try)|how about|what about|switch (?:it )?to|replace .{1,25} with|swap .{1,25} for)\b.{0,38}?)\bwod\b/i.test(normalized);
  const mainWod=standalone || /\b(?:(?:whole |entire |main )?(?:workout|session|day) (?:to|into|with|as) (?:a |an )?(?:upper[ -]body )?wod|wod only|(?:just|only) (?:a |the )?wod|make (?:it|that|today) (?:a |an )?wod)\b/i.test(text);
  const returning=/\b(?:took (?:some )?time off|(?:weeks?|months?) (?:off|away)|(?:back|returning|restarting) after|(?:been|took) (?:a (?:while|break)|some time) (?:off|since)|(?:haven['’]?t|have not) (?:worked out|trained|lifted)|it['’]?s been a while)\b/i.test(text);
  const limits=[],finishers=[];
  for (const m of normalized.matchAll(/\b(\d{1,3})\s*[- ]?(?:minutes?|mins?|m)\b/gi)) {
    const before=normalized.slice(0,m.index);
    const after=normalized.slice(m.index+m[0].length);
    const component=upper && core && !/\b(?:have|got|only|total of)\s*$/i.test(before) &&
      !/^\s*(?:total|overall|today|in all)\b/i.test(after) &&
      (/^\s*(?:belly[ -]burner|(?:core|ab[s]?)\s+(?:wod|finisher|burner|circuit)|wod|finisher|emom)\b/i.test(after) ||
        /\b(?:finisher|wod|belly[ -]burner|emom)\s*(?:of|for)?\s*$/i.test(before));
    (component?finishers:limits).push(Number(m[1]));
  }
  return {minutes:limits.length?Math.min(...limits):null,upper,upperCore:upper && core,returning,untimed,mainWod,easy,
    finisherMinutes:finishers.length?Math.min(...finishers):null};
}

export function workoutRequest(text,concern='') {
  if (injuryLanguage(text) || injuryLanguage(concern) || /\b(?:benchmark|retest)\b/i.test(text)) return null;
  text=normalizeSession(text);
  const details=sessionDetails(text);
  const legMobility=/\b(?:stretch(?:ing)?(?: out)? (?:my |the )?(?:legs?|quads?|calves|hamstrings?|glutes?)|(?:legs?|lower[ -]body) (?:stretches|stretching|recovery|mobility)|(?:recovery|mobility|stretches)(?: workout| routine)? for (?:my |the )?(?:legs?|lower[ -]body|quads?|glutes?|hamstrings?))\b/i.test(text);
  const recovery=legMobility || !!concern || /\b(?:recovery|mobility|recover|stretch(?:ing|es)?|loosen up)\b/i.test(text);
  const modify=/short on time|trim (?:my|this|today|it)|shorter|cut .*(?:short|down)|only (?:have|got) \d+|shorten|lighten|deload|lighter (?:session|workout)/i.test(text) ||
    details.minutes!=null && /\b(?:version of|out (?:the )?door in|before i (?:go|leave)|until i (?:go|leave))\b/i.test(text) ||
    details.minutes!=null && /\b(?:only|just|have|got|left|spare)\b/i.test(text);
  if (!modify && !recovery && !details.mainWod && !(details.upper && (details.minutes!=null || details.upperCore && /\b(?:today|workout|please|session|wod|finisher)\b/i.test(text))) &&
      !/\b(?:build|create|generate|replace|schedule|fit me in|give me|design|make|plan|need|want|prefer|different)\b.{0,60}\b(?:session|workout|wod|routine|training|run|strength|upper[ -]body|lower[ -]body)\b/i.test(text)) return null;
  const noLegs=avoidLegWork(text) || avoidLegWork(concern);
  const noUpper=avoidUpperWork(text) || avoidUpperWork(concern);
  if (!concern && (/\b(?:explain|why|never|next week|tomorrow)\b/i.test(text) ||
      (!noLegs && !noUpper && /\b(?:don't|don’t|do not)\b/i.test(text)))) return null;
  const fatigue=concern || (recovery && /sore|tired|fatigue|toast|cooked|avoid/i.test(text) ? text : '');
  const allOver=/\b(?:(?:full|whole|entire)[ -]body|all over|everywhere|head to toe)\b/i;
  const legs=allOver.test(fatigue) || /\b(?:legs?|piernas|wheels|squats?|deadlifts?|lower[ -]body|quads?|shins?|calves|hamstrings?|hammies|thighs?|glutes?|knees?)\b/i.test(fatigue);
  const upper=allOver.test(fatigue) || /\b(?:upper[ -]body|arms?|shoulders?|delts?|lats?|bench|chest|back(?![ -]to[ -]back| squat| off)|elbows?)\b/i.test(fatigue);
  const focus=legMobility?'lower':/upper[ -]body/i.test(text)?'upper':/lower[ -]body/i.test(text)?'lower':null;
  const kind=recovery?'mobility':details.mainWod?'wod':details.upperCore?'hybrid':modify && !focus?'modified':/hybrid/i.test(text)?'hybrid':/wod|conditioning|crossfit/i.test(text)?'wod':
    /spartan|obstacle|grip/i.test(text)?'spartan':/\brun\b/i.test(text)?'run':/strength|lifting|upper[ -]body|lower[ -]body/i.test(text)?'strength':null;
  const area=recovery && noLegs?'upper':recovery && noUpper?'lower':recovery && allOver.test(text)?'full':
    legMobility?'lower':legs||upper?null:focus;
  return {kind,focus:area,legs,upper,minutes:details.minutes,
    ...(!recovery && details.upperCore?{upperCore:true,finisherMinutes:details.finisherMinutes,untimed:details.untimed}:{}),
    ...(!recovery && details.returning?{returning:true}:{}),
    ...(fatigue?{severity:offlineSeverity(fatigue)}:{}),...(noUpper?{noUpper:true}:{}),
    bodyweight:/body[ -]?weight only|no (?:equipment|gear)|without (?:any )?(?:equipment|weights)/i.test(text),
    easy:details.returning || details.easy,noLegs};
}

export function getAthleteProfile(profile,request) {
  // A temporary gear restriction can only remove items from the actual profile.
  const user=request.bodyweight ? {...profile,equipment:[]} : request.gear ?
    {...profile,equipment:(profile.equipment || []).filter(id=>request.gear.includes(id))} : profile;
  const archetype=adjustArchetypeForEquipment(detectArchetype(user),user.equipment || []);
  const menu=buildExerciseMenu(user,archetype,true);
  const allowed=new Set(menu.filter(e=>!(request.omit || []).some(id=>
    id===e.id || id===catalog[e.id]?.pattern || (id==='lunge' && /lunge|split_squat/.test(e.id)) ||
    (id==='squat' && /squat|thruster|wall_ball/.test(e.id)) ||
    (id==='jump' && (/jump|burpee|double_under|hop/.test(e.id) || catalog[e.id]?.impact==='high')))
  ).filter(e=>!request.bodyweight || !catalog[e.id].equipment_required?.length &&
    !/barbell|dumbbell|kettlebell|machine|cable|band/.test(catalog[e.id].category)).map(e=>e.id));
  return {profile:user,allowed,beginner:user.experience==='beginner'||archetype.exerciseComplexity==='simple'||capacity(user).restricted};
}

export function getRecoveryContext(day,request,history,injuries) {
  const adjacent=history.filter(d=>Math.abs(Date.parse(day.date)-Date.parse(d.date))===86400000 &&
    !(request.returning && d.date<day.date && !started(d)));
  const recent=history.filter(d=>d.date<day.date && !d.is_rest_day && d.focus!=='mobility')
    .flatMap(d=>d.blocks.flatMap(b=>b.exercises.filter(e=>e.actual_reps!=='SKIP' && (e.is_completed || e.actual_weight!=null))));
  const groups=new Set(adjacent.flatMap(d=>[...muscleTargets(d)]));
  if (adjacent.some(d=>!d.is_rest_day && d.blocks.some(b=>b.name===bellyBurner))) groups.add('core');
  return {adjacent:groups,recent,
    blocked:!!injuries.length || (request.upper && request.legs && !fullRecovery(request))};
}

function capFor(e,details={}) {
  const gear=details[e.category==='dumbbell'?'dumbbells':e.category];
  return Number(gear?.maxWeight) || Infinity;
}

export function calculateProgression(e,ctx) {
  const {day,profile,request,history,reduced}=ctx;
  if (e.progressionModel!=='load') return 'BW';
  const planned=day.blocks.flatMap(b=>b.exercises).find(r=>r.exercise_id===e.id && parseFloat(r.weight)>0);
  const recent=history.recent.find(r=>r.exercise_id===e.id && parseFloat(r.actual_weight)>0);
  const baseline=parseFloat(calculateWeight(e,day.week_number,day.phase,profile.bodyCompGoals?.[0],
    profile.experience,profile.equipmentDetails,profile.workingWeights,profile.sex));
  const direct={bench_press:'bench',back_squat:'squat',deadlift:'deadlift',overhead_press:'overhead_press',barbell_row:'row'};
  // Never assume that a barbell working weight transfers to an unseen dumbbell or cable variant.
  const working=parseFloat(profile.workingWeights?.[direct[e.id]]);
  if (!recent && !planned && !(working>0)) return 'Choose load';
  let pounds=Math.min(baseline,capFor(e,profile.equipmentDetails),parseFloat(planned?.weight)||Infinity,working||Infinity);
  if (recent) {
    const missed=parseFloat(recent.actual_reps)<parseFloat(recent.reps);
    pounds=Math.min(pounds,parseFloat(recent.actual_weight)*(missed?0.9:1));
  }
  if (request.easy || reduced) pounds*=0.8;
  const gear=profile.equipmentDetails?.[e.category==='dumbbell'?'dumbbells':e.category];
  const available=Array.isArray(gear?.weights)?gear.weights:String(gear?.weights || '').split(',').filter(Boolean);
  if (available.length) pounds=Math.max(0,...available.map(Number).filter(v=>v<=pounds));
  else pounds=Math.floor(pounds/2.5)*2.5;
  return pounds>0 && Number.isFinite(pounds) ? pounds+' lb' : 'Choose load';
}

function station(id,sets,reps,weight='BW',rest=null,notes=null) {
  return {id,sets:sets+'x'+reps,reps:String(reps),weight,rest,notes};
}
const block=(name,type,minutes,moves,flags={})=>({name,type,minutes,moves,...flags});

function overlaps(targets,near) {
  if (targets.has('unknown') || targets.has('full body') || near.has('unknown') || near.has('full body')) return true;
  return [...targets].some(group=>near.has(group) ||
    (near.has('arms') && ['push','pull'].includes(group)) ||
    (group==='arms' && (near.has('push') || near.has('pull'))));
}

// Small, unloaded stations. The menu still decides which squat and pressing
// variations the athlete can use. Filter BEFORE assembling each circuit so
// one unavailable station doesn't discard every possible workout.
const easyStations=[
  ['air_squats',5],['supported_squat',4],['standing_march','15s'],
  ['wall_push_ups',4],['incline_push_ups',3],['knee_push_ups',3],['push_ups',3],
  ['dead_bug','4 total'],['glute_bridge',5],['bird_dog','4 total'],
  ['calf_raise_bodyweight',6],['plank','10s']
];

function pacedTemplates(ctx) {
  const {request,allowed,history,profile,budget,day,beginner}=ctx;
  const c=capacity(profile);
  const pool=[];
  for (const [id,count] of easyStations) {
    const e=catalog[id];
    if (!allowed.has(id) || !e?.eligibleBlocks.includes('conditioning') || e.impact!=='low') continue;
    const targets=muscleTargets({blocks:[{name:'WOD',exercises:[{...e,exercise_id:id}]}]});
    if (overlaps(targets,history.adjacent)) continue;
    const lower=targets.has('legs'),push=targets.has('push');
    if ((request.noLegs || request.legs || request.focus==='upper') && (lower || e.lowerBodyDemand==='high')) continue;
    if ((request.noUpper || request.upper || request.focus==='lower') && (push || id==='plank' || id==='bird_dog')) continue;
    const reps=String(startingDose(id,c,day.week_number,1,count).reps);
    pool.push({id,reps,lower,push});
  }
  const limit=Math.min(budget-6,beginner?10:(ctx.deload || request.returning)?15:30);
  if (pool.length<2 || limit<4) return [];
  const count=Math.min(pool.length,limit>=12?3:2);
  const choices=[];
  for (let i=0;i<pool.length;i++) {
    const options=rotate(pool,i);
    const target=request.focus==='upper'?'push':request.focus==='lower'?'lower':null;
    const first=target?options.find(e=>e[target]):options[0];
    if (!first) continue;
    const selected=[first,...options.filter(e=>e!==first).slice(0,count-1)];
    const area=selected.some(e=>e.lower)?'lower':'upper';
    const cycle=count*2;
    const rounds=Math.min(6,Math.floor(limit/cycle));
    const moves=selected.map(({id,reps},j)=>({id,reps,sets:reps,weight:'BW',rest:null,
      notes:j?null:'Repeat '+rounds+' times. Start one movement every other minute. Rest after the reps and take the next minute off.'}));
    choices.push({id:'paced-'+i,kind:'wod',area,slots:[],standalone:true,
      paced:block(pacedWod,'EMOM',rounds*cycle,moves,{timed:true})});
  }
  return choices;
}

function build(template,ctx) {
  const {allowed,day,budget,beginner}=ctx;
  const reduced=ctx.reduced || template.compact;
  // Reserve three minutes at either end. Only offer a shorter single set
  // when there is still room for setup and one full set per target.
  const singleSet=template.compact && budget<6+4*template.slots.length;
  const mobility=template.kind==='mobility',running=template.kind==='run';
  const run=running && makeRunPlan({profile:ctx.profile,requested:'easy',minutes:Math.min(25,budget-6),
    week:day.week_number||1,reduced:!!reduced || !ctx.request.kind && runningOnly(ctx.profile),
    walkOnly:!ctx.request.kind && runningOnly(ctx.profile) && day.blocks.some(b=>b.has_gps && b.name!=='RECOVERY WALK')});
  if (running && !run) return null;
  const lower=template.area==='lower' || template.area==='full';
  const used=new Set();
  const pick=(choices,offset=0)=>{
    const eligible=rotate(choices,offset).filter(id=>allowed.has(id) && !used.has(id));
    const id=eligible.find(id=>usesEquipment(catalog[id],ctx.request.includeGear)) || eligible[0];
    if (id) used.add(id);
    return id;
  };
  const main=[];
  for (const slot of template.slots) {
    const edit=ctx.request.edit;
    const index=main.length;
    // Pin the untouched preview slots, still checking membership and availability.
    const choices=edit ? slot.ids.filter(id=>index===edit.index ? id!==edit.ids[index] : id===edit.ids[index]) : slot.ids;
    const offset=(slot.pattern==='core' ? day.week_number-1 : 0)+(template.alternate?1:0);
    const id=pick(choices,offset);
    if (!id) return null;
    const e=catalog[id];
    if (!mobility && !running && slot.pattern!=='core' &&
        !e.eligibleBlocks.includes([biceps,triceps].includes(slot)?'accessory':'strength')) return null;
    if (mobility) main.push(station(id,2,'30s','BW','30s','Move comfortably. Stop if it hurts.'));
    else if (running) main.push(...run.exercises);
    else {
      const reps=slot.pattern==='core' ? (id==='plank'?'20s':'6 ea') : slot.pattern==='carry'?'20s':reduced || beginner?6:8;
      const sets=singleSet?1:template.coreFinisher || reduced || beginner?2:3;
      const dose=template.coreFinisher || template.goal ? startingDose(id,capacity(ctx.profile),day.week_number,sets,reps) :
        {sets,reps};
      main.push(station(id,dose.sets,dose.reps,calculateProgression(e,ctx),'60s'));
    }
  }
  const warm=template.warm ? pick([template.warm]) : mobility && lower ? pick(['ankle_circles']) : pick(lower?lowerPrep:prep,day.week_number);
  const end=template.cool ? pick([template.cool]) : mobility && lower ? pick(['seated_calf_stretch']) : pick(lower?lowerCool:cool,day.week_number);
  if (!warm || !end) return null;
  const bookend=mobility?2:3;
  const blocks=[block('WARM-UP','MOVEMENT PREP',bookend,[station(warm,2,'30s','BW',mobility?'30s':'20s')])];
  if (template.extendedPrep) {
    blocks[0].type='UPPER MOBILITY';
    blocks[0].minutes+=6;
    for (const id of upperMobility) {
      if (!pick([id])) return null;
      blocks[0].moves.push(station(id,2,'30s','BW','30s','Move comfortably. Stop if it hurts.'));
    }
  }
  if (main.length && !template.mainWod) {
    const perLift=singleSet?3:reduced || beginner?4:5;
    const minutes=template.coreFinisher?main.length*4+1:mobility?6:running?run.minutes:main.length*perLift;
    blocks.push(block(mobility?'MOBILITY':running?run.title:'STRENGTH',mobility?'MOBILITY':running?run.type:'STRENGTH',
      minutes,main,{gps:running}));
  }
  if (template.coreFinisher) {
    const remaining=budget-bookend-blocks.reduce((n,b)=>n+b.minutes,0);
    const circuit=coreFinisher(allowed,Math.min(remaining,ctx.request.finisherMinutes??Infinity),reduced || beginner,
      template.untimed,template.mainWod?main:[]);
    if (!circuit) return null;
    blocks.push(circuit);
  } else if (template.paced) {
    blocks.push(template.paced);
  } else if (['wod','hybrid'].includes(template.kind)) {
    const minutes=budget-bookend-blocks.reduce((n,b)=>n+b.minutes,0);
    if (minutes<6) return null;
    let circuit;
    const standalone=template.standalone;
    try { circuit=mixedCircuit({allowed,used,week:day.week_number,index:template.rotation || 0,minutes,reduced,beginner,ability:capacity(ctx.profile),
      standalone,exact:standalone || ['custom','only'].includes(conditioningMode(ctx.profile))}); }
    catch { return null; }
    if (circuit.chosen.some(e=>used.has(e.id))) return null;
    blocks.push(block(standalone?'WOD · '+circuit.type:'CONDITIONING',circuit.type,circuit.cap,circuit.chosen.map((e,i)=>({
      ...e,sets:e.reps,rest:null,notes:i===0?circuit.guide:null
    })),{timed:true}));
  }
  blocks.push(block('COOLDOWN','MOBILITY',bookend,[station(end,2,'30s','BW',mobility?'30s':'20s')]));
  const title=template.standalone?(template.paced?'Easy WOD · ':'WOD · ')+blocks[1].moves.slice(0,2).map(e=>catalog[e.id].name).join(' + '):template.title;
  return {id:template.id,title:run?run.title:title,kind:template.kind,blocks,minutes:blocks.reduce((n,b)=>n+b.minutes,0)};
}

function trainingGroups(session) {
  const groups=muscleTargets({blocks:session.blocks.map(b=>({name:b.name,has_gps:b.gps,type:b.type,
    exercises:b.moves.map(m=>({...catalog[m.id],exercise_id:m.id}))}))});
  if (session.blocks.some(b=>b.name===bellyBurner || b.name==='CORE')) groups.add('core');
  return groups;
}

// A local exception for the curated, unloaded leg routine only. A request to
// avoid legs, high fatigue or a second sore area always wins over preference.
function gentleLegs(request,template) {
  return request.kind==='mobility' && request.offerLegMobility===true && !request.noLegs &&
    !request.upper && request.severity!=='high' && template.id==='restore-lower';
}

// Only this fixed, unloaded template may involve both reported sore areas.
function fullRecovery(request) {
  return request.kind==='mobility' && !request.noLegs && !request.noUpper &&
    (!request.severity || ['mild','moderate'].includes(request.severity)) &&
    (request.focus==='full' || (!request.focus && request.legs && request.upper));
}

// Hard gates run before scoring. A candidate is also fully rebuilt at commit time.
export function validateWorkout(session,ctx) {
  const template=ctx.templates.find(t=>t.id===session?.id);
  if (!template || session.kind!==template.kind || ctx.history.blocked) return false;
  const {blocks,minutes}=session;
  const full=template.id==='restore-full';
  if (!Array.isArray(blocks) || blocks.length<3 || blocks[0].name!=='WARM-UP' ||
      blocks.at(-1).name!=='COOLDOWN' || !Number.isInteger(minutes) || minutes>ctx.budget ||
      blocks.some(b=>!Number.isInteger(b.minutes) || b.minutes<=0 || !b.moves?.length) ||
      blocks.reduce((n,b)=>n+b.minutes,0)!==minutes) return false;
  const seen=new Set();
  if (ctx.request.includeGear && !blocks.slice(1,-1).some(b=>b.moves.some(m=>
    usesEquipment(catalog[m.id],ctx.request.includeGear)))) return false;
  if (template.paced && (blocks.length!==3 || JSON.stringify(blocks[1])!==JSON.stringify(template.paced))) return false;
  if (template.kind==='run' && JSON.stringify(blocks)!==JSON.stringify(build(template,ctx)?.blocks)) return false;
  if (template.coreFinisher) {
    const finisher=blocks.at(-2);
    if (template.extendedPrep && (blocks[0].minutes!==9 || blocks[0].moves.length!==4 ||
        blocks[0].moves.some((m,i)=>m.id!==[template.warm,...upperMobility][i] || m.weight!=='BW' ||
          !catalog[m.id]?.eligibleBlocks.includes('upperMobility') || catalog[m.id].impact!=='low'))) return false;
    if (!ctx.request.upperCore || blocks.length!==(template.slots.length && !template.mainWod?4:3) ||
        finisher.minutes>(ctx.request.finisherMinutes??Infinity) ||
        JSON.stringify(finisher)!==JSON.stringify(coreFinisher(ctx.allowed,finisher.minutes,ctx.reduced || ctx.beginner,
          template.untimed,template.mainWod?finisher.moves.slice(0,template.slots.length):[]))) return false;
  }
  if (full && (!fullRecovery(ctx.request) || minutes!==10 || blocks.length!==3 ||
      blocks[0].moves.length!==1 || blocks[0].moves[0].id!==template.warm ||
      blocks[2].moves.length!==1 || blocks[2].moves[0].id!==template.cool ||
      blocks.some((b,i)=>b.minutes!==[2,6,2][i] || b.timed || b.gps))) return false;
  for (const b of blocks) {
    for (const m of b.moves) {
      const e=catalog[m.id];
      if (!e || !ctx.allowed.has(m.id) || seen.has(m.id) || !m.reps || !m.sets || !m.weight) return false;
      seen.add(m.id);
      if (session.kind==='mobility' && (m.weight!=='BW' || e.impact!=='low')) return false;
      if (full) {
        if (e.equipment_required?.length || !e.demoAvailable || m.sets!=='2x30s' || m.rest!=='30s' ||
            !e.eligibleBlocks.some(tag=>tag==='upperMobility' || tag==='lowerMobility')) return false;
      } else {
        if (session.kind==='mobility' && !e.eligibleBlocks.includes(template.area==='upper'?'upperMobility':'lowerMobility')) return false;
        if (!gentleLegs(ctx.request,template) && (ctx.request.legs || ctx.request.noLegs) && (e.lowerBodyDemand==='high' || e.impact==='high')) return false;
        if (ctx.request.upper && !e.eligibleBlocks.includes('lowerMobility')) return false;
      }
      if (b.name==='WARM-UP' && !e.eligibleBlocks.includes('warmup')) return false;
      if (b.name==='COOLDOWN' && !e.eligibleBlocks.includes('cooldown')) return false;
      if (b.timed && !e.eligibleBlocks.includes('conditioning')) return false;
      if (b.gps) {
        if (template.kind!=='run' || !e.eligibleBlocks.includes('run')) return false;
        continue;
      }
      if (!['BW','Choose load','Available ball'].includes(m.weight) &&
          (!/^\d+(\.\d+)? lb$/.test(m.weight) || !(parseFloat(m.weight)>0) || parseFloat(m.weight)>capFor(e,ctx.profile.equipmentDetails))) return false;
    }
  }
  const work=template.mainWod ? blocks.at(-2).moves.slice(0,-2) :
    blocks.slice(1,template.coreFinisher?-2:-1).filter(b=>!b.timed).flatMap(b=>b.moves);
  if (work.length!==template.slots.length || work.some((m,i)=>{
    const s=template.slots[i],e=catalog[m.id];
    return !s.ids.includes(m.id) || (s.pattern!==e.pattern && !e.eligibleBlocks.includes(s.pattern));
  })) return false;
  if (session.kind==='mobility') return true;
  return !overlaps(trainingGroups(session),ctx.history.adjacent);
}

function rank(session,ctx) {
  const {history,profile,request,day}=ctx;
  const groups=trainingGroups(session);
  const planned=muscleTargets(day);
  const ids=session.blocks.slice(1,-1).flatMap(b=>b.moves.map(e=>e.id));
  const prior=new Set(history.recent.map(e=>e.exercise_id));
  const novel=ids.filter(id=>!prior.has(id)).length/ids.length;
  const recentGroups=history.recent.length ? muscleTargets({blocks:[{name:'Recent',exercises:history.recent}]}) : new Set();
  const balance=[...groups].filter(g=>!recentGroups.has(g)).length/Math.max(1,groups.size);
  const continuity=[...groups].filter(g=>planned.has(g)).length/Math.max(1,groups.size);
  const goalText=[...(profile.goals||[]),...(profile.workoutStyles||[])].join(' ');
  const goal={strength:/strength|muscle|traditional/,spartan:/spartan|obstacle/,run:/run|race/,wod:/crossfit|wod/,hybrid:/hybrid|mixed/,mobility:/mobility|recovery/};
  const factors={
    recovery:session.kind==='mobility' ? (request.kind==='mobility'?1:0.5) : (ctx.reduced?0.85:1),
    balance,goal:goal[session.kind]?.test(goalText)?1:0.5,
    preference:request.kind===session.kind || request.kind==='modified' || profile.workoutStyles?.includes(session.kind)?1:0.5,
    variety:novel,continuity
  };
  const score=Math.round(Object.entries(weights).reduce((n,[key,max])=>n+max*factors[key],0));
  return {...session,score,factors};
}

const timeBudget=(profile,request)=>Math.min(parseInt(profile.sessionDuration)||60,request.minutes??(request.kind==='modified'?20:120));

// Keep the reason shown in chat in sync with the gates used to build the preview.
export function sessionGate({profile,day,request,injuries=[],today}) {
  if (!day || day.date<today) return {code:'date',message:'Open today’s workout or a future training day.'};
  if (day.is_rest_day && request?.kind!=='mobility') return {code:'rest_day',message:'This is a rest day. Tap “Recovery workout” to schedule gentle mobility.'};
  if (started(day)) return {code:'started',message:'You’ve logged work here. I’ll keep those sets intact.'};
  if (day.blocks.some(b=>/^(BENCHMARK|RETEST)\b/i.test(b.name))) return {code:'benchmark',message:'This is a benchmark. I can move it, but I won’t replace it.'};
  if (injuries.length) {
    const flags=[...new Set(injuries.map(i=>i.body_part).filter(Boolean))].join(', ');
    return {code:'active_injury',message:'An active injury flag'+(flags?' ('+flags+')':'')+' blocks new workouts. Tap “Injury flags” to review.'};
  }
  if (!request) return {code:'restriction',message:'I couldn’t verify a routine with the restrictions you mentioned.'};
  if (request.focus==='lower' && (request.noLegs || (request.severity==='high' && request.legs)))
    return {code:'leg_restriction',message:'I’d leave your legs out today. Choose upper-body mobility or keep full rest.'};
  if ((request.upper && request.legs || request.focus==='full') && request.kind==='mobility' && !fullRecovery(request))
    return request.severity==='high' ? {code:'high_fatigue',message:'With that much fatigue, I’d take full rest today.'} :
      {code:'area_excluded',message:'I’d keep full rest today. The full-body stretch would include an area you asked me to leave out.'};
  if (!profile || !day.week_number) return {code:'profile',message:'I couldn’t load your training profile or plan week.'};
  if (request.kind==='run' && !canScheduleRun(profile))
    return {code:'restriction',message:'Your walking assessment or preferences rule out running. I can check a short mobility routine instead.'};
  if (request.upperCore && (request.noUpper || request.upper))
    return {code:'restriction',message:'An upper-body session would use muscles you asked me to avoid. Try a recovery workout.'};
  if (request.upperCore && (timeBudget(profile,request)<12 || (request.finisherMinutes??15)<6))
    return {code:'time',message:'I need at least 6 minutes for the core block and 6 for the warm-up and cooldown. I can add strength with 17 minutes total.'};
  if (!request.upperCore && conditioningMode(profile)==='off' && ['wod','hybrid'].includes(request.kind))
    return {code:'no_wods',message:'Your preferences exclude WODs. Choose a strength or mobility workout, or update your training preferences.'};
  if (request.includeGear && !profile.equipment?.includes(request.includeGear))
    return {code:'equipment',message:'Your saved equipment doesn’t include '+request.includeGear+'. Add it in Settings first, or tell me what else you can use.'};
  if (request.gear?.some(id=>!profile.equipment?.includes(id))) return {code:'equipment',message:'Add the new equipment in Settings first, or ask for a bodyweight workout.'};
  if (timeBudget(profile,request)<10) return {code:'time',message:'The shortest routine takes 10 minutes, more than the time available.'};
  if (request.targets && timeBudget(profile,request)<6+3*request.targets.length)
    return {code:'time',message:'I need '+(6+3*request.targets.length)+' minutes for all those areas including warm-up and cooldown. Which one should I prioritize?'};
  return null;
}

export function sessionBlocker(input) {
  return sessionGate(input)?.message || '';
}

export function generateWorkoutCandidates(input) {
  if (sessionBlocker(input)) return [];
  const {profile,day,request,history=[],injuries=[],today}=input;
  const context=getRecoveryContext(day,request,history,injuries);
  const budget=timeBudget(profile,request);
  const athlete=getAthleteProfile(profile,request);
  const mode=conditioningMode(profile);
  const soloRun=runningOnly(profile);
  const upright=capacity(profile).avoidFloor;
  const deload=isDeloadWeek(day.week_number) || /deload|race_prep/i.test(day.phase+' '+day.focus);
  const reduced=request.easy || deload;
  const paired=pairedTemplates.find(t=>t.id===request.pair);
  const pool=request.targets ? goalTemplates(request,athlete.allowed) : request.pair ? !paired ? [] : [{...paired,kind:'strength',
    slots:budget>=6+3*(reduced || athlete.beginner?4:5) ? paired.slots :
      paired.id==='legs-back' ? [squatSlot,quickRow] : [quickPress,biceps]}] : upright?templates.map(uprightMobility):templates;
  const tryPairs=request.includeGear && request.kind==='strength' && !request.targets && !request.pair && !request.upperCore;
  let choices=(tryPairs?[...pool,...gearPairs]:pool).filter(t=>t.id==='restore-full' ? fullRecovery(request) :
    (request.kind?t.kind===request.kind:t.kind!=='mobility') &&
    !(mode==='off' && ['wod','hybrid'].includes(t.kind)) &&
    !(mode==='only' && !request.kind && t.kind!=='wod') &&
    (!request.focus || request.focus===t.area) && (!request.legs || t.area==='upper' || gentleLegs(request,t)) &&
    (!request.upper || t.area==='lower') && (!request.noUpper || t.area==='lower') && (!request.noLegs || t.area==='upper') &&
    !(soloRun && !request.kind && t.kind!=='run') &&
    !(t.kind==='run' && (!canScheduleRun(profile) || !soloRun && !request.kind && (reduced || mode==='off'))));
  if (request.kind==='wod' && !request.upperCore) {
    choices=choices.flatMap(t=>[0,1,2,3].map(rotation=>({...t,rotation,standalone:true,
      id:rotation?t.id+'-'+rotation:t.id})));
  }
  if (request.upperCore) {
    choices=['hybrid','wod'].includes(request.kind) && request.focus==='upper' && !request.upper && !request.noUpper ?
      upperCoreTemplates : [];
    if (mode==='off' || request.untimed) choices=choices.map(t=>({...t,untimed:true,kind:'strength',
      title:t.title.replace('Belly Burner','Untimed core')}));
    else if (request.kind==='wod' || mode==='only') choices=choices.map(t=>({...t,kind:'wod',mainWod:true,
      title:t.title+' WOD'}));
  }
  // Add the pair together when both patterns and their full time budget fit.
  if (budget>=31 && !reduced && !athlete.beginner && [overhead,pulldown].every(s=>s.ids.some(id=>athlete.allowed.has(id)))) {
    choices=choices.map(t=>t.id==='upper'?{...t,slots:[pressSlot,rowSlot,overhead,pulldown,coreSlot]}:t);
  }
  if (request.includeGear==='dumbbells') {
    // A one-arm row can be performed without a bench.
    choices=choices.map(t=>({...t,slots:t.slots.map(s=>s===rowSlot?quickRow:s)}));
  }
  if (request.kind==='modified') {
    const original=day.blocks.filter(b=>!b.has_gps && !b.is_amrap && /main|strength|accessor/i.test(b.name))
      .flatMap(b=>b.exercises.map(e=>catalog[e.exercise_id])).filter(e=>e && athlete.allowed.has(e.id) &&
        e.eligibleBlocks.includes('strength') && (!request.noLegs || e.lowerBodyDemand==='low'));
    const slots=original.slice(0,Math.min(3,Math.floor((budget-6)/4))).map(e=>slot(e.pattern,[e.id]));
    if (slots.length) choices=[{id:'short',kind:'modified',title:'Shortened '+day.title,
      area:slots.every(s=>['squat','hinge'].includes(s.pattern))?'lower':'upper',slots}];
  }
  if (request.edit) choices=choices.filter(t=>t.id===request.edit.template && t.slots.length===request.edit.ids?.length);
  const ctx={...athlete,day,request,budget,deload,reduced:reduced||request.kind==='modified',history:context,templates:choices};
  const buildValid=templates=>templates.map(t=>build(t,ctx)).filter(s=>s && validateWorkout(s,ctx));
  const standalone=request.kind==='wod' && !request.upperCore;
  let valid=standalone && (reduced || athlete.beginner)?[]:buildValid(choices);
  if (tryPairs && valid.some(s=>!s.id.startsWith('short-')))
    valid=valid.filter(s=>!s.id.startsWith('short-'));
  // For an equipment change to an already saved finisher, try a clearly
  // labelled alternative if upper-body work would repeat nearby training.
  if (!valid.length && request.savedFinisher && request.includeGear && request.upperCore &&
      !request.noLegs && !request.legs && !request.edit && !request.untimed &&
      mode!=='off' && mode!=='only' && day.blocks.some(b=>b.name===bellyBurner)) {
    ctx.templates=[{id:'lower-core',kind:'hybrid',area:'lower',title:'Lower body + Belly Burner',
      slots:[squatSlot,hingeSlot],coreFinisher:true}];
    valid=buildValid(ctx.templates);
  }
  if (standalone) {
    // Never turn an easy request into a jump-heavy circuit. A standard
    // request can also use this format when all mixed circuits conflict.
    if (!request.edit && !valid.length) {
      ctx.templates=pacedTemplates(ctx);
      valid=buildValid(ctx.templates);
    }
    const seen=new Set();
    valid=valid.filter(s=>{
      const key=s.blocks[1].moves.map(m=>m.id).sort().join('|');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  if (request.targets) {
    // Keep the ranked order after filtering. When a preferred combination
    // collides with tomorrow or exceeds the budget, try the remaining ones.
    const signature=ids=>ids.sort().join('|');
    const current=signature(day.blocks.filter(b=>!/warm|cool|movement prep/i.test(b.name))
      .flatMap(b=>b.exercises.map(e=>e.exercise_id)));
    const seen=new Set(request.rejectedWork || []);
    const viable=[];
    for (const candidate of valid) {
      const work=candidate.blocks[1].moves;
      const key=signature(work.map(e=>e.id));
      if (seen.has(key) || key===current && !request.easy && !request.minutes) continue;
      seen.add(key);
      viable.push(rank(candidate,ctx));
      if (viable.length===3) break;
    }
    return viable;
  }
  if (request.upperCore && valid.length) {
    // Never rank a partial match above the complete workout.
    const coverage=s=>s.id==='upper-core'?3:s.id==='mobility-core'?1:s.id==='core-only'?0:2;
    const best=Math.max(...valid.map(coverage));
    valid=valid.filter(s=>coverage(s)===best);
  }
  // A timed request can arrive on a WOD-only day with no lifts to trim.
  // Offer a clearly labeled alternative, still subject to the same limits.
  if (!valid.length && request.kind==='modified' && !request.focus && request.minutes!=null)
    return generateWorkoutCandidates({...input,request:{...request,kind:null,easy:true}});
  // Generic replacement requests can fall back to mobility if every training
  // candidate would repeat a neighboring session. Never silently change a named goal.
  if (!valid.length && !request.kind && !request.focus && !request.includeGear)
    return generateWorkoutCandidates({profile,day,request:{...request,kind:'mobility'},history,injuries,today});
  if (request.kind!=='modified' && request.kind!=='mobility' && !request.upperCore) {
    // Compare work, ignoring ordering and changes to the warm-up or title.
    const signature=ids=>ids.sort().join('|');
    const current=signature(day.blocks.filter(b=>!/warm|cool|movement prep/i.test(b.name))
      .flatMap(b=>b.exercises.map(e=>e.exercise_id)));
    const fresh=valid.filter(s=>s.kind==='run' && soloRun && s.blocks[1].name!==day.blocks.find(b=>b.has_gps)?.name ||
      signature(s.blocks.slice(1,-1).flatMap(b=>b.moves.map(m=>m.id)))!==current);
    if (fresh.length || !request.kind) valid=fresh;
  }
  const preferred=request.legs && request.kind==='mobility' ?
    (request.severity==='mild' ? 'restore-lower' : 'restore-upper') : null;
  const repeated=s=>Number(!request.kind && !!request.recentPicks?.includes(s.id));
  return valid.map(s=>rank(s,ctx)).sort((a,b)=>Number(b.id===preferred)-Number(a.id===preferred) ||
    repeated(a)-repeated(b) ||
    b.score-a.score || (a.id<b.id?-1:1)).slice(0,3);
}

export function previewChanges(session) {
  return session.blocks.map(b=>(b.name===bellyBurner?'BELLY BURNER · EMOM':b.name===pacedWod?'EASY EMOM · Rest every other minute':b.timed?b.type:b.name)+' · '+b.minutes+' min\n'+b.moves.map(m=>
    catalog[m.id].name+' '+m.sets+(m.weight==='BW'?'':' · '+m.weight)).join(', ')).join('\n');
}
