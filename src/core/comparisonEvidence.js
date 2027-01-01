import {trainingCatalog as catalog} from './trainingCatalog';
import {variations} from './exerciseOptions';
import {addDays} from './planDates';
import {performance,repRecommendation} from './loadFeedback';

const work=day=>(day?.blocks || []).filter(b=>!/warm|cool|movement prep/i.test(b.name))
  .flatMap(b=>b.exercises);
const unique=items=>[...new Set(items)];
const label=s=>s.replace(/_/g,' ');
const days=n=>n+(n===1?' day':' days');
const grip=e=>/^(carry|vertical_pull|horizontal_pull)$/.test(e.pattern) ||
  [e.muscle_group,...(e.secondary_muscles || [])].includes('grip');
const resistance=kind=>['strength','modified'].includes(kind);
const aerobic=kind=>['run','wod'].includes(kind);

function objective(profile,requested) {
  if (requested) return requested;
  const goals=profile?.goals || [profile?.goal];
  const strength=goals.some(g=>['get_stronger','build_muscle'].includes(g));
  const endurance=goals.includes('endurance');
  if (strength && !endurance) return 'strength';
  if (endurance && !strength) return 'endurance';
  if (goals.includes('athletic') || strength && endurance || profile?.workoutStyles?.includes('hybrid')) return 'hybrid';
}

// Match prescriptions by exact exercise and date. A skipped, timed, partial
// or deload session is never counted as a successful overload exposure.
function outcomes(id,records) {
  const days=new Map();
  for (const row of records) {
    if (row.exercise_id!==id || row.is_amrap || row.has_gps || !row.is_completed || days.has(row.date)) continue;
    const result=catalog[id].progressionModel==='load' ? performance(row) : repRecommendation([row]);
    if (!result || !(result.target<=100)) continue;
    const missed=result.worst<result.target;
    const met=result.success || result.complete && result.hit;
    days.set(row.date,missed?'miss':met?'met':'partial');
  }
  const latest=[...days.values()].slice(0,2);
  return {id,misses:latest[0]==='miss'?(latest[1]==='miss'?2:1):0,
    met:latest.length===2 && latest.every(x=>x==='met')};
}

function features(action,program,records,tomorrow,profile) {
  const session=program?.candidates.find(s=>s.id===action.candidateId);
  const ids=action.type==='swap'?[action.newExerciseId]:session?.blocks.slice(1,-1).flatMap(b=>b.moves.map(m=>m.id));
  if (!ids?.length || ids.some(id=>!catalog[id])) return null;
  const moves=ids.map(id=>catalog[id]);
  const overlap=tomorrow.find(next=>moves.some(e=>grip(e) && grip(next))) ||
    tomorrow.find(next=>moves.some(e=>e.muscle_group===next.muscle_group && e.muscle_group!=='full_body'));
  const gripOverlap=overlap && grip(overlap) && moves.some(grip);
  const logs=records.filter(r=>ids.includes(r.exercise_id));
  const dates=condition=>new Set(logs.filter(condition).map(r=>r.date)).size;
  const completed=dates(r=>r.is_completed && !!r.actual_reps && r.actual_reps!=='SKIP');
  const skipped=dates(r=>r.actual_reps==='SKIP');
  const styles=profile?.workoutStyles || [profile?.workoutStyle];
  const matches=styles.some(style=>session ? style===session.kind ||
    style==='crossfit' && session.kind==='wod' || style==='traditional' && resistance(session.kind) :
    moves.some(e=>e.style_tags?.includes(style)));
  const results=ids.map(id=>outcomes(id,records));
  const result=results.find(r=>r.misses) || results.find(r=>r.met);
  const muscles=unique(moves.map(e=>label(e.muscle_group)));
  const supports=unique(moves.flatMap(e=>e.secondary_muscles || []).map(label)).filter(m=>!muscles.includes(m));
  const stimulus=session ? (aerobic(session.kind)?'conditioning':resistance(session.kind)?'strength practice':
    session.kind==='hybrid'?'strength and conditioning':label(session.kind)) :
    label(moves[0].pattern)+(variations[moves[0].id]?.test?' with support':'');
  return {ids,session,overlap,gripOverlap,result,completed,skipped,matches,
    description:stimulus+' · '+muscles.slice(0,4).join(', ')+(supports.length?' with '+supports.slice(0,2).join(', '):'')};
}

const progress=r=>r?.misses ? catalog[r.id].name+' fell short of the rep target in '+
  (r.misses===2?'both of your last two logged sessions.':'your latest logged session.') :
  r?.met ? 'You met the rep targets for '+catalog[r.id].name+' in both of your last two logged sessions.' : '';

// Evidence can break a tie between already validated choices. It cannot
// unlock movements, change doses, infer injury, or authorize a write.
export function compareEvidence(ctx,history,program,actions,numbers,input) {
  const next=history.find(d=>d.date===addDays(ctx.workout.date,1));
  const tomorrow=work(next).filter(r=>r.actual_reps!=='SKIP').map(r=>catalog[r.exercise_id]).filter(Boolean);
  const records=history.filter(d=>d.date<ctx.today && d.date<ctx.workout.date && !d.is_rest_day)
    .sort((a,b)=>b.date.localeCompare(a.date)).flatMap(work);
  const pair=actions.map(a=>features(a,program,records,tomorrow,ctx.profile));
  if (pair.some(f=>!f)) return {};
  const lines=[],focus=input.focus,goal=objective(ctx.profile,input.objective);
  const variant=pair.findIndex((f,i)=>!f.session && variations[f.ids[0]]?.test &&
    variations[f.ids[0]].base===pair[1-i].ids[0]);
  const standard=variant<0?null:pair[1-variant];
  const result=standard?.result || pair.find(f=>f.result?.misses)?.result || pair.find(f=>f.result?.met)?.result;
  const overlap=pair.find(f=>f.gripOverlap) || pair.find(f=>f.overlap);
  const both=pair.every(f=>f.overlap);
  const when=ctx.today===ctx.workout.date?'Tomorrow':'The next day';
  const risk=overlap ? when+' includes '+overlap.overlap.name+'. '+
    (both?(pair.every(f=>f.gripOverlap)?'Both use your grip.':'Both overlap with that day.') :
      'Option '+numbers[pair.indexOf(overlap)]+' overlaps on '+(overlap.gripOverlap?'grip':label(overlap.overlap.muscle_group))+'.') :
    !next? 'I can’t verify the following day.' : next.is_rest_day ? when+' is a scheduled rest day.' :
      tomorrow.length?'I found no direct grip or primary muscle overlap with the next day.':'I can’t verify the next day’s movements.';
  if (focus==='stimulus') pair.forEach((f,i)=>lines.push(numbers[i]+'. '+f.description+'.'));
  if (focus==='adherence') {
    pair.forEach((f,i)=>lines.push(numbers[i]+'. '+(f.matches?'Matches your training style. ':'')+
      'Work logged on '+days(f.completed)+', skips on '+days(f.skipped)+' in the past four weeks.'));
    lines.push('That shows what you logged, not which you enjoyed.');
  }
  if (focus==='progression' || result && !['time','equipment','volume','stimulus','adherence'].includes(focus))
    lines.push(progress(result) || 'I don’t have a clear trend from comparable logged sets.');
  if (focus==='recovery' || overlap && !focus) lines.push(risk);
  const training=pair.map(f=>f.session?.kind);
  let pick;
  if (variant>=0 && (standard.result?.misses || standard.gripOverlap) && !pair[variant].result?.misses) {
    pick=variant;
    lines.push('I’d keep support today to reduce the demand per rep. Reassess the standard version on a fresh day.');
  } else if (focus==='recovery' && overlap && !both) {
    pick=1-pair.indexOf(overlap);
  } else if (focus==='progression' && pair.every(f=>f.result) &&
      pair.some(f=>f.result.met) && pair.some(f=>f.result.misses)) {
    pick=pair.findIndex(f=>f.result.met);
    lines.push(progress(pair[pick].result));
  } else if (focus==='adherence') {
    const score=pair.map(f=>Number(f.matches)+Math.min(2,f.completed)-Math.min(2,f.skipped));
    if (score[0]!==score[1]) pick=Number(score[1]>score[0]);
  }
  if (focus==='goal' || input.objective || (!focus && goal && (standard || training.every(Boolean)) && !result && !overlap)) {
    if (!goal) lines.push('Which matters most today, strength, endurance or a mix?');
    else if (standard) {
      lines.push(goal==='strength'?'The standard version practices full-load strength. Support lets you practice more controlled reps.':
        goal==='endurance'?'Supported reps favor repeated effort. The standard version demands more per rep.':
        'For hybrid training, support favors repeatable volume while the standard version practices full-load strength.');
      if (pick==null && goal==='strength' && standard.result?.met && !overlap) pick=1-variant;
      if (pick==null && goal==='endurance') pick=variant;
    } else if (training.every(Boolean)) {
      const fits=training.map(k=>goal==='strength'?resistance(k):goal==='endurance'?aerobic(k):k==='hybrid');
      if (fits[0]!==fits[1]) {
        const preferred=Number(fits[1]);
        lines.push('Option '+numbers[preferred]+' better matches '+goal+' training.');
        if (pick==null && !pair[preferred].result?.misses) pick=preferred;
      } else lines.push('Neither format has a clear advantage for '+goal+' here.');
    } else lines.push('For '+goal+', compare the movements and the work you can repeat. '+pair.map((f,i)=>numbers[i]+'. '+f.description).join('. ')+'.');
  }
  if (focus==='progression' && result?.met) lines.push('Keep the prescribed dose today and check the next progression after logging.');
  if (pick!=null && pair[pick].result?.misses) pick=undefined;
  return {text:lines.join('\n'),pick};
}
