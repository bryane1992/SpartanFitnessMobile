import {trainingCatalog as catalog} from './trainingCatalog';
import {replacementPool} from './exerciseOptions';
import {recordedExercise} from './planAccess';

const normalize=s=>s.toLowerCase().replace(/[-_]/g,' ').replace(/\bdumbbell\b/g,'db').replace(/\s+/g,' ').trim();
const action=(row,id)=>({type:'swap',planExerciseId:row.id,newExerciseId:id});
const refusal=message=>({message:message+' Nothing changed.'});

// Prefer the actual exercise names in the request over a guessed row ID.
// A destination must still be listed for that particular row.
export function requestedSwap(ctx,text,availability,model) {
  const rows=ctx.workout?.blocks.flatMap(b=>b.exercises) || [];
  const command=/\b(?:swap|switch|replace|change|substitute)\s+(?:my |the )?(.+?)\s+(?:for|with|to|instead of)\s+(?:a |an |the )?([^.!?,]+)/i.exec(text);
  const matches=command && rows.filter(e=>normalize(e.name || e.exercise_id)===normalize(command[1]));
  const targeted=matches?.length===1;
  if (matches?.length>1) return refusal('There’s more than one matching exercise. Long press the one you want to swap in Workout.');
  const source=!command && /\b(?:replace|swap|switch|change) (?:my |the )?([^,.?!]+?)(?: today| please)?[?.!]*$/i.exec(text);
  const named=source && rows.filter(e=>normalize(e.name || e.exercise_id)===normalize(source[1]));
  const modelSwap=model?.intent==='exercise' && model.change==='swap';
  const {blocked,limits}=availability;
  const lost=blocked.size && /\b(?:left|remaining|needs? it|instead|swap|replace|change|switch)\b/i.test(text) &&
    !/\b(?:whole|entire) (?:workout|day|session)\b/i.test(text);
  if (!targeted && !modelSwap && !lost && named?.length!==1) return;
  const restricted=limits.gear || limits.bodyweight || limits.omit;
  const pool=restricted ? new Set(replacementPool(ctx.profile,limits).map(e=>e.id)) : null;
  const alternatives=row=>(ctx.alternatives?.[row.id] || []).filter(e=>!pool || pool.has(e.id));
  const aliases={dumbbell:'dumbbells',rack:'squat_rack',machine:'machines',cable:'cables',band:'bands'};
  if (lost && !targeted && (!modelSwap || /\b(?:left|remaining|all|everything)\b/i.test(text))) {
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
  const row=targeted ? matches[0] : named?.length===1 ? named[0] : rows.find(e=>e.id===model?.row);
  if (!row) return;
  if (recordedExercise(row)) return refusal('You’ve already logged work on '+row.name+'. I can swap an unstarted exercise instead.');
  let options=alternatives(row);
  if (targeted) {
    const name=normalize(command[2].replace(/\s+(?:today|please|instead|then|for today|and keep .*)\b.*$/i,''));
    options=options.filter(e=>[e.name,e.id].some(s=>normalize(s)===name));
    if (!options.length) return refusal('That replacement doesn’t match the available options for '+row.name+'. Ask for a swap without naming a replacement to see alternatives.');
  }
  if (!options.length) return refusal('There’s no matching alternative for '+row.name+' with that equipment. What else can you use?');
  return {options:options.slice(0,3).map(e=>({action:action(row,e.id)})),local:true};
}
