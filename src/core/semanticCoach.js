import {validIntent} from './coachIntent';
import {compareOptions,localComparison} from './coachComparison';
import {variations} from './exerciseOptions';
import {sessionLimits,trainingFocus,strengthTargets,previewEdit} from './sessionLimits';
import {requestedSwap,localEffort} from './coachChanges';
import {asksAboutHistory,recentWorkout,personalRecordReply} from './coachHistory';
import {injuryLanguage, soreness, urgentSymptoms} from './coachFollowup';
import {dayRequest} from './daySwaps';
import {avoidLegWork,avoidUpperWork,durationReport,normalizeSession,offlineSeverity,sessionDetails,workoutRequest} from './sessionEngine';
import {prescribeEdits} from './coachPrescriptions';
import {prepareCoachReply} from './coachTurn';
import {decisionRecord,failureCode} from './coachDiagnostics';
import {bellyBurner} from './conditioning';

const questions={
  symptoms:'Is this ordinary muscle tiredness, or are you feeling pain or having trouble moving normally?',
  day:'Which two days should I check for a swap?',
  exercise:'Which exercise should I adjust?',
  equipment:'Which equipment can you use for this session?',
  choice:'Which option do you mean? I can check the choices again.',
  request:'Would you like to adjust one exercise, swap days, or change the whole session?'
};
const info=(content,signal)=>({content,options:[],signal});
const clear={type:'clear'};
const pain={type:'injury'};
const uncertain={type:'uncertain'};
const injuryReply=()=>info('I’d pause this workout. I won’t schedule more training around possible pain or injury. Your plan is unchanged.',pain);

// Only stitch together consecutive, unresolved session turns from this thread.
// Never interpret the assistant's prose as a workout, a date or consent.
function sessionFollowup(ctx,text,history,availability) {
  const last=history.at(-1);
  if (last?.role!=='assistant' || injuryLanguage(text) || soreness(text) || dayRequest(text,ctx) ||
      /\b(?:tomorrow|yesterday|next week|cancel|never mind|benchmark|retest)\b/i.test(text)) return null;
  const scope=/^(?:change |replace |redo )?(?:(?:the|my|today['’]?s) )?(?:whole|entire|full) (?:day|session|workout)(?: please)?[.!]*$/i.test(text.trim());
  const details=sessionDetails(text);
  const duration=/^(?:actually[,]? )?(?:i )?(?:only |just )?(?:(?:have|got) )?\d{1,3}\s*(?:minutes?|mins?|m)(?: (?:today|total|left|please))?[.!]*$/i.test(text.trim());
  // Only the most recent preview retains its checked context after reopening
  // chat. Continue from that request, not the existence of older buttons.
  const active=last.context;
  if (active?.program && active.today===ctx.today &&
      JSON.stringify(active.workout)===JSON.stringify(ctx.workout)) {
    const pending=active.program.request;
    // A fresh request for a standalone circuit should not inherit the lifts
    // in an older preview. Date-scoped equipment limits are still enforced.
    if (details.mainWod && !pending?.upperCore && !scope) return null;
    const edit=previewEdit(text,active.program);
    const newFocus=/\b(?:upper|lower|full)[ -]body\b/i.test(text) && !pending?.upperCore;
    const revise=pending?.targets && /\b(?:something else|different (?:one|lifts|moves)|another (?:version|option)|mix it up)\b/i.test(text);
    if (pending && !newFocus && (edit || scope || duration || availability.changed || revise ||
        pending.upperCore && (details.mainWod || workoutRequest(text)?.upperCore)))
      return {text,scope,pending,edit,revise};
  }
  if (!scope && !duration && !details.mainWod && !details.upperCore) return null;
  const parts=[];
  for (let i=history.length-1;i>0 && i>=history.length-7;i-=2) {
    const assistant=history[i],user=history[i-1];
    if (assistant.role!=='assistant' || user.role!=='user') break;
    const prompted=[questions.exercise,questions.request].includes(assistant.content) ||
      assistant.diagnostic?.block==='no_candidate';
    if (!prompted) break;
    const prev=normalizeSession(user.content);
    if (injuryLanguage(prev) || soreness(prev) || dayRequest(prev,ctx) ||
        /\b(?:tomorrow|yesterday|cancel|never mind|benchmark|retest)\b/i.test(prev)) break;
    const previous=workoutRequest(prev);
    if (previous?.upperCore) {
      parts.unshift(prev);
      // A repeated full request can still clarify an earlier time limit.
      if (previous.minutes!=null) break;
    } else if (/\b(?:whole|entire|full) (?:day|session|workout)\b/i.test(prev)) continue;
    else if (!parts.length && (scope || duration) && previous && previous.kind!=='modified') {
      parts.push(prev);
      break;
    }
    else break;
  }
  if (parts.length) return {text:[...parts,text].join('. '),scope};
  if (scope && [questions.exercise,questions.request].includes(last.content))
    return {text:'Give me a different workout for the whole day',scope};
  return null;
}

// Persist only the restriction, never an inferred consent or a proposed action.
function previousSignal(history,restDay) {
  for (const m of history.slice(-12).reverse()) {
    if (m.role==='assistant') {
      if (restDay && /^Saved · .* is a rest day\./.test(m.content)) continue;
      if (/^(Saved|Undone|Restored) ·|^Kept this workout/.test(m.content)) break;
      if (m.signal?.type==='clear') break;
      if (m.signal?.type==='injury') return pain;
      if (m.signal?.type==='uncertain') return uncertain;
      if (m.signal?.type==='fatigue') return m.signal;
    } else if (injuryLanguage(m.content)) return pain;
    else if (soreness(m.content)) {
      const request=workoutRequest('',m.content);
      if (request) return {type:'fatigue',legs:request.legs,upper:request.upper,noLegs:request.noLegs,noUpper:request.noUpper,severity:offlineSeverity(m.content)};
    }
  }
  return null;
}

function fatigue(v,prior,text) {
  return {type:'fatigue',legs:['lower','both'].includes(v.region) || !!prior?.legs,
    upper:['upper','both'].includes(v.region) || !!prior?.upper,
    noLegs:!!v.noLegs || !!prior?.noLegs || avoidLegWork(text),
    noUpper:!!v.noUpper || !!prior?.noUpper || avoidUpperWork(text),
    severity:prior?.severity==='high' || offlineSeverity(text)==='high'?'high':v.severity};
}

// Translate typed constraints directly into the training engine's input.
// Explicit local bounds also apply if the model misses a number or exclusion.
function session(v,signal,text) {
  const details=sessionDetails(text);
  const target=!signal && workoutRequest(text);
  const targeted=target?.upperCore;
  // A model may report the WOD duration as the entire session.
  const modelLimit=targeted && details.finisherMinutes===v.minutes && details.minutes!=null ? null : v.minutes;
  const budget=details.minutes==null ? modelLimit : Math.min(details.minutes,modelLimit??Infinity);
  const bodyweight=v.gear?.length===0 || /\b(?:body[ -]?weight only|no (?:equipment|gear)|without (?:any )?(?:equipment|weights))\b/i.test(text);
  const upperOnly=!signal && details.upper && v.kind==='modified';
  let kind=v.kind==='any'?null:v.kind;
  if (targeted || details.mainWod && target?.kind==='wod') kind=target.kind;
  else if (upperOnly) kind='strength';
  return {kind:signal ? 'mobility' : kind,
    focus:targeted || upperOnly?'upper':signal && v.kind!=='mobility' && v.preference!=='mobility' ? null : v.focus || null,
    ...(targeted?{upperCore:true,finisherMinutes:details.finisherMinutes,untimed:details.untimed}:{}),
    ...(!signal && details.returning?{returning:true}:{}),
    severity:signal?.severity,
    legs:!!signal?.legs,upper:!!signal?.upper,minutes:budget??null,bodyweight,
    ...(v.gear && !bodyweight ? {gear:v.gear} : {}),
    easy:details.returning || !!v.easy || (kind==='wod' && details.easy),noLegs:!!signal?.noLegs || !!v.noLegs || avoidLegWork(text),
    noUpper:!!signal?.noUpper || !!v.noUpper || avoidUpperWork(text)};
}

function explainPick(context,action) {
  const {program,adaptation}=context;
  const session=program?.candidates?.find(c=>c.id===action.candidateId);
  if (session && program.request?.targets) {
    const focus=program.request.targets.join(' + ');
    return 'It covers '+focus+' in '+session.minutes+' minutes, including warm-up and cooldown. '+
      (['goal-compact','goal-express'].includes(session.id)?'I kept one movement per area to keep it short.':'I checked the exercises against your gear and nearby workouts.');
  }
  if (adaptation && action.planExerciseId===adaptation.row) {
    if (action.type==='adjustReps') return 'You can keep the same lift and number of sets while doing fewer reps.';
    if (action.type==='removeExercise') return 'I ran out of suitable replacements. Skipping just this movement keeps the rest of today intact.';
    const variation=variations[action.newExerciseId];
    if (variation && ['skill','easier'].includes(adaptation.goal)) return variation.effect+' I kept the rest of the workout intact.';
    if (adaptation.goal==='gear') return 'It trains a similar movement with the equipment available today.';
    if (['skill','easier'].includes(adaptation.goal)) return 'It keeps the training focus with a scaled movement and a target based on your starting level.';
    return 'It changes the exercise while keeping a similar movement and the rest of today intact.';
  }
}

function pendingReply(ctx,v,last) {
  const options=last?.options?.slice(0,-2);
  if (!options?.length || last.context?.today!==ctx.today ||
      JSON.stringify(last.context?.workout)!==JSON.stringify(ctx.workout)) return null;
  const option=typeof v.choice==='number' ? options[v.choice-1] : options.find(o=>o.recommended);
  if (!option) return null;
  const lead=typeof v.choice==='number' ? 'That option is' : 'My pick is';
  const why=v.choice==='explain' && explainPick(last.context,option.actions[0]);
  return {...last,content:lead+' “'+option.label+'”.'+(why?' '+why:'')+'\n\nTap the choice to confirm. Nothing has changed.'};
}

function exerciseOptions(ctx,v,text) {
  const row=ctx.workout?.blocks.flatMap(b=>b.exercises).find(e=>e.id===v.row);
  if (!row || row.is_completed || row.actual_weight!=null || row.actual_reps!=null) return null;
  if (v.change==='swap' || v.change==='adapt') return null;
  const type=v.change.endsWith('_reps')?'adjustReps':'adjustWeight';
  const direction=['lighter','fewer_reps'].includes(v.change)?-1:1;
  const result=prescribeEdits({actions:[{type,planExerciseId:row.id}]},ctx,text,direction);
  return result.actions.length ? result : null;
}

const restRequest=text=>/\b(?:rest day|(?:day|today) (?:completely |totally )?off|skip (?:it|today|training|my workout))\b/i.test(text) &&
  !/\b(?:don['’]?t|do not|no|not|instead of|cancel|replace|change|move|swap|back to|on (?:a |my )?rest day)\b/i.test(text);

// Ask a focused question when the offline engine cannot verify a condition.
// This path cannot create an option or resolve an earlier choice.
function localQuestion(text,ctx) {
  if (/\b(?:only |just |in |have |got )?\d+ (?:mins?|minutes?)\b/i.test(normalizeSession(text)) &&
      sessionDetails(text).minutes!=null && sessionDetails(text).minutes<10)
    return 'The shortest complete session takes 10 minutes. I’ll keep today’s workout in place unless you want to move it.';
  if (/\bindoors?\b/i.test(text))
    return 'Which indoor equipment do you have? Ask for bodyweight strength or mobility to leave out running.';
  if (/\b(?:after (?:a |my )?run|unwinding|cooling down)\b/i.test(text))
    return 'I’ll leave your calendar alone. If you want guidance, you can open the cooldown block in your workout and tap a movement to see its demo.';
  if (/\b(?:don['’]?t|do not|never|cancel|scratch that|not yet|no changes)\b/i.test(text))
    return 'Nothing saved. Do you want to compare options or keep the current plan?';
  if (/\b(?:heavier|lighter|reps?|last (?:two|few) lifts?)\b/i.test(text))
    return 'Which lift should I check? Tell me your last two sets, including the load and reps. I’ll leave the targets alone for now.';
  if (/\b(?:swap|replace\w*|substitute|trade\w*|same muscles|instead of)\b/i.test(text))
    return 'Which unstarted exercise should I check, and what equipment is available? You can also long press the exercise in Workout.';
  if (/\b(?:this week|next week|off limits|weekdays?)\b/i.test(text))
    return 'I can check one workout or swap two days at a time. Which date should we start with? I’ll leave the week as scheduled.';
  if (/\b(?:you choose|you decide|pick for me|indoors?)\b/i.test(text))
    return 'What time limit and equipment should I use? Tap “Recovery workout” for a gentle option or “New workout” to replace the session.';
  if (ctx.workout && sessionDetails(text).minutes!=null)
    return 'Should I shorten the scheduled workout or build a new one within that time? Nothing changed.';
}

function offlineIntent(text,ctx,prior) {
  if (injuryLanguage(text)) return {intent:'injury'};
  if (restRequest(text)) return {intent:'fatigue',region:'general',severity:'moderate',preference:'rest'};
  if (!prior && !soreness(text) && !/\b(?:don['’]?t|do not|never|cancel|avoid|skip|without|instead of)\b/i.test(text)) {
    if (/\b(?:treadmills?|cardio)\b/i.test(text) && /\b(?:plan|give|build|create|make)\b/i.test(text))
      return {intent:'session',kind:'run',easy:true};
    if (/\b(?:workout of the day|wod)\b/i.test(text) && /\b(?:surprise me|pick|give|make|want)\b/i.test(text) &&
        !/\b(?:no wod|not a wod|not today|tomorrow|yesterday|before|after|benchmark|retest|upper|core|finisher|plus|change|replace|swap)\b/i.test(text))
      return {intent:'session',kind:'wod',easy:sessionDetails(text).easy};
  }
  if (/\b(?:keep|stick with|stay with|leave) (?:my |the )?(?:original|current|scheduled|existing) (?:plan|workout|session|one)\b/i.test(text) &&
      !/\b(?:no|not|don['’]?t|never|except|but|unless|without)\b/i.test(text))
    return {intent:'followup',choice:'keep'};
  if (prior?.type==='fatigue' &&
      /\b(?:(?:legs?|arms?|muscles?|quads?|shoulders?) feel normal|no more (?:leg |arm |muscle )?(?:fatigue|soreness)|(?:soreness|fatigue) (?:is gone|has passed|went away)|not sore|(?:aren['’]?t|isn['’]?t) sore|(?:feel|feeling) (?:normal|fine|fresh) (?:again|now)|(?:fresh|good) (?:now|again)|i['’]ve recovered)\b/i.test(text) &&
      !/\b(?:but|except|still|however|also)\b/i.test(text)) return {intent:'resolved'};
  if (/\b(?:don['’]?t|do not|never) (?:change|swap|switch|move|replace)|\b(?:leave|keep) (?:everything|it|this|the workout) (?:alone|unchanged|as (?:it was|is))\b/i.test(text))
    return {intent:'followup',choice:'keep'};
  if (/\b(?:what does|what do you mean|how do i know|why (?:do|are|is))\b/i.test(text)) return {intent:'clarify',reason:'request'};
  if (!prior && !soreness(text)) {
    const effort=localEffort(ctx.workout,text);
    if (effort) return effort;
  }
  const day=dayRequest(text,ctx);
  if (day?.ambiguous) return {intent:'clarify',reason:'day'};
  if (day) return {intent:'swap_days',source:day.source,...(day.target?{target:day.target}:{})};
  const request=workoutRequest(text);
  if (soreness(text) && !/\b(?:swap|switch|replace|skip|remove|change|adjust)\b.{0,40}\b(?:exercise|sets?|reps?|weight)\b/i.test(text)) {
    const r=workoutRequest(text,text);
    if (!r) return null;
    return {intent:'fatigue',region:r.legs?(r.upper?'both':'lower'):(r.upper?'upper':'general'),
      severity:offlineSeverity(text),preference:request?.kind==='mobility'?'mobility':'auto',
      ...(request?.kind==='mobility' && request.focus ? {focus:request.focus}:{}),
      ...(/\btomorrow\b/i.test(text) && ctx.tomorrow?.date?{target:ctx.tomorrow.date}:{})};
  }
  if (prior && /what (?:do|should|can) (?:i|we) do|what now|why\??$/i.test(text)) return {intent:'followup',choice:'explain'};
  if (request) return {intent:'session',kind:request.kind || 'any',...(request.focus?{focus:request.focus}:{}),
    easy:request.easy,noLegs:request.noLegs,...(request.bodyweight?{gear:[]}:{})};
  return null;
}

// The UI resolves exact button confirmations before this function. A free-form
// turn can only return a preview, an explanation or a question, never commit.
export async function prepareChatTurn(ctx,text,history,interpret,shortcut) {
  if (urgentSymptoms(text)) {
    return {...info('Stop exercising now. If you’re experiencing these symptoms, call local emergency services now. Don’t drive yourself. Your plan is unchanged.',pain),
      diagnostic:decisionRecord('shortcut','reply',{intent:'injury',workout:ctx.workout})};
  }
  const prior=previousSignal(history,ctx.workout?.is_rest_day);
  // The current templates cannot guarantee arbitrary block lengths or
  // evidence-based conditions. Don't present a different format as a match.
  if (!shortcut && !prior && !injuryLanguage(text) && !soreness(text)) {
    const clarify=message=>({...info(message,clear),diagnostic:decisionRecord('shortcut','reply',{intent:'clarify',workout:ctx.workout})});
    if (/\b(?:nothing|not|no|without) (?:anything )?(?:scored|against the clock|a timer)\b/i.test(text) &&
        /\b(?:wod|workout of the day)\b/i.test(text))
      return clarify('My WODs use timers. Would you prefer an untimed strength routine or a gentle mobility workout? Nothing changed.');
    if (/\b\d+ minutes?\s+(?:(?:saved |reserved |set aside )?for )?(?:cool[ -]?down|cooling down|warm[ -]?up|warming up)\b/i.test(normalizeSession(text)))
      return clarify('I can cap the total time, but I can’t guarantee that exact warm-up or cooldown length. Should I use the regular blocks?');
    if (/\bonly if\b/i.test(text) && /\b(?:heavier|lighter|weight|reps?|increase|raise)\b/i.test(text))
      return clarify('I can’t confirm that condition from this message. Which lift and recent sets should I check? No target changed.');
    if (/\b(?:only if|provided|as long as)\b/i.test(text) && /\b(?:empty|free|open|available|rest day)\b/i.test(text)) {
      const clause=text.split(/\b(?:only if|provided|as long as)\b/i)[0];
      const target=dayRequest(clause,ctx)?.target;
      const day=target && ctx.fullPlanContext?.find(d=>d.date===target);
      if (day && !day.is_rest_day) return clarify('There’s already a workout on '+target+'. I’ll leave both days in place.');
      if (!day || !day.is_rest_day) return clarify('I can’t verify that day is free. Which two dates should I check? Nothing changed.');
    }
  }
  const lastLimits=history.slice(-12).reverse().find(m=>m.limits)?.limits;
  const sameDay=lastLimits && lastLimits.day===ctx.workout?.id && lastLimits.date===ctx.workout?.date &&
    lastLimits.plan===ctx.workout?.plan_id && lastLimits.today===ctx.today;
  const previous=sameDay ? lastLimits : {};
  if (!shortcut && !prior && !injuryLanguage(text) && !soreness(text)) {
    if (/\b(?:delete|remove|swap|replace|drop)\b/i.test(text) && /\b(?:benchmark|retest)\b/i.test(text) &&
        !/\b(?:whole|entire|full workout)\b/i.test(text) &&
        ctx.workout?.blocks?.some(b=>b.is_amrap && /^(?:benchmark|retest)/i.test(b.name))) {
      return {...info('Changing one movement would make the score hard to compare. Keep the benchmark intact or tap “Swap days” to move it.',clear),
        diagnostic:decisionRecord('shortcut','reply',{intent:'answer',workout:ctx.workout})};
    }
    const record=await personalRecordReply(text);
    if (record) return {...info(record,clear),limits:sameDay?lastLimits:undefined,
      diagnostic:decisionRecord('shortcut','reply',{intent:'answer',workout:ctx.workout})};
  }
  const elapsed=!shortcut && !prior && !injuryLanguage(text) && !soreness(text) && durationReport(text);
  if (elapsed) {
    const budget=parseInt(ctx.profile?.sessionDuration,10);
    const timing=budget>elapsed?' Your '+budget+' min setting is the time available. It’s fine to finish earlier.':'';
    return {...info('That took about '+elapsed+' min.'+timing+
      ' Did you finish all the planned work, skip a block, or find it too easy? I’ll leave the plan as is for now.',clear),
      limits:sameDay?lastLimits:undefined,diagnostic:decisionRecord('shortcut','reply',{intent:'answer',workout:ctx.workout})};
  }
  if (!shortcut && !prior && history.at(-1)?.role==='assistant' &&
      history.at(-1).content?.includes('Did you finish all the planned work') && !injuryLanguage(text) && !soreness(text)) {
    const answer=text.trim().replace(/[.!]+$/,'');
    const feedback=/^(?:(?:it|that) was |it felt |felt )?(?:way |much )?too easy$/i.test(answer)?
      'Which exercise felt too easy? Tell me the weight and the reps you got on each set so we can check the next target.' :
      /^(?:i )?(?:skipped|missed) (?:a block|a set|part of it|some of it)$/i.test(answer)?
      'Which part did you skip, and what got in the way? Log only the sets you actually did.' :
      /^(?:yes[, ]+)?(?:i )?(?:finished|completed|did) (?:everything|it all|all of it|all (?:the |my )?(?:sets|work))$/i.test(answer)?
      'You covered the planned work. Log your sets and reps so your next targets reflect how you did. You don’t need to fill the remaining minutes.' : '';
    if (feedback) return {...info(feedback,clear),diagnostic:decisionRecord('shortcut','reply',{intent:'answer',workout:ctx.workout})};
  }
  const availability=sessionLimits(text,ctx.profile,previous);
  const localTurn=!shortcut && !prior && !injuryLanguage(text) && !soreness(text) &&
    !/\b(?:tomorrow|yesterday|next week|cancel|never mind|benchmark|retest|don't|don’t|do not)\b/i.test(text) && !dayRequest(text,ctx);
  const explicit=localTurn && strengthTargets(text);
  const pair=localTurn && explicit?.length!==3 && trainingFocus(text);
  const recall=localTurn && asksAboutHistory(text);
  const continuation=localTurn && sessionFollowup(ctx,normalizeSession(text),history,availability);
  if (continuation) text=continuation.text;
  const pending=continuation?.pending;
  // A clear equipment-only revision doesn't need a guessed list of muscle
  // groups. Keep interpreting compound requests and symptom reports normally.
  if (localTurn && availability.include?.standalone)
    shortcut={intent:'session',kind:'strength'};
  // If both names match exactly, the athlete has supplied everything
  // needed for a one-row swap. Skip the interpreter, never confirmation.
  if (localTurn && !pending && !availability.changed &&
      /^(?:please )?(?:swap|replace|switch|substitute) [^.!?,]+ (?:for|with|to) [^.!?,]+[.!]?(?: (?:leave|keep) (?:the |my )?(?:sets?|set count) (?:alone|unchanged|the same)[.!]?)?$/i.test(text.trim()) &&
      !/\b(?:if|but|unless|except|only|instead|maybe|or|and|not|avoid|without|either)\b/i.test(text)) {
    const exact=requestedSwap(ctx,text,availability,null,history);
    const action=exact?.options?.length===1 && exact.options[0]?.action;
    if (action?.type==='swap') shortcut={intent:'exercise',change:'swap',row:action.planExerciseId};
  }
  let v=shortcut;
  let reason;
  if (recall && !pair && !workoutRequest(text) && !/\b(?:change|swap|replace|different|new|instead)\b/i.test(text)) {
    const content=await recentWorkout(ctx.workout,ctx.today);
    return {...info(content || 'Open your training plan to see your last workout.',clear),
      diagnostic:decisionRecord('shortcut','reply',{intent:'answer',workout:ctx.workout})};
  }
  if (!shortcut) {
    try { v=await interpret(code=>{reason=code;}); }
    catch (e) {
      if (/401|403|429|authenticated|subscription/i.test(e.message)) throw e;
      reason=failureCode(e);
    }
  }
  const fallback=!validIntent(v);
  if (!shortcut && !injuryLanguage(text) && soreness(text) && offlineSeverity(text)==='high' &&
      !['injury','fatigue'].includes(v?.intent) && v?.reason!=='symptoms' && v?.action?.type!=='flagInjury')
    v=offlineIntent(text,ctx,prior);
  if (!shortcut && !prior && ((v?.intent==='clarify' && ['request','day'].includes(v.reason)) ||
      (v?.intent==='swap_days' && !v.target)) &&
      !/\b(?:don['’]?t|do not|no|not|never|cancel|leave|keep|unchanged)\b/i.test(text)) {
    const days=dayRequest(text,ctx);
    if (days && !days.ambiguous && (!v.source || v.source===days.source) &&
        (days.target || /\b(?:days|options)\b/i.test(text)))
      v={intent:'swap_days',source:days.source,...(days.target?{target:days.target}:{})};
  }
  if (localTurn && !fallback && sessionDetails(text).mainWod && workoutRequest(text)?.kind==='wod' &&
      (v.intent==='swap_days' || v.intent==='edit' && v.action.type==='swapWod' && !ctx.workout?.blocks.some(b=>b.is_amrap)))
    v=offlineIntent(text,ctx,prior);
  if (fallback || !shortcut && !prior && (v.intent==='answer' || v.intent==='exercise' ||
      v.intent==='clarify' && ['request','exercise'].includes(v.reason)) &&
      (continuation || workoutRequest(text)?.upperCore || sessionDetails(text).mainWod)) {
    const local=pending ? {intent:'session',kind:pending.kind || 'any'} : offlineIntent(text,ctx,prior);
    if (fallback || local?.intent==='session') v=local;
  }
  if (!shortcut && !prior && !injuryLanguage(text) && !soreness(text) &&
      (v?.reason==='exercise' || (v?.change==='adapt' && v.goal==='easier') ||
       (v?.intent==='exercise' && ['lighter','heavier','fewer_reps','more_reps'].includes(v.change)))) {
    const effort=localEffort(ctx.workout,text);
    // The interpreter can invert the direction or select a different lift.
    // Never turn a clarification into an increase. A concrete edit still
    // needs a matching row, local prescription, validation and confirmation.
    if (effort && v.row && effort.row!==v.row) v={intent:'clarify',reason:'exercise'};
    else if (effort && (['lighter','fewer_reps'].includes(effort.change) ||
             v.change && v.change!=='adapt')) v=effort;
  }
  // Swapping the same two days is symmetric. Present the selected day first.
  if (v?.intent==='swap_days' && v.target && v.target===ctx.workout?.date && v.source!==v.target)
    v={...v,source:v.target,target:v.source};
  if (fallback && !v && history.at(-1)?.options?.length && !availability.changed && !soreness(text) &&
      !/\b(?:no|not|don['’]?t|never|except|but|unless|cancel|stop|without|avoid|skip)\b/i.test(text)) {
    if (/\b(?:you (?:decide|choose|pick)|your (?:best )?(?:call|choice|judg[e]?ment)|defer to you|(?:choose|decide|pick) (?:for me|on my behalf)|do what you think is best|whichever (?:one )?you (?:think|recommend|reckon|prefer))\b/i.test(text))
      v={intent:'followup',choice:'recommend'};
    else if (/\b(?:first|second|third|latter|former|one|two|three)\b/i.test(text))
      v={intent:'followup',choice:'explain'};
  }
  if ((v?.targets || v?.change==='adapt' || v?.intent==='compare') && !injuryLanguage(text)) {
    if (soreness(text)) v=offlineIntent(text,ctx,prior) || {intent:'clarify',reason:'symptoms'};
    else if (/\b(?:cancel|never mind|nevermind|(?:don['’]?t|do not) (?:change|swap|replace)|leave (?:it|that) alone)\b/i.test(text))
      return info('Your workout is unchanged.',prior || clear);
  }
  const preview=history.at(-1)?.options;
  const recoveryQuestion=!shortcut && !prior && !injuryLanguage(text) && !soreness(text) &&
    !dayRequest(text,ctx) && /\btomorrow\b/i.test(text) && localComparison(text)?.focus==='recovery';
  if ((localTurn || recoveryQuestion) && preview?.length && !availability.changed &&
      !['injury','fatigue','swap_days','edit','resolved'].includes(v?.intent) && v?.reason!=='symptoms') {
    const compare=localComparison(text);
    if (v?.intent==='compare' && compare) v={...compare,...v};
    else if (compare && (!v || ['answer','followup','clarify'].includes(v.intent) ||
        (v.intent==='session' && !workoutRequest(text)))) v=compare;
    else if (/^(?:why(?: (?:this|that)(?: one| choice)?)?|how did you (?:pick|decide|choose)(?: that)?)[?!.\s]*$/i.test(text.trim()))
      v={intent:'followup',choice:'explain'};
  }
  const canEdit=localTurn && !['compare','injury','fatigue','resolved','swap_days'].includes(v?.intent) &&
    !(v?.intent==='clarify' && v.reason==='symptoms') && !(v?.intent==='edit' && v.action?.type==='flagInjury');
  const targets=canEdit && !pair && !pending && (explicit || v?.targets);
  if (targets && !sessionDetails(text).mainWod && !workoutRequest(text)?.upperCore) {
    v={...(v?.intent==='session'?v:{}),intent:'session',kind:'strength',targets};
  }
  if (canEdit && v?.intent==='exercise' && v.change==='adapt' && v.gear) {
    const bounds=availability.limits;
    const gear=(bounds.bodyweight?[]:bounds.gear || ctx.profile?.equipment || []).filter(id=>v.gear.includes(id));
    availability.limits={...bounds,gear,bodyweight:gear.length===0};
  }
  const swap=canEdit && !pair && !targets && !continuation?.edit && requestedSwap(ctx,text,availability,v,history);
  if (canEdit && !swap && !pending && !pair && /\b(?:upper|lower)[ -]body\b/i.test(text) &&
      /\b(?:instead|workout|session|switch|change|only|today)\b/i.test(text) && !/\b(?:mobility|stretch|recovery|wod|run|hybrid)\b/i.test(text) &&
      (!v || v.intent==='clarify') && !avoidUpperWork(text) && !avoidLegWork(text))
    v={intent:'session',kind:'strength',focus:/\bupper[ -]body\b/i.test(text)?'upper':'lower'};
  if (canEdit && !swap && !pending && !pair && availability.changed &&
      (!v || v.intent==='clarify' && v.reason==='equipment') &&
      /\b(?:use|have|only|limited|equipment|just|without)\b/i.test(text))
    v={intent:'session',kind:'any'};
  if (canEdit && (pair || pending && !swap)) {
    const base=v?.intent==='session' ? v : {};
    v={...base,intent:'session',kind:pair?'strength':pending.kind || 'any'};
    if (pending) {
      v.easy=!!(pending.easy || v.easy);
      v.noUpper=!!(pending.noUpper || v.noUpper);
      v.noLegs=!!(pending.noLegs || v.noLegs);
      if (pending.minutes>0) v.minutes=Math.min(pending.minutes,v.minutes??Infinity);
    }
  }
  if (swap) v={intent:'exercise',change:'swap',row:swap.options?.[0]?.action?.planExerciseId ||
    swap.options?.[0]?.actions?.[0]?.planExerciseId || v?.row};
  const turn={pending:canEdit?pending:null,edit:canEdit && continuation?.edit,pair:canEdit && pair,revise:continuation?.revise,
    swap,availability,previous};
  const valid=validIntent(v);
  const reply=swap?.message && !swap.options ? info(swap.message,prior) :
    turn.edit?.unavailable ? info('Which exercise in the preview would you like to replace? Nothing changed.',prior) :
    valid ? await routeIntent(ctx,text,history,prior,v,turn) :
    info(localQuestion(text,ctx) || 'I couldn’t interpret that message. Try “New workout”, then tell me your time and equipment, like “25 minutes, dumbbells only”. Nothing changed.',prior);
  if (continuation?.scope && reply.options.length && reply.context?.program?.candidates?.length) {
    const pick=reply.context.program.candidates[0];
    reply.content='The whole day. '+pick.title+' would replace all of '+ctx.workout.title+
      ', including the warm-up and cooldown. '+pick.minutes+' min total. Other days stay the same.\n\nTap a choice to confirm.';
  }
  if (v?.intent==='clarify' && ['request','exercise'].includes(v.reason) && reply.content===history.at(-1)?.content)
    reply.content='I’m still missing the target. Tap “New workout” to replace the session, “Swap days” to move it, or name the exercise you’d like to change.';
  const diagnostic=decisionRecord(fallback?'fallback':shortcut?'shortcut':'model',
    !valid?'unrecognized':reply.options.length?'preview':reply.blockCode?'blocked':'reply',
    {reply,intent:v?.intent,workout:ctx.workout,reason:fallback?(reason || 'no_valid_intent'):undefined});
  if (recall && canEdit) {
    const summary=await recentWorkout(ctx.workout,ctx.today);
    if (summary) reply.content=summary+'\n\n'+reply.content;
  }
  const request=reply.context?.program?.request;
  const limits=ctx.workout && {today:ctx.today,date:ctx.workout.date,day:ctx.workout.id,plan:ctx.workout.plan_id,
    ...availability.limits,minutes:request?.minutes??previous.minutes,
    ...(request?.upperCore ? {upperCore:{noLegs:request.noLegs,easy:request.easy,returning:request.returning}} : {}),
    ...(request?.gear?{gear:request.gear}:{}),...(request?.bodyweight?{bodyweight:true}:{})};
  return {...reply,fallback,diagnostic,limits};
}

async function routeIntent(ctx,text,history,prior,v,turn) {
  const {availability,previous,pending,edit,pair,swap}=turn;
  const recording=v.intent==='edit' && v.action.type==='flagInjury';
  if (v.intent==='injury' || (injuryLanguage(text) && !recording)) return injuryReply();
  if (v.intent==='clarify') return info(questions[v.reason],prior?.type==='injury' ? pain : v.reason==='symptoms'?uncertain:prior);
  if (v.intent==='resolved') return info('Thanks for the update. Your workout and any recorded injury flags are unchanged.',clear);
  if (v.intent==='answer') {
    if (/\b(?:i['’]ve|i have|i just|already)\s+(?:saved|swapped|moved|changed|updated|adjusted|removed|added)\b/i.test(v.message))
      return info('Your plan is unchanged. '+questions.request,prior);
    if (/\b(?:swap|trade|move|replace|switch|exchange)\b.{0,60}\b(?:today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i.test(v.message))
      return info(questions.day,prior);
    return info(v.message,prior?.type==='injury' || prior?.type==='uncertain' ? prior : clear);
  }
  if (prior?.type==='uncertain' && v.intent!=='fatigue' && !recording) return info(questions.symptoms,uncertain);
  if (prior?.type==='injury' && !recording) return injuryReply();
  // Only preview a choice from the last verified buttons. A qualifier or
  // changed constraint requires a fresh review, never an automatic save.
  const last=history.at(-1);
  if (last?.options?.length && !availability.changed && !soreness(text) && ['session','followup'].includes(v.intent)) {
    const words=text.toLowerCase().replace(/[.,!?]/g,' ').trim().replace(/\s+/g,' ');
    const ordinal=words.match(/(?:^| )(?:the |number |option )?(first|second|third|latter|former|two|three)(?: one| option)?(?: for me)?(?: please)?(?: thanks(?: coach)?)?$/)?.[1];
    const choice=ordinal && ({first:1,second:2,third:3,one:1,two:2,three:3,
      former:1,latter:last.options.length===4?2:undefined})[ordinal];
    if (choice && !/\b(?:but|except|instead|skip|no|not|without|why|compare|minutes?|reps?|sets?|pain|sore|change|avoid)\b/.test(words))
      v={intent:'followup',choice};
  }
  if (v.intent==='compare') {
    if (availability.changed || dayRequest(text,ctx)) return info('The workout limits changed. Ask for fresh options so I can compare them.',prior);
    return compareOptions(ctx,history.at(-1),v);
  }
  // A qualifier must trigger a new preview even if the interpreter returned an old choice.
  if (v.intent==='followup' && soreness(text)) v=offlineIntent(text,ctx,prior) || v;
  if (v.intent==='followup') {
    if (v.choice==='keep') return info('Your workout is unchanged.',clear);
    if (v.choice!=='explain' || !prior) {
      const pending=pendingReply(ctx,v,history.at(-1));
      if (pending) return pending;
      if (!prior || typeof v.choice==='number') return info(questions.choice,prior);
    }
  }
  const route={};
  if (v.intent==='swap_days' || v.target) {
    const source=v.source || ctx.workout?.date;
    if (!source || !ctx.fullPlanContext?.some(d=>d.date===source) ||
        (v.target && !ctx.fullPlanContext.some(d=>d.date===v.target))) return info(questions.day,prior);
    route.request={source,target:v.target};
  }
  const signal=v.intent==='fatigue' ? fatigue(v,prior,text) : prior;
  if (v.gear?.some(g=>!ctx.profile?.equipment?.includes(g))) return info('That equipment isn’t in your profile. Add it in Settings, then ask again, or tell me to use bodyweight only.',signal);
  if (v.intent==='exercise' || v.intent==='edit') {
    if (!ctx.workout) return info('Open the workout you’d like to change first.',signal);
    if (signal && !recording) return info('You mentioned a recovery concern. Tap “Recovery workout” to check what fits.',signal);
    if (swap) ctx={...ctx,swapRestrictions:availability.limits};
    route.response=v.intent==='exercise' ? swap || exerciseOptions(ctx,v,text) : prescribeEdits({actions:[v.action],local:true},ctx,text);
    const target=route.response?.actions?.find(a=>a.type==='adjustWeight');
    if (target) {
      const row=ctx.workout.blocks.flatMap(b=>b.exercises).find(e=>e.id===target.planExerciseId);
      const max=Number(ctx.weightCaps?.[row?.exercise_id]);
      if (max>0 && target.newWeight>max) return info('Your saved limit for '+row.name+' is '+max+' lb. I kept the current weight. Ask me for more reps, or update your equipment in Settings.',prior);
    }
    if (!route.response) {
      const row=ctx.workout.blocks.flatMap(b=>b.exercises).find(e=>e.id===v.row);
      if (row) return info('I can’t apply that adjustment to '+row.name+'. Try “Swap '+row.name+'” to see alternatives. Nothing changed.',prior);
      if (history.at(-1)?.content?.endsWith(questions.exercise))
        return info('I couldn’t identify an unstarted lift. Long press its name in Workout to see compatible swaps.',prior);
      return info('I couldn’t match that to an available change. '+questions.exercise,prior);
    }
  } else if (signal) {
    if (route.request && route.request.source!==ctx.workout?.date) return info(questions.day,signal);
    route.signal=signal;
    // A fatigue report alone doesn't ask for rest exclusively or for
    // movement targeting the affected area.
    const wantsMovement=/\b(?:mobility|recover\w*|stretch\w*|loosen up|active rest)\b/i.test(text);
    const asksForRest=restRequest(text) || /\brest\b/i.test(text);
    const neutral=v.intent==='fatigue' && !wantsMovement && !asksForRest;
    route.session=session(neutral?{...v,focus:undefined}:v,signal,text);
    route.preferMobility=!neutral && (v.preference==='mobility' || v.kind==='mobility');
    route.restOnly=asksForRest && v.preference==='rest';
    route.advice=v.intent==='followup';
  } else if (v.intent==='session') {
    route.session=session(v,null,text);
    const r=route.session;
    const details=sessionDetails(text);
    if (v.targets && r.kind==='strength' && !r.upperCore && !pair) {
      r.targets=v.targets;
      r.approaches=v.approaches;
    }
    if (pending) {
      r.kind=pending.kind;
      r.focus=pending.focus;
      r.returning=!!(pending.returning || details.returning);
      if (pending.pair) r.pair=pending.pair;
      if (pending.targets) {
        r.targets=pending.targets;
        r.approaches=pending.approaches;
        r.rejectedWork=pending.rejectedWork;
        if (turn.revise) {
          const last=history.at(-1).context.program.candidates[0];
          const lineup=last.blocks[1].moves.map(m=>m.id).sort().join('|');
          r.rejectedWork=[...(pending.rejectedWork || []),lineup].slice(-6);
          r.approaches=['balanced','alternate','compact'].filter(id=>'goal-'+id!==last.id);
        }
      }
      if (!turn.revise && (pending.edit || edit)) r.edit=edit || pending.edit;
      if (pending.upperCore) Object.assign(r,{kind:details.mainWod?'wod':pending.kind,focus:'upper',upperCore:true,
        savedFinisher:pending.savedFinisher,
        untimed:pending.untimed || details.untimed,
        finisherMinutes:details.finisherMinutes??(details.mainWod?null:pending.finisherMinutes)});
    }
    if (pair) {
      Object.assign(r,{kind:'strength',pair,focus:pair==='chest-arms'?'upper':null});
      delete r.edit;
      delete r.targets;
      delete r.approaches;
      delete r.upperCore;
    }
    if (availability.include) {
      r.includeGear=availability.include.id;
      // After confirmation (or a relaunch) the preview is gone. Recover the
      // actual finisher from the saved blocks, never from the chat transcript.
      const blocks=ctx.workout?.blocks || [];
      const finish=blocks.find(b=>b.name===bellyBurner);
      if (!pending && availability.include.standalone && finish) {
        const time=blocks.reduce((n,b)=>n+(parseInt(b.time_cap,10)||0),0);
        Object.assign(r,{kind:'hybrid',upperCore:true,focus:'upper',savedFinisher:true,...previous.upperCore,
          finisherMinutes:parseInt(finish.time_cap,10)||undefined,minutes:previous.minutes || time || null});
      }
    } else if (pending?.includeGear && !availability.limits.bodyweight &&
        (!availability.limits.gear || availability.limits.gear.includes(pending.includeGear))) {
      r.includeGear=pending.includeGear;
    }
    if (r.kind!=='mobility' && r.kind!=='modified' && r.minutes==null && previous.minutes>0) r.minutes=previous.minutes;
    if (availability.changed) {
      delete r.gear;
      r.bodyweight=false;
    }
    const bounds=availability.limits;
    if (bounds.omit) r.omit=bounds.omit;
    if (bounds.bodyweight) {
      r.bodyweight=true;
      delete r.gear;
      if (r.kind==='modified' && !pending && !r.minutes && /\b(?:build|new|make|create|design|generate)\b/i.test(text))
        r.kind=null;
    }
    else if (bounds.gear && !r.bodyweight) {
      r.gear=r.gear ? bounds.gear.filter(id=>r.gear.includes(id)) : bounds.gear;
      if (!r.gear.length) r.bodyweight=true;
    }
    if (!r.kind) r.recentPicks=history.slice(-10).flatMap(m=>m.diagnostic?.selected || m.diagnostic?.pick || [])
      .filter((id,i,all)=>all[i+1]!==id).slice(-2);
  }
  const result=await prepareCoachReply(ctx,text,history,null,route);
  return {...result,signal:recording?pain:signal || clear};
}
