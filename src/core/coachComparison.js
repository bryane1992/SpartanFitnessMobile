// A read-only tool. Arguments can reference displayed numbers, never row IDs,
// new prescriptions, calendar dates or a write operation.
import {trainingCatalog as catalog} from './trainingCatalog';
import {questions} from './fitnessAssessment';
import {variations,replacementPool} from './exerciseOptions';
import {gearOptions} from './menuBuilder';
import {validAction} from './coachHarness';
import {validIntent} from './coachIntent';
import {getTrainingHistory} from './coachTools';
import {generateWorkoutCandidates} from './sessionEngine';

const stale='That preview is no longer current. Ask for fresh options before comparing them.';
const clarify='Which two options should I compare? Use the numbers on the current preview.';
const noPreview='I need a current preview to compare. Ask for a workout or a replacement first.';
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const main=s=>s.blocks.slice(1,-1).flatMap(b=>b.moves.map(m=>catalog[m.id]?.name)).filter(Boolean);
const gearName=id=>id.replace(/_/g,' ').replace('pull up','pull-up');
function gear(e) {
  const either=gearOptions[e.id]?.map(gearName).join(' or ');
  const required=e.equipment_required.map(gearName);
  if (either && !required.includes(either)) required.push(either);
  return required.join(' + ') || 'bodyweight';
}
const dose=s=>s?.replace('x',' × ');
const indexOf=(values,choice)=>values.indexOf(choice)+1;

function assessment(variant,profile) {
  const key=variant?.test;
  const answer=profile?.assessment?.[key];
  if (!key) return '';
  const label=questions.find(q=>q[0]===key)?.[2].find(o=>o[0]===answer)?.[1];
  if (!label) return 'I don’t have a starting assessment for this movement.';
  if (key==='pull') return answer==='none'?'You reported that you can’t do an unassisted pull-up yet.':
    'You reported '+label+' unassisted pull-ups.';
  return 'Your starting assessment says “'+label+'”.';
}

function optionDetail(option,all,program) {
  const a=option.actions[0],number=indexOf(all,option);
  const prefix=number+'. ';
  if (option.actions.length!==1) return prefix+option.label;
  if (a.type==='replaceSession') {
    const session=program.candidates.find(s=>s.id===a.candidateId);
    return prefix+session.title+' · '+session.minutes+' min · '+main(session).join(', ');
  }
  if (a.type==='swap') {
    const e=catalog[a.newExerciseId];
    return prefix+e.name+(a.dose?' · '+dose(a.dose.sets):'')+' · '+gear(e);
  }
  return prefix+option.label;
}

function difference(a,b,ctx,program,focus) {
  if (a.type==='replaceSession' && b?.type==='replaceSession') {
    const [one,two]=[a,b].map(action=>program.candidates.find(s=>s.id===action.candidateId));
    const gap=Math.abs(one.minutes-two.minutes);
    return gap?(one.minutes<two.minutes?one:two).title+' saves '+gap+' min including warm-up and cooldown.':
      'Both take the same time. The movements differ.';
  }
  if ([a,b].some(x=>x?.type==='adjustReps') && [a,b].some(x=>x?.type==='swap'))
    return 'Fewer reps keeps the original lift. A swap changes the movement.';
  if (a.type==='swap' && b?.type==='swap') {
    const one=catalog[a.newExerciseId],two=catalog[b.newExerciseId];
    if (focus==='equipment') return gear(one)===gear(two)?'Both use the same equipment.':
      one.name+' uses '+gear(one)+'. '+two.name+' uses '+gear(two)+'.';
    if (focus==='volume' && a.dose && b.dose) {
      const total=d=>parseInt(d.sets,10)*Number(d.reps);
      return total(a.dose)+' vs '+total(b.dose)+' total reps. Different movements can take different effort per rep.';
    }
    const variation=[one,two].map(e=>variations[e.id]).find(v=>v && [one.id,two.id].includes(v.base));
    if (variation) {
      const supported=variations[one.id]===variation?a:b;
      const unassisted=supported===a?b:a;
      const tradeoff=Number(supported.dose?.reps)>Number(unassisted.dose?.reps)?
        'That lets us aim for more reps per set with support.':'';
      return [assessment(variation,ctx.profile),variation.effect,tradeoff].filter(Boolean).join(' ');
    }
    const pattern=one.pattern===two.pattern?'Both use the same movement pattern.':'These use different movement patterns.';
    return pattern+(gear(one)!==gear(two)?' The equipment differs.':'');
  }
  if ([a,b].some(x=>x?.type==='restToday') && [a,b].some(x=>x?.type==='replaceSession'))
    return 'Rest skips training today. The replacement schedules guided movement.';
  return '';
}

// Only reinterpret an existing, checked preview. Rebuild against the current
// limits before redisplaying its buttons. Never manufacture a missing choice.
export async function compareOptions(ctx,last,input) {
  const fail=content=>({content,options:[]});
  if (!validIntent(input) || input.intent!=='compare') return fail(clarify);
  const saved=last?.context,all=last?.options?.slice(0,-2);
  if (!all?.length || !saved || last.role!=='assistant') return fail(noPreview);
  if (!ctx.workout || saved.today!==ctx.today || !same(saved.workout,ctx.workout) ||
      ctx.injuries?.length || ctx.workout.date<ctx.today) return fail(stale);
  const actions=all.flatMap(o=>o.actions);
  const {program,swapRestrictions}=saved;
  const checked={...saved,profile:ctx.profile,workout:ctx.workout,alternatives:ctx.alternatives,injuries:ctx.injuries};
  if (!actions.every(a=>validAction(a,checked))) return fail(stale);
  if (actions.some(a=>a.type==='swap')) {
    const pool=new Set(replacementPool(ctx.profile,swapRestrictions).map(e=>e.id));
    if (actions.some(a=>a.type==='swap' && !pool.has(a.newExerciseId))) return fail(stale);
  }
  if (actions.some(a=>a.type==='replaceSession')) {
    const fresh=generateWorkoutCandidates({profile:ctx.profile,day:ctx.workout,request:program.request,
      today:ctx.today,history:await getTrainingHistory(ctx.workout),injuries:ctx.injuries});
    if (!same(fresh,program.candidates)) return fail(stale);
  }
  const reply=content=>({content:content+'\n\nNothing changed. Tap a choice to confirm.',
    options:last.options,context:saved,signal:last.signal});
  const best=all.find(o=>o.recommended) || all[0];
  if (input.choices?.some(n=>!all[n-1])) return reply(clarify);
  const first=input.choices?all[input.choices[0]-1]:best;
  const a=first.actions[0],variant=variations[a.newExerciseId];
  const row=ctx.workout.blocks.flatMap(b=>b.exercises).find(e=>e.id===a.planExerciseId);
  const standard=variant && all.find(o=>o.actions[0].newExerciseId===variant.base &&
    o.actions[0].planExerciseId===a.planExerciseId);
  const describe=o=>optionDetail(o,all,program);
  if (input.against==='current' || (input.against==='standard' && variant && variant.base===row?.exercise_id)) {
    const current=row?row.name+' · '+dose(row.sets):ctx.workout.title;
    return reply('Scheduled · '+current+'\n'+describe(first)+(variant?'\n\n'+variant.effect:''));
  }
  if (input.against==='standard' && !variant) return reply(clarify);
  if (!input.choices?.[1] && variant && !standard && (input.against==='standard' || variant.test)) {
    return reply([describe(first),assessment(variant,ctx.profile),variant.effect,
      'I couldn’t include '+catalog[variant.base].name+' in this preview.'].filter(Boolean).join('\n'));
  }
  const others=all.filter(o=>o!==first);
  const duration=o=>program?.candidates?.find(c=>c.id===o.actions[0].candidateId)?.minutes ?? Infinity;
  const timed=input.focus==='time' && a.type==='replaceSession' && others.filter(o=>o.actions[0].type==='replaceSession')
    .sort((l,r)=>duration(l)-duration(r))[0];
  const second=input.choices?.[1]?all[input.choices[1]-1]:timed || standard || (first!==best?best:others[0]);
  if (!second) return reply(describe(first)+'\nOnly one change fits this preview.');
  const reason=first.actions.length===1 && second.actions.length===1?
    difference(a,second.actions[0],ctx,program,input.focus):'';
  const pick=[first,second].includes(best)?'My pick is option '+indexOf(all,best)+'.':'';
  return reply(describe(first)+'\n'+describe(second)+'\n\n'+[reason,pick].filter(Boolean).join(' '));
}

// Cloud interpretation handles paraphrases. Offline, recover the common
// comparison forms without any exercise-specific vocabulary.
export function localComparison(text) {
  if (/\b(?:replace|swap|switch|change|choose|pick|instead please|actually only)\b/i.test(text)) return;
  const focus=/\b(?:equipment|gear|kit)\b/i.test(text)?'equipment':/\b(?:volume|reps?|sets?)\b/i.test(text)?'volume':
    /\b(?:time|shorter|longer|faster)\b/i.test(text)?'time':undefined;
  if (!/\b(?:compare|comparison|difference|differ|versus|vs|trade[ -]?offs?|pros and cons|rather than|over the|why not|why .+ (?:not|over|instead)|(?:and|but) not)\b/i.test(text) &&
      !(focus && /\b(?:each|both|which|save)\b/i.test(text))) return;
  const ordinals={first:1,second:2,third:3};
  const numbers=[...text.toLowerCase().matchAll(/\b([1-9]\d?|first|second|third)\b(?!\s*(?:reps?|sets?|min|lb|kg|[x×]))/g)]
    .map(m=>ordinals[m[1]] || Number(m[1]));
  return {intent:'compare',...(focus?{focus}:{}),...(numbers.length && numbers.length<=2?{choices:numbers}:{})};
}
