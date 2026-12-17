// Training templates and a pure, offline candidate generator. No AI response enters these functions.
import {trainingCatalog as catalog,rotate} from './trainingCatalog';
import {buildExerciseMenu} from './menuBuilder';
import {detectArchetype,adjustArchetypeForEquipment} from './archetypes';
import {calculateWeight} from './progressionRules';
import {isDeloadWeek} from './phaseCalculator';
import {mixedCircuit,conditioningMode} from './conditioning';
import {capacity} from './fitnessAssessment';
import {muscleTargets} from './daySwaps';
import {started,injuryLanguage} from './coachFollowup';

export const weights={recovery:30,balance:20,goal:20,preference:10,variety:10,continuity:10};

const prep=['arm_circles','wall_angels','wrist_circles','cat_cow'];
const cool=['shoulder_stretch','lat_stretch','chest_doorway_stretch','wrist_flexor_stretch'];
const lowerPrep=['ankle_circles','knee_circles','hip_90_90'];
const lowerCool=['seated_calf_stretch','glute_stretch_seated','hamstring_stretch'];
const push=['db_floor_press','db_bench_press','machine_chest_press','push_ups','wall_push_ups','incline_push_ups','knee_push_ups'];
const pull=['chest_supported_row','machine_row','cable_row','db_seal_row'];
const slot=(pattern,ids)=>({pattern,ids});
const overhead=slot('vertical_push',['db_shoulder_press','machine_shoulder_press']);
const pulldown=slot('vertical_pull',['lat_pulldown','band_assisted_pull_ups','pull_ups','chin_ups']);
const squat=['db_goblet_squat','kb_goblet_squat','leg_press','air_squats','supported_squat'];
const hinge=['db_romanian_deadlift','romanian_deadlift','glute_bridge'];
const core=['dead_bug','bird_dog','plank','standing_march'];
const pressSlot=slot('horizontal_push',push),rowSlot=slot('horizontal_pull',pull);
const squatSlot=slot('squat',squat),hingeSlot=slot('hinge',hinge),coreSlot=slot('core',core);

// Explicit ordered slots keep even an unusual catalog row out of unrelated sessions.
const templates=[
  {id:'restore-full',title:'Gentle full-body stretch',kind:'mobility',area:'full',
    warm:'arm_circles',cool:'hamstring_stretch',slots:[
      slot('upperMobility',['thoracic_rotation']),slot('upperMobility',['shoulder_stretch']),
      slot('lowerMobility',['glute_stretch_seated'])]},
  {id:'restore-upper',title:'Upper-body mobility',kind:'mobility',area:'upper',slots:[
    slot('upperMobility',['wall_angels']),slot('upperMobility',['thoracic_rotation']),slot('upperMobility',['cat_cow'])]},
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
  if (/\b(?:(?:extremely|very|incredibly) (?:sore|tired)|exhausted|utterly spent)\b/i.test(text)) return 'high';
  return /\b(?:mild(?:ly)?|slight(?:ly)?|a (?:little|bit)) (?:sore(?:ness)?|tired|fatigue)\b/i.test(text)?'mild':'moderate';
}

export function workoutRequest(text,concern='') {
  if (injuryLanguage(text) || injuryLanguage(concern) || /\b(?:benchmark|retest)\b/i.test(text)) return null;
  const time=text.match(/\b(\d{1,3})\s*[- ]?(?:minutes?|mins?|m)\b/i);
  const legMobility=/\b(?:stretch(?:ing)?(?: out)? (?:my |the )?(?:legs?|quads?|calves|hamstrings?|glutes?)|(?:legs?|lower[ -]body) (?:stretches|stretching|recovery|mobility)|(?:recovery|mobility|stretches)(?: workout| routine)? for (?:my |the )?(?:legs?|lower[ -]body|quads?|glutes?|hamstrings?))\b/i.test(text);
  const recovery=legMobility || !!concern || /\b(?:recovery|mobility|recover|stretch(?:ing|es)?|loosen up)\b/i.test(text);
  const modify=/short on time|trim (?:my|this|today)|shorter|cut .*short|only (?:have|got) \d+|shorten|lighten|deload|lighter (?:session|workout)/i.test(text);
  if (!modify && !recovery && !/\b(?:build|create|generate|replace|give me|design|make|plan|need|want|prefer|different)\b.{0,42}\b(?:session|workout|wod|routine|training|run|strength|upper body|lower body)\b/i.test(text)) return null;
  const noLegs=avoidLegWork(text) || avoidLegWork(concern);
  const noUpper=avoidUpperWork(text) || avoidUpperWork(concern);
  if (!concern && (/\b(?:explain|why|never|next week|tomorrow)\b/i.test(text) ||
      (!noLegs && !noUpper && /\b(?:don't|don’t|do not)\b/i.test(text)))) return null;
  const fatigue=concern || (recovery && /sore|tired|fatigue|toast|cooked|avoid/i.test(text) ? text : '');
  const allOver=/\b(?:(?:full|whole|entire)[ -]body|all over|everywhere|head to toe)\b/i;
  const legs=allOver.test(fatigue) || /\b(?:legs?|lower[ -]body|quads?|shins?|calves|hamstrings?|glutes?|knees?)\b/i.test(fatigue);
  const upper=allOver.test(fatigue) || /\b(?:upper[ -]body|arms?|shoulders?|bench|chest|back(?![ -]to[ -]back| squat)|elbows?)\b/i.test(fatigue);
  const focus=legMobility?'lower':/upper[ -]body/i.test(text)?'upper':/lower[ -]body/i.test(text)?'lower':null;
  const kind=recovery?'mobility':modify?'modified':/hybrid/i.test(text)?'hybrid':/wod|conditioning|crossfit/i.test(text)?'wod':
    /spartan|obstacle|grip/i.test(text)?'spartan':/\brun\b/i.test(text)?'run':/strength|lifting|upper[ -]body|lower[ -]body/i.test(text)?'strength':null;
  const area=recovery && noLegs?'upper':recovery && noUpper?'lower':recovery && allOver.test(text)?'full':
    legMobility?'lower':legs||upper?null:focus;
  return {kind,focus:area,legs,upper,minutes:time?Number(time[1]):null,
    ...(fatigue?{severity:offlineSeverity(fatigue)}:{}),...(noUpper?{noUpper:true}:{}),
    bodyweight:/body[ -]?weight only|no (?:equipment|gear)|without (?:any )?(?:equipment|weights)/i.test(text),
    easy:/light|easy|deload/i.test(text),noLegs};
}

export function getAthleteProfile(profile,request) {
  // A temporary gear restriction can only remove items from the actual profile.
  const user=request.bodyweight ? {...profile,equipment:[]} : request.gear ?
    {...profile,equipment:(profile.equipment || []).filter(id=>request.gear.includes(id))} : profile;
  const archetype=adjustArchetypeForEquipment(detectArchetype(user),user.equipment || []);
  const menu=buildExerciseMenu(user,archetype,true);
  const allowed=new Set(menu.filter(e=>!request.bodyweight || !catalog[e.id].equipment_required?.length &&
    !/barbell|dumbbell|kettlebell|machine|cable|band/.test(catalog[e.id].category)).map(e=>e.id));
  return {profile:user,allowed,beginner:user.experience==='beginner'||archetype.exerciseComplexity==='simple'||capacity(user).restricted};
}

export function getRecoveryContext(day,request,history,injuries) {
  const adjacent=history.filter(d=>Math.abs(Date.parse(day.date)-Date.parse(d.date))===86400000);
  const recent=history.filter(d=>d.date<day.date && !d.is_rest_day && d.focus!=='mobility')
    .flatMap(d=>d.blocks.flatMap(b=>b.exercises.filter(e=>e.actual_reps!=='SKIP' && (e.is_completed || e.actual_weight!=null))));
  return {adjacent:new Set(adjacent.flatMap(d=>[...muscleTargets(d)])),recent,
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

function build(template,ctx) {
  const {allowed,day,budget,reduced,beginner}=ctx;
  const mobility=template.kind==='mobility',running=template.kind==='run';
  const lower=template.area==='lower' || template.area==='full';
  const used=new Set();
  const pick=(choices,offset=0)=>{
    const id=rotate(choices,offset).find(id=>allowed.has(id) && !used.has(id));
    if (id) used.add(id);
    return id;
  };
  const main=[];
  for (const slot of template.slots) {
    const id=pick(slot.ids,slot.pattern==='core' ? day.week_number-1 : 0);
    if (!id) return null;
    const e=catalog[id];
    if (!mobility && !running && slot.pattern!=='core' && !e.eligibleBlocks.includes('strength')) return null;
    if (mobility) main.push(station(id,2,'30s','BW','30s','Move comfortably. Stop if it hurts.'));
    else if (running) main.push(station(id,1,Math.min(25,budget-6)+' min','BW',null,'Easy pace. Stop at the time cap.'));
    else {
      const reps=slot.pattern==='core' ? (id==='plank'?'20s':'6 ea') : slot.pattern==='carry'?'20s':reduced || beginner?6:8;
      main.push(station(id,reduced || beginner?2:3,reps,calculateProgression(e,ctx),'60s'));
    }
  }
  const warm=template.warm ? pick([template.warm]) : mobility && lower ? pick(['ankle_circles']) : pick(lower?lowerPrep:prep,day.week_number);
  const end=template.cool ? pick([template.cool]) : mobility && lower ? pick(['seated_calf_stretch']) : pick(lower?lowerCool:cool,day.week_number);
  if (!warm || !end) return null;
  const bookend=mobility?2:3;
  const blocks=[block('WARM-UP','MOVEMENT PREP',bookend,[station(warm,2,'30s','BW',mobility?'30s':'20s')])];
  if (main.length) {
    const minutes=mobility?6:running?Math.min(25,budget-6):main.length*(reduced || beginner?4:5);
    blocks.push(block(mobility?'MOBILITY':running?'EASY RUN':'STRENGTH',mobility?'MOBILITY':running?'EASY_RUN':'STRENGTH',
      minutes,main,{gps:running}));
  }
  if (['wod','hybrid'].includes(template.kind)) {
    const minutes=budget-bookend-blocks.reduce((n,b)=>n+b.minutes,0);
    if (minutes<6) return null;
    let circuit;
    try { circuit=mixedCircuit({allowed,used,week:day.week_number,index:0,minutes,reduced,beginner,ability:capacity(ctx.profile),
      exact:['custom','only'].includes(conditioningMode(ctx.profile))}); }
    catch { return null; }
    if (circuit.chosen.some(e=>used.has(e.id))) return null;
    blocks.push(block('CONDITIONING',circuit.type,circuit.cap,circuit.chosen.map((e,i)=>({
      ...e,sets:e.reps,rest:null,notes:i===0?circuit.guide:null
    })),{timed:true}));
  }
  blocks.push(block('COOLDOWN','MOBILITY',bookend,[station(end,2,'30s','BW',mobility?'30s':'20s')]));
  return {id:template.id,title:template.title,kind:template.kind,blocks,minutes:blocks.reduce((n,b)=>n+b.minutes,0)};
}

function trainingGroups(session) {
  return muscleTargets({blocks:session.blocks.map(b=>({name:b.name,has_gps:b.gps,type:b.type,
    exercises:b.moves.map(m=>({...catalog[m.id],exercise_id:m.id}))}))});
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
      if (b.gps && !e.eligibleBlocks.includes('run')) return false;
      if (!['BW','Choose load','Available ball'].includes(m.weight) &&
          (!/^\d+(\.\d+)? lb$/.test(m.weight) || !(parseFloat(m.weight)>0) || parseFloat(m.weight)>capFor(e,ctx.profile.equipmentDetails))) return false;
    }
  }
  const work=blocks.slice(1,-1).filter(b=>!b.timed).flatMap(b=>b.moves);
  if (work.length!==template.slots.length || work.some((m,i)=>{
    const s=template.slots[i],e=catalog[m.id];
    return !s.ids.includes(m.id) || (s.pattern!==e.pattern && !e.eligibleBlocks.includes(s.pattern));
  })) return false;
  if (session.kind==='mobility') return true;
  const targets=trainingGroups(session),near=ctx.history.adjacent;
  if (targets.has('unknown') || targets.has('full body')) return false;
  for (const group of targets) {
    if (near.has(group) || near.has('unknown') || near.has('full body') ||
        (near.has('arms') && ['push','pull'].includes(group)) ||
        (group==='arms' && (near.has('push') || near.has('pull')))) return false;
  }
  return true;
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
  if (conditioningMode(profile)==='off' && ['wod','hybrid'].includes(request.kind))
    return {code:'no_wods',message:'Your preferences exclude WODs. Choose a strength or mobility workout, or update your training preferences.'};
  if (request.gear?.some(id=>!profile.equipment?.includes(id))) return {code:'equipment',message:'That equipment isn’t in your current profile.'};
  if (timeBudget(profile,request)<10) return {code:'time',message:'The shortest routine takes 10 minutes, more than the time available.'};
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
  const reduced=request.easy || isDeloadWeek(day.week_number) || /deload|race_prep/i.test(day.phase+' '+day.focus);
  let choices=templates.filter(t=>t.id==='restore-full' ? fullRecovery(request) :
    (request.kind?t.kind===request.kind:t.kind!=='mobility') &&
    !(mode==='off' && ['wod','hybrid'].includes(t.kind)) &&
    !(mode==='only' && !request.kind && t.kind!=='wod') &&
    (!request.focus || request.focus===t.area) && (!request.legs || t.area==='upper' || gentleLegs(request,t)) &&
    (!request.upper || t.area==='lower') && (!request.noUpper || t.area==='lower') && (!request.noLegs || t.area==='upper') &&
    !(t.kind==='run' && (profile.exclusions?.includes('running') || reduced)));
  // Add the pair together when both patterns and their full time budget fit.
  if (budget>=31 && !reduced && !athlete.beginner && [overhead,pulldown].every(s=>s.ids.some(id=>athlete.allowed.has(id)))) {
    choices=choices.map(t=>t.id==='upper'?{...t,slots:[pressSlot,rowSlot,overhead,pulldown,coreSlot]}:t);
  }
  if (request.kind==='modified') {
    const original=day.blocks.filter(b=>!b.has_gps && !b.is_amrap && /main|strength|accessor/i.test(b.name))
      .flatMap(b=>b.exercises.map(e=>catalog[e.exercise_id])).filter(e=>e && athlete.allowed.has(e.id) &&
        e.eligibleBlocks.includes('strength') && (!request.noLegs || e.lowerBodyDemand==='low'));
    const slots=original.slice(0,Math.min(3,Math.floor((budget-6)/4))).map(e=>slot(e.pattern,[e.id]));
    if (slots.length) choices=[{id:'short',kind:'modified',title:'Shortened '+day.title,
      area:slots.every(s=>['squat','hinge'].includes(s.pattern))?'lower':'upper',slots}];
  }
  const ctx={...athlete,day,request,budget,reduced:reduced||request.kind==='modified',history:context,templates:choices};
  const valid=choices.map(t=>build(t,ctx)).filter(s=>s && validateWorkout(s,ctx));
  // Generic replacement requests can fall back to mobility if every training
  // candidate would repeat a neighboring session. Never silently change a named goal.
  if (!valid.length && !request.kind && !request.focus)
    return generateWorkoutCandidates({profile,day,request:{...request,kind:'mobility'},history,injuries,today});
  const preferred=request.legs && request.kind==='mobility' ?
    (request.severity==='mild' ? 'restore-lower' : 'restore-upper') : null;
  return valid.map(s=>rank(s,ctx)).sort((a,b)=>Number(b.id===preferred)-Number(a.id===preferred) ||
    b.score-a.score || (a.id<b.id?-1:1)).slice(0,3);
}

export function previewChanges(session) {
  return session.blocks.map(b=>(b.timed?b.type:b.name)+' · '+b.minutes+' min\n'+b.moves.map(m=>
    catalog[m.id].name+' '+m.sets+(m.weight==='BW'?'':' · '+m.weight)).join(', ')).join('\n');
}
