import {trainingCatalog as catalog} from './trainingCatalog';
import {replacementPool,easierOptions,scaledDose,variations} from './exerciseOptions';
import {recordedExercise} from './planAccess';
import {usesEquipment} from './sessionLimits';

const normalize=s=>s.toLowerCase().replace(/[-_‑–]/g,' ').replace(/\bdumbbells?\b/g,'db')
  .replace(/\b(muscle|pull|chin|push|sit)\s*ups?\b/g,'$1 ups').replace(/[,.?!]/g,' ').replace(/\s+/g,' ').trim();
const action=(row,id)=>({type:'swap',planExerciseId:row.id,newExerciseId:id});
const refusal=message=>({message:message+' Nothing changed.'});
// Strip scope words without discarding lift variations or equipment.
function sameMovement(phrase,exercise) {
  const key=s=>normalize(s || '').replace(/\s+(?:in |on |from )?(?:today['’]?s (?:workout|session)|today)$/,'')
    .replace(/\b(rows|presses|squats|curls|lunges|deadlifts|raises|swings|dips)$/,(w)=>w==='presses'?'press':w.slice(0,-1));
  return [exercise.name,exercise.exercise_id,exercise.id].some(name=>typeof name==='string' && key(name)===key(phrase));
}

// Resolve one unambiguous lift and direction when interpretation is unavailable.
// This never supplies a weight, number of sets, or permission to apply an edit.
export function localEffort(workout,text) {
  if (!workout || /\b(?:no|not|isn['’]?t|wasn['’]?t|aren['’]?t|never|without|don['’]?t|do not|avoid|never|already|yesterday|tomorrow|swap|replace|why|if|sore|injury|pain|kg|cancel|instead|failed|missed)\b/i.test(text)) return;
  const directions=[
    ['lighter',/\b(?:too heavy|too much weight|lighter|(?:lower|reduce|decrease|drop|peel off) (?:the |my |some )?(?:weight|load)|(?:take|bring) (?:it |the load )?down|(?:peel|take) (?:some )?weight off)\b/i],
    ['heavier',/\b(?:too light|heavier|more (?:weight|on the bar)|(?:add|raise|bump|increase|up) (?:the |my |some )?(?:weight|load|poundage))\b/i],
    ['more_reps',/\b(?:more|extra|increase (?:my |the )?) ?reps?\b/i],
    ['fewer_reps',/\b(?:fewer|less|reduce (?:my |the )?) ?reps?\b/i]
  ].filter(([,pattern])=>pattern.test(text));
  if (directions.length!==1) return;
  const input=' '+normalize(text)+' ';
  const rows=workout.blocks.filter(b=>!b.is_amrap && !b.has_gps && /main|strength|accessor/i.test(b.name))
    .flatMap(b=>b.exercises).filter(e=>{
      const name=normalize(e.name || e.exercise_id);
      if (input.includes(' '+name+' ') || input.includes(' '+name+'s ')) return true;
      return e.exercise_id==='bench_press' && /\bbench\b/.test(input) &&
        !/\b(?:db|incline|decline|machine|close grip|wide grip|band|smith)\b/.test(input);
    });
  if (rows.length!==1 || recordedExercise(rows[0])) return;
  const row=rows[0];
  // "DB bench press" must never retarget a missing variation to a flat bench.
  if (row.exercise_id==='bench_press' && /\b(?:db|incline|decline|machine|close grip|wide grip|band|smith)\b/.test(input)) return;
  return {intent:'exercise',row:row.id,change:directions[0][0]};
}

// Only the latest, still-current preview can be revised. Carry the original
// row through "something else", including after reopening chat.
function reviseChange(ctx,text,last,availability) {
  const prior=last?.context,plan=prior?.adaptation;
  if (!plan || prior.today!==ctx.today || JSON.stringify(prior.workout)!==JSON.stringify(ctx.workout)) return;
  const reject=/\b(?:something else|other options|what else|different option|another (?:one|option)|none of (?:those|these)|can['’]?t do (?:that|those|it)(?: either)?)\b/i.test(text);
  if (!reject && !availability.changed) return;
  if (/\b(?:workout|whole day|session|instead of|minutes?|mins?)\b/i.test(text)) return;
  const offered=last.options.slice(0,-2).map(({actions:[a]})=>
    a.type==='adjustReps'?'fewer_reps':a.newExerciseId || a.type);
  return {...plan,avoid:[...new Set([...plan.avoid,...(reject?offered:[])])].slice(-18)};
}

// A preference can only reorder locally constructed options. It cannot introduce
// a new exercise, set a load or remove a row. Missing options fall out individually.
function planChange(ctx,row,options,decision) {
  const {goal,prefer=[],avoid=[],includeGear}=decision;
  const scaling=goal==='skill' || goal==='easier';
  const eligible=scaling ? easierOptions(row,options,ctx.profile) : options;
  const choices=[];
  const add=(id,label,change)=>{
    if (!avoid.includes(id)) choices.push({id,label,action:change});
  };
  if (!includeGear && goal==='easier' && /^\d+$/.test(row.reps) && Number(row.reps)>1 && parseInt(row.sets)>0 && parseInt(row.sets)<=6) {
    const reps=Math.min(30,Math.floor(Number(row.reps)*0.8));
    add('fewer_reps',row.name+' with '+reps+' reps per set',
      {type:'adjustReps',planExerciseId:row.id,newSets:parseInt(row.sets),newReps:reps});
  }
  for (const e of eligible) {
    const dose=scaling && scaledDose(row,e.id,ctx.profile);
    if (scaling && !dose) continue;
    add(e.id,e.name+(dose?' for '+dose.sets.replace('x',' × '):''),
      {...action(row,e.id),...(dose?{dose}:{})});
  }
  const rank=id=>prefer.includes(id)?prefer.indexOf(id):prefer.length;
  choices.sort((a,b)=>rank(a.id)-rank(b.id));
  const best=choices[0];
  const adaptation={row:row.id,goal,avoid};
  if (best) {
    const intro=goal==='skill'?'Let’s scale '+row.name+'. ':goal==='gear'?'We can work around the equipment. ':
      goal==='easier'?'Let’s make '+row.name+' easier. ':'Let’s change just '+row.name+'. ';
    const preview=choices.slice(0,3);
    // Keep the standard version in reach only if it passed the same filters.
    const base=variations[best.id]?.base;
    if (base && scaling) {
      const regular=choices.find(c=>c.id===base);
      if (regular && !preview.includes(regular)) preview[2]=regular;
    }
    return {options:preview.map(({action})=>({action})),local:true,adaptation,
      message:intro+'I’d use '+best.label+'. The rest of your workout stays the same.'};
  }
  if (includeGear) return refusal('I couldn’t find a replacement for '+row.name+' using '+includeGear+'. I can check a whole workout instead.');
  const otherWork=ctx.workout.blocks.some(b=>!/warm|cool|movement prep/i.test(b.name) &&
    b.exercises.some(e=>e!==row && e.actual_reps!=='SKIP'));
  if (otherWork && !avoid.includes('removeExercise') && ['skill','gear'].includes(goal)) return {
    options:[{action:{type:'removeExercise',planExerciseId:row.id}}],local:true,adaptation,
    message:'I couldn’t find another suitable match for '+row.name+'. You can skip just this movement today.'};
  return refusal('I couldn’t find another match for '+row.name+'. Tell me which equipment is available or tap “New workout” before logging.');
}

function skillTarget(text,history,rows,model) {
  const input=normalize(text);
  const last=history.at(-1);
  const clarifying=last?.role==='assistant' && /which exercise should I adjust\?/i.test(last.content);
  // A missed weight or rep target can still be adjusted on the same lift.
  if (/\b\d+(?:\.\d+)?\s*(?:lbs?|pounds?|kg|reps?|sets?)\b/i.test(text)) return;
  const inability=/\b(?:can['’]?t|cannot|unable to|not able to|not (?:a )?chance|no (?:way|chance)|can barely|too (?:advanced|difficult)|not strong enough|haven['’]?t (?:learned|learnt|mastered)|scale down|easier (?:version|variation|alternative)|beyond me)\b/i;
  const previous=history.at(-2);
  const followup=clarifying && previous?.role==='user' && inability.test(previous.content);
  const mentions=rows.map(row=>({row,name:normalize(row.name || row.exercise_id)}))
    .filter(m=>m.name && (' '+input+' ').includes(' '+m.name+' '));
  // "Band-assisted pull-ups" contains "pull-ups". Prefer the full movement.
  const matched=mentions.filter(m=>!mentions.some(n=>n.name!==m.name && n.name.includes(m.name)));
  const bare=matched.some(m=>input===m.name);
  const lighter=model?.intent==='exercise' && model.change==='lighter';
  const named=matched.length===1 && matched[0].row;
  const bodyweight=named && catalog[named.exercise_id]?.category==='bodyweight' && !(parseFloat(named.weight)>0);
  const scale=bodyweight && (lighter || /\b(?:too hard|make .* easier)\b/i.test(text));
  if (!matched.length || !inability.test(text) && !scale && !(bare && (clarifying || named?.exercise_id==='muscle_ups'))) return;
  if (matched.length>1) return refusal('I found more than one matching exercise. Long press the one you want to change in Workout.');
  const row=matched[0].row;
  return {row,scale:scale || inability.test(text) || followup || row.exercise_id==='muscle_ups'};
}

// Prefer the actual exercise names in the request over a guessed row ID.
// A destination must still be listed for that particular row.
export function requestedSwap(ctx,text,availability,model,history=[]) {
  const rows=ctx.workout?.blocks.flatMap(b=>b.exercises) || [];
  const skill=skillTarget(text,history,rows,model);
  if (skill?.message) return skill;
  const command=/\b(?:swap|switch|replace|change|substitute)\s+(?:my |the )?(.+?)\s+(?:for|with|to|instead of)\s+(?:a |an |the )?([^.!?,]+)/i.exec(text);
  const matches=command && rows.filter(e=>sameMovement(command[1],e));
  const targeted=matches?.length===1;
  if (matches?.length>1) return refusal('There’s more than one matching exercise. Long press the one you want to swap in Workout.');
  const source=!command && /\b(?:replace|swap|switch|change) (?:my |the )?([^,.?!]+?)(?: today| please)?[?.!]*$/i.exec(text);
  const named=source && rows.filter(e=>sameMovement(source[1],e));
  const modelSwap=model?.intent==='exercise' && ['swap','adapt'].includes(model.change);
  const revision=reviseChange(ctx,text,history.at(-1),availability);
  const strategy=modelSwap && model.change==='adapt' ? model : null;
  const {blocked,limits}=availability;
  const lost=blocked.size && /\b(?:left|remaining|needs? it|instead|swap|replace|change|switch)\b/i.test(text) &&
    !/\b(?:whole|entire) (?:workout|day|session)\b/i.test(text);
  if (!targeted && !modelSwap && !lost && named?.length!==1 && !skill && !revision) return;
  const restricted=limits.gear || limits.bodyweight || limits.omit;
  const pool=restricted ? new Set(replacementPool(ctx.profile,limits).map(e=>e.id)) : null;
  const alternatives=row=>(ctx.alternatives?.[row.id] || []).filter(e=>(!pool || pool.has(e.id)) &&
    (!availability.include || usesEquipment(catalog[e.id],availability.include.id)));
  const aliases={dumbbell:'dumbbells',rack:'squat_rack',machine:'machines',cable:'cables',band:'bands'};
  if (lost && !skill && !targeted && (!modelSwap || /\b(?:left|remaining|all|everything)\b/i.test(text))) {
    const affected=rows.filter(e=>!recordedExercise(e) && catalog[e.exercise_id]?.equipment_required.some(id=>blocked.has(aliases[id] || id)));
    if (!affected.length) return refusal('I couldn’t find any unstarted exercises using that equipment. Name the lift you want to change.');
    const actions=[];
    for (const row of affected) {
      const next=alternatives(row).find(e=>!actions.some(a=>a.newExerciseId===e.id));
      if (!next) return refusal('I couldn’t replace '+row.name+' within today’s equipment limits. Tell me what else is available.');
      actions.push(action(row,next.id));
    }
    return {options:[{actions,recommended:true}],local:true};
  }
  const row=targeted ? matches[0] : skill?.row || (named?.length===1 ? named[0] :
    rows.find(e=>e.id===(revision?.row ?? model?.row)));
  if (!row) return;
  if (ctx.injuries?.length) return refusal('An active injury flag blocks exercise swaps. Open “Injury flags” to review it.');
  if (ctx.workout.is_completed || recordedExercise(row)) return refusal('You’ve already logged work on '+row.name+'. I can swap an unstarted exercise instead.');
  const block=ctx.workout.blocks.find(b=>b.exercises.includes(row));
  if (ctx.workout.blocks.some(b=>/^(BENCHMARK|RETEST)\b/i.test(b.name)))
    return refusal('This is a benchmark. I can move the day, but changing its movements would make scores incomparable.');
  if (block.is_amrap || block.has_gps || ctx.workout.focus==='mobility')
    return refusal('I can’t swap a single movement in this block. Tap “New workout” to see whole-session options before logging.');
  let options=alternatives(row);
  if (targeted) {
    const name=normalize(command[2].replace(/\s+(?:today|please|instead|then|for today|and keep .*)\b.*$/i,''));
    options=options.filter(e=>sameMovement(name,e));
    if (!options.length) return refusal('That replacement doesn’t match the available options for '+row.name+'. Ask for a swap without naming a replacement to see alternatives.');
  }
  if (!targeted && (skill?.scale || row.exercise_id==='muscle_ups' || revision || strategy)) {
    const guidance=strategy?.row===row.id ? strategy : {};
    const prior=revision?.row===row.id ? revision : {};
    const goal=skill?.scale || row.exercise_id==='muscle_ups' ? 'skill' : prior.goal || guidance.goal || 'variety';
    return planChange(ctx,row,options,{goal,prefer:guidance.prefer,includeGear:availability.include?.id,
      avoid:[...new Set([...(prior.avoid || []),...(guidance.avoid || [])])].slice(-18)});
  }
  if (!options.length) return refusal('There’s no matching alternative for '+row.name+' with that equipment. What else can you use?');
  return {options:options.slice(0,3).map(e=>({action:action(row,e.id)})),local:true,
    adaptation:{row:row.id,goal:'variety',avoid:[]}};
}
