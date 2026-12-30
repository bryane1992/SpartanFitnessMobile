import {validIntent} from './coachIntent';
import {sessionLimits,trainingFocus,previewEdit} from './sessionLimits';
import {requestedSwap} from './coachChanges';
import {asksAboutHistory,recentWorkout} from './coachHistory';
import {injuryLanguage, soreness} from './coachFollowup';
import {dayRequest} from './daySwaps';
import {avoidLegWork,avoidUpperWork,normalizeSession,offlineSeverity,sessionDetails,workoutRequest} from './sessionEngine';
import {prescribeEdits} from './coachPrescriptions';
import {prepareCoachReply} from './coachTurn';
import {decisionRecord,failureCode} from './coachDiagnostics';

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
    const edit=previewEdit(text,active.program);
    const newFocus=/\b(?:upper|lower|full)[ -]body\b/i.test(text) && !pending?.upperCore;
    if (pending && !newFocus && (edit || scope || duration || availability.changed ||
        pending.upperCore && (details.mainWod || workoutRequest(text)?.upperCore)))
      return {text,scope,pending,edit};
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
    easy:details.returning || !!v.easy,noLegs:!!signal?.noLegs || !!v.noLegs || avoidLegWork(text),
    noUpper:!!signal?.noUpper || !!v.noUpper || avoidUpperWork(text)};
}

function pendingReply(ctx,v,last) {
  const options=last?.options?.slice(0,-2);
  if (!options?.length || last.context?.today!==ctx.today ||
      JSON.stringify(last.context?.workout)!==JSON.stringify(ctx.workout)) return null;
  const option=typeof v.choice==='number' ? options[v.choice-1] : options.find(o=>o.recommended);
  if (!option) return null;
  const lead=typeof v.choice==='number' ? 'That option is' : 'My pick is';
  return {...last,content:lead+' “'+option.label+'”.\n\nTap the choice to confirm. Nothing has changed.'};
}

function exerciseOptions(ctx,v,text) {
  const row=ctx.workout?.blocks.flatMap(b=>b.exercises).find(e=>e.id===v.row);
  if (!row || row.is_completed || row.actual_weight!=null || row.actual_reps!=null) return null;
  if (v.change==='swap') return null;
  const type=v.change.endsWith('_reps')?'adjustReps':'adjustWeight';
  const direction=['lighter','fewer_reps'].includes(v.change)?-1:1;
  const result=prescribeEdits({actions:[{type,planExerciseId:row.id}]},ctx,text,direction);
  return result.actions.length ? result : null;
}

function offlineIntent(text,ctx,prior) {
  if (injuryLanguage(text)) return {intent:'injury'};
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
  const prior=previousSignal(history,ctx.workout?.is_rest_day);
  const lastLimits=history.slice(-12).reverse().find(m=>m.limits)?.limits;
  const sameDay=lastLimits && lastLimits.day===ctx.workout?.id && lastLimits.date===ctx.workout?.date &&
    lastLimits.plan===ctx.workout?.plan_id && lastLimits.today===ctx.today;
  const previous=sameDay ? lastLimits : {};
  const availability=sessionLimits(text,ctx.profile,previous);
  const localTurn=!shortcut && !prior && !injuryLanguage(text) && !soreness(text) &&
    !/\b(?:tomorrow|yesterday|next week|cancel|never mind|benchmark|retest|don't|don’t|do not)\b/i.test(text) && !dayRequest(text,ctx);
  const pair=localTurn && trainingFocus(text);
  const recall=localTurn && asksAboutHistory(text);
  const continuation=localTurn && sessionFollowup(ctx,normalizeSession(text),history,availability);
  if (continuation) text=continuation.text;
  const pending=continuation?.pending;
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
  if (fallback || !shortcut && !prior && (v.intent==='answer' || v.intent==='exercise' ||
      v.intent==='clarify' && ['request','exercise'].includes(v.reason)) &&
      (continuation || workoutRequest(text)?.upperCore || sessionDetails(text).mainWod)) {
    const local=pending ? {intent:'session',kind:pending.kind || 'any'} : offlineIntent(text,ctx,prior);
    if (fallback || local?.intent==='session') v=local;
  }
  const canEdit=localTurn && !['injury','fatigue','resolved','swap_days'].includes(v?.intent) &&
    !(v?.intent==='clarify' && v.reason==='symptoms') && !(v?.intent==='edit' && v.action?.type==='flagInjury');
  const swap=canEdit && !pair && !continuation?.edit && requestedSwap(ctx,text,availability,v);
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
  const turn={pending:canEdit?pending:null,edit:canEdit && continuation?.edit,pair:canEdit && pair,
    swap,availability,previous};
  const valid=validIntent(v);
  const reply=swap?.message ? info(swap.message,prior) :
    turn.edit?.unavailable ? info('Which exercise in the preview would you like to replace? Nothing changed.',prior) :
    valid ? await routeIntent(ctx,text,history,prior,v,turn) :
    info('I couldn’t interpret that message. Try “New workout”, then tell me your time and equipment, like “25 minutes, dumbbells only”. Nothing changed.',prior);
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
    ...(request?.gear?{gear:request.gear}:{}),...(request?.bodyweight?{bodyweight:true}:{})};
  return {...reply,fallback,diagnostic,limits};
}

async function routeIntent(ctx,text,history,prior,v,turn) {
  const {availability,previous,pending,edit,pair,swap}=turn;
  const recording=v.intent==='edit' && v.action.type==='flagInjury';
  if (v.intent==='injury' || (injuryLanguage(text) && !recording && v.intent!=='resolved' && v.intent!=='clarify')) return injuryReply();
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
  if (v.gear?.some(g=>!ctx.profile?.equipment?.includes(g))) return info(questions.equipment,signal);
  if (v.intent==='exercise' || v.intent==='edit') {
    if (!ctx.workout) return info('Open the workout you’d like to change first.',signal);
    if (signal && !recording) return info('You mentioned a recovery concern. Tap “Recovery workout” to check what fits.',signal);
    if (swap) ctx={...ctx,swapRestrictions:availability.limits};
    route.response=v.intent==='exercise' ? swap || exerciseOptions(ctx,v,text) : prescribeEdits({actions:[v.action],local:true},ctx,text);
    if (!route.response) return info('I couldn’t match that to an available change. '+questions.exercise,prior);
  } else if (signal) {
    if (route.request && route.request.source!==ctx.workout?.date) return info(questions.day,signal);
    route.signal=signal;
    route.session=session(v,signal,text);
    route.preferMobility=v.preference==='mobility' || v.kind==='mobility';
    route.restOnly=v.preference==='rest';
    route.advice=v.intent==='followup';
  } else if (v.intent==='session') {
    route.session=session(v,null,text);
    const r=route.session;
    const details=sessionDetails(text);
    if (pending) {
      r.kind=pending.kind;
      r.focus=pending.focus;
      r.returning=!!(pending.returning || details.returning);
      if (pending.pair) r.pair=pending.pair;
      if (pending.edit || edit) r.edit=edit || pending.edit;
      if (pending.upperCore) Object.assign(r,{kind:details.mainWod?'wod':pending.kind,focus:'upper',upperCore:true,
        untimed:pending.untimed || details.untimed,
        finisherMinutes:details.finisherMinutes??(details.mainWod?null:pending.finisherMinutes)});
    }
    if (pair) {
      Object.assign(r,{kind:'strength',pair,focus:pair==='chest-arms'?'upper':null});
      delete r.edit;
      delete r.upperCore;
    }
    if (r.kind!=='mobility' && r.kind!=='modified' && r.minutes==null && previous.minutes>0) r.minutes=previous.minutes;
    if (availability.changed) {
      delete r.gear;
      r.bodyweight=false;
    }
    const bounds=availability.limits;
    if (bounds.omit) r.omit=bounds.omit;
    if (bounds.bodyweight) { r.bodyweight=true; delete r.gear; }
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
