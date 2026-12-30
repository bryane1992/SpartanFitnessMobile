import Constants from 'expo-constants';

// Only copy bounded decision codes. Raw model replies, errors, exercises, plan
// snapshots, prompts and account data must stay out of this record.
const actions=['restToday','moveAndRest','swapDay','replaceSession','swap','swapWod','swapWodOnDate',
  'adjustReps','adjustWeight','nextLoad','capLoads','addNote','removeExercise','flagInjury',
  'removeWodOnDate','clearStrengthOnDate','clearWarmupOnDate','resetExerciseWeights'];
const routines=['restore-upper','restore-lower','restore-full','strength','upper','lower','legs-back','chest-arms','circuit',
  'easy-run','hybrid','obstacle','short','upper-core','push-core','pull-core','mobility-core','core-only',
  'goal-balanced','goal-alternate','goal-compact','goal-express'];
const oneOf=(value,list)=>list.includes(value)?value:undefined;
const choice=a=>oneOf(a?.candidateId,routines) || oneOf(a?.type,actions) || 'other';

export function failureCode(error) {
  const message=String(error?.message || '');
  if (/401|authenticated/i.test(message)) return 'sign_in';
  if (/403|subscription/i.test(message)) return 'subscription';
  if (/429|weekly message limit/i.test(message)) return 'rate_limit';
  if (/stale|subsequent edit|schedule changed|workout started|equipment changed/i.test(message)) return 'changed_plan';
  if (/invalid proposal|missing target/i.test(message)) return 'invalid_choice';
  if (/sqlite|database/i.test(message)) return 'local_storage';
  if (/abort|timeout/i.test(message)) return 'timeout';
  if (/network|fetch/i.test(message)) return 'connection';
  return 'unexpected';
}

export function decisionRecord(source,result,{reply,intent,reason,selected,workout}={}) {
  const signal=reply?.signal;
  const options=reply?.options?.slice(0,-2) || [];
  const build=Constants.platform?.ios?.buildNumber || Constants.platform?.android?.versionCode;
  return {
    at:new Date().toISOString(),build:build?String(build):undefined,
    day:workout ? workout.is_rest_day?'rest':workout.focus==='mobility'?'recovery':workout.is_completed?'completed':'workout':undefined,
    source,result,intent:oneOf(intent,['fatigue','injury','session','followup','compare','edit','swap_days','exercise','answer','clarify','resolved']),
    region:signal?.type==='fatigue'?(signal.upper?(signal.legs?'both':'upper'):signal.legs?'lower':'general'):undefined,
    severity:oneOf(signal?.severity,['mild','moderate','high']),
    block:reply?.blockCode || (signal?.type==='injury'?'injury':signal?.type==='uncertain'?'uncertain':undefined),
    reason,choices:options.map(o=>choice(o.actions?.[0])),pick:options.find(o=>o.recommended)?.actions?.map(choice),
    selected:selected?.map(choice)
  };
}

function summary(message) {
  const d=message.diagnostic;
  if (!d) return message.content?.includes('Neither mobility routine avoids both areas') ?
    'Older message · full-body mobility blocked by previous two-area rule' : 'Older message without a decision record';
  return [
    [d.at,d.build && 'build '+d.build].filter(Boolean).join(' · '),
    [d.day,d.source,d.intent,d.region,d.severity,d.result].filter(Boolean).join(' → '),
    d.block && 'Blocked by '+d.block,
    d.reason && 'Reason · '+d.reason,
    d.choices?.length && 'Options · '+d.choices.join(', '),
    d.pick?.length && 'Recommended · '+d.pick.join(', '),
    d.selected?.length && 'Selected · '+d.selected.join(', ')
  ].filter(Boolean).join('\n');
}

// One selected exchange. For a save/undo, include its preview but never reach
// past the preceding question into unrelated history.
export function coachReport(messages,index,includeText=false,note='') {
  const message=messages[index];
  if (message?.role!=='assistant') throw new Error('Select a coach reply');
  let start=index;
  if (message.diagnostic?.source==='choice') {
    if (messages[start-1]?.role==='user') start--;
    if (messages[start-1]?.role==='assistant') start--;
  }
  if (messages[start-1]?.role==='user') start--;
  const rows=messages.slice(start,index+1);
  const sections=['GritOS · Coach issue',...rows.filter(m=>m.role==='assistant').map(summary)];
  if (note.trim()) sections.push('What went wrong\n'+note.trim().slice(0,500));
  if (includeText) {
    for (const row of rows) {
      const text=String(row.content || '');
      sections.push((row.role==='user'?'You':'Charlie')+'\n'+text.slice(0,2000)+(text.length>2000?'…':''));
    }
  }
  return sections.join('\n\n');
}
