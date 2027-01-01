const schemas={
  fatigue:['region','severity','preference','target','minutes','gear','focus','noLegs','noUpper'],
  injury:[], resolved:[],
  swap_days:['source','target'],
  session:['kind','focus','minutes','gear','easy','noLegs','noUpper','targets','approaches'],
  exercise:['row','change','goal','prefer','avoid','gear'],
  followup:['choice'],
  compare:['choices','against','focus','objective'],
  clarify:['reason'],
  edit:['action'],
  answer:['message']
};

const editFields={
  swapWod:['planBlockId','newWodId'], swapWodOnDate:['date','newWodId'],
  removeWodOnDate:['date'],clearStrengthOnDate:['date'],clearWarmupOnDate:['date'],
  removeExercise:['planExerciseId'],addNote:['planExerciseId','note'],
  resetExerciseWeights:['exerciseId'],flagInjury:['bodyPart','severity']
};

const object=v=>v!==null && typeof v==='object' && !Array.isArray(v);
const only=(v,keys)=>object(v) && Object.keys(v).every(k=>keys.includes(k));
const date=v=>typeof v==='string' && /^\d{4}-\d\d-\d\d$/.test(v) &&
  Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v;
const id=v=>Number.isSafeInteger(v) && v>0;
const short=(v,n=100)=>typeof v==='string' && !!v.trim() && v.length<=n;
const ranked=(v,allowed,max=3)=>Array.isArray(v) && v.length>0 && v.length<=max &&
  new Set(v).size===v.length && v.every(item=>typeof item==='string' && allowed(item));
const movement=s=>/^[a-z][a-z0-9_]{0,49}$/.test(s);

function validEdit(a) {
  if (!object(a) || typeof a.type!=='string' || !Object.prototype.hasOwnProperty.call(editFields,a.type)) return false;
  const fields=editFields[a.type];
  return only(a,['type',...fields]) && fields.every(f=>{
    if (f==='date') return date(a[f]);
    if (f.startsWith('plan')) return id(a[f]);
    if (f==='severity') return ['mild','moderate','severe'].includes(a[f]);
    return short(a[f],f==='note'?300:80);
  });
}

// Reject a malformed envelope as a whole. In particular, never salvage a partial edit.
export function validIntent(v) {
  if (!object(v) || typeof v.intent!=='string' || !Object.prototype.hasOwnProperty.call(schemas,v.intent) ||
      !only(v,['intent',...schemas[v.intent]])) return false;
  if ('minutes' in v && (!id(v.minutes) || v.minutes>240)) return false;
  if ('gear' in v && (!Array.isArray(v.gear) || v.gear.length>30 || !v.gear.every(x=>short(x,40)))) return false;
  if ('target' in v && !date(v.target)) return false;
  switch (v.intent) {
    case 'fatigue': return [undefined,'upper','lower','full'].includes(v.focus) && ['noLegs','noUpper'].every(k=>!(k in v) || typeof v[k]==='boolean') &&
      ['lower','upper','both','general'].includes(v.region) &&
      ['mild','moderate','high'].includes(v.severity) && [undefined,'rest','auto','mobility'].includes(v.preference);
    case 'injury': case 'resolved': return true;
    case 'swap_days': return date(v.source);
    case 'session': return (!('targets' in v) || (v.kind==='strength' &&
      ranked(v.targets,t=>['chest','back','arms','legs','glutes','shoulders','core'].includes(t)))) &&
      (!('approaches' in v) || !!v.targets && ranked(v.approaches,t=>['balanced','alternate','compact'].includes(t))) &&
      ['any','mobility','modified','strength','run','spartan','hybrid','wod'].includes(v.kind) &&
      ([undefined,'upper','lower'].includes(v.focus) || (v.focus==='full' && v.kind==='mobility')) && ['easy','noLegs','noUpper'].every(k=>!(k in v) || typeof v[k]==='boolean');
    case 'exercise':
      if (!id(v.row)) return false;
      if (v.change!=='adapt') return only(v,['intent','row','change']) &&
        ['lighter','heavier','fewer_reps','more_reps','swap'].includes(v.change);
      return ['skill','gear','easier','variety'].includes(v.goal) &&
        (!('prefer' in v) || ranked(v.prefer,s=>s==='fewer_reps'?v.goal==='easier':movement(s))) &&
        (!('avoid' in v) || ranked(v.avoid,movement,6));
    case 'followup': return ['recommend','explain','keep'].includes(v.choice) || (id(v.choice) && v.choice<=12);
    case 'compare': return [undefined,'standard','current'].includes(v.against) &&
      [undefined,'equipment','volume','time','difficulty','goal','recovery','progression','stimulus','adherence'].includes(v.focus) &&
      [undefined,'strength','hybrid','endurance'].includes(v.objective) &&
      (!('choices' in v) || Array.isArray(v.choices) && v.choices.length>0 &&
        v.choices.length<=(v.against?1:2) && new Set(v.choices).size===v.choices.length &&
        v.choices.every(n=>id(n) && n<=12));
    case 'clarify': return ['exercise','day','symptoms','equipment','choice','request'].includes(v.reason);
    case 'edit': return validEdit(v.action);
    case 'answer': return short(v.message,1200);
    default: return false;
  }
}

export function parseIntent(raw,selectedDate) {
  if (typeof raw!=='string' || raw.length>6000) return null;
  try {
    const value=JSON.parse(raw.trim().replace(/^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i,'$1'));
    // A session can only replace the selected date. Accept a redundant
    // matching date, but never strip another date or fix arbitrary edits.
    if (value?.intent==='session' && date(selectedDate) && value.target===selectedDate) delete value.target;
    return validIntent(value)?value:null;
  } catch { return null; }
}
