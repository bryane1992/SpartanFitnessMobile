import {prescribeEdits} from './coachPrescriptions';
import {trainingCatalog} from './trainingCatalog';
import {usesEquipment} from './sessionLimits';
import {pacedWod} from './conditioning';
import {sessionBlocker,sessionGate,workoutRequest} from './sessionEngine';
import {proposeWorkouts,sessionOptions} from './coachTools';
import {addDays} from './planDates';
import {coachChoices} from './coachHarness';
import {affirmative, injuryLanguage, loadChoices, singleVerifiedSwap, soreness, started} from './coachFollowup';
import {dayLabel, dayOptions, dayRequest, inspectSwap, recoveryOptions} from './daySwaps';

function upperCoreMessage(session,request,date) {
  const core=session.blocks.at(-2);
  const strength=session.blocks.find(b=>b.name==='STRENGTH');
  const intro=request.returning?'I’d ease back in after your break. ':'';
  if (session.kind==='wod' && core.moves.length>2) {
    const cycle=core.moves.length+1;
    return intro+'I’d replace the whole session on '+dayLabel(date)+' with one upper-body and core WOD. '+
      'Start a movement each minute, then rest for a minute after all '+core.moves.length+'.\n\n'+
      core.minutes/cycle+' rounds · '+core.minutes+' min of work and rest · '+session.minutes+' min including warm-up and cooldown. Only this workout would change.';
  }
  const mobility=session.id==='mobility-core';
  const scope=mobility?'I’d use mobility in place of upper-body lifts today. ':
    !strength?'I could fit the core block, but not the upper-body lifts. ':
    session.id==='push-core'?'I’d keep just the pushing work. ':
    session.id==='pull-core'?'I’d keep just the pulling work. ':'';
  const finish=core.timed?core.minutes+' min of Belly Burner with every third minute off':
    'an untimed core block to respect your preferences';
  const start=mobility?'9 min of upper-body mobility and ':strength?strength.minutes+' min of upper-body strength and ':'';
  return intro+scope+'For '+dayLabel(date)+', I’d do '+start+
    finish+'.\n\n'+session.minutes+' min total including warm-up and cooldown. Only this workout would change.';
}

// Prose can prompt a fresh check, but can never provide permission or edit targets.
function mentionsExchange(text='') {
  if (/\b(?:exercise|sets?|reps?|weight|lift)\b/i.test(text) && !/\b(?:workouts?|days?|sessions?)\b/i.test(text)) return false;
  return /\b(?:swap\w*|switch\w*|trade|move|exchange|flip|(?:bring|pull).{0,50}forward)\b/i.test(text) &&
    /\b(?:today|tomorrow|mon|tue|wed|thu|fri|sat|sun|monday|tuesday|wednesday|thursday|friday|saturday|sunday|days?|\d{4}-\d\d-\d\d)\b/i.test(text);
}

export function clarifyChoice(pending,text) {
  if (!pending?.options?.length || !pending.context) return null;
  const proposed=pending.options.slice(0,-2);
  if (affirmative(text)) {
    if (proposed.length>1) return 'Which option do you mean? Reply with its number or tap “Let Charlie decide.” Nothing has changed yet.';
    return 'Please tap the specific change you want to confirm. Nothing has changed yet.';
  }
  if (/^(?:maybe\s+)?(?:option\s*|#)\d+\??$|^(?:you decide|do what you think is best(?: coach)?|your call|you pick)[.!?]*$/i.test(text.trim())){
    return 'I recommend '+(proposed.find(o=>o.recommended) || proposed[0]).label+'. Tap a choice to confirm.';
  }
  return null;
}

// Only carry a concern through related turns. A saved change or a new subject
// ends it, even in a restored chat with an old "no clear swap" answer.
function recoveryThread(history,onRestDay) {
  const concerns=[];
  for (const m of history.slice(-12).reverse()) {
    if (m.role==='assistant') {
      // A voluntary guide on a rest day still needs the original soreness context.
      if (onRestDay && /^Saved · .* is a rest day\./.test(m.content)) continue;
      if (/^(Saved|Undone|Restored) ·|^Kept this workout/i.test(m.content)) break;
      continue;
    }
    if (injuryLanguage(m.content) && !/^review (?:my )?injury flags[.!]?$/i.test(m.content)) {
      // A quick action immediately after a pain report must not lose that restriction.
      concerns.push(m.content);
      break;
    }
    if (soreness(m.content)) concerns.push(m.content);
    else if (!affirmative(m.content) && !asksForPlan(m.content) && !mentionsExchange(m.content) &&
      !/\b(?:tomorrow|pull|pool|option|why|your call|you decide|rest|recovery|mobility|take today off)\b/i.test(m.content)) break;
  }
  return concerns;
}

const asksForPlan=input=>/\b(?:what (?:do|should|can|would) (?:i|we|you) (?:do|recommend|suggest|advise)|what (?:now|then|next)|what['’]s (?:your|the) (?:advice|plan|recommendation)|any (?:suggestions|ideas)|help me decide|you decide|your call|i (?:don['’]?t know|am unsure)|what else|now what|so what)\b/i.test(input);

function unavailable(ctx,request) {
  const gate=ctx.restBlocker ? {code:'protected_rest',message:ctx.restBlocker} :
    sessionGate({...ctx,day:ctx.workout,request}) || {code:'no_candidate',message:'I couldn’t build a complete routine with your available movements.'};
  ctx.blockCode=gate.code;
  return 'Active recovery unavailable\n'+gate.message;
}

function recoveryMessage(ctx,choices,reason,advice,requested) {
  const day=ctx.workout;
  if (!day || day.date<ctx.today) return 'Open today’s workout or an upcoming day to check swaps. Nothing changed.';
  if (started(day)) return 'You’ve logged work on '+dayLabel(day.date)+'. I’ll keep your recorded sets and the rest of the week intact.';
  if (choices.length) {
    const best=choices[0];
    const title=ctx.fullPlanContext.find(d=>d.date===best.action.date2)?.title;
    const pick=best.rest ? 'I’d bring your rest day forward.' : 'I’d bring '+title+' forward.';
    return [reason,pick+' Only the two dates shown would change.'].filter(Boolean).join('\n\n');
  }
  if (day.date!==ctx.today) return [reason,'I’d leave '+dayLabel(day.date)+' in place and reassess on the day.'].filter(Boolean).join('\n\n');
  const tomorrow=ctx.fullPlanContext?.find(d=>d.date===addDays(day.date,1));
  const next=tomorrow ? ' Keep '+tomorrow.title+' on '+dayLabel(tomorrow.date)+'.' : '';
  if (advice) return 'My pick is full rest today.'+next;
  const pick='I’d skip '+day.title+' today.';
  return (requested ? [reason,pick] : [pick,reason]).filter(Boolean).join('\n\n');
}

function mobilityMessage(ctx,restDay=false) {
  const {candidates,request}=ctx.program;
  const legs=candidates.some(c=>c.id==='restore-lower');
  const upper=candidates.some(c=>c.id==='restore-upper');
  const intro=restDay ? 'Choose a 10-minute routine to add to Workout for '+dayLabel(ctx.workout.date)+'.' :
    'I’d choose '+candidates[0].title+'. Only the selected workout changes.';
  if (candidates[0].id==='restore-full')
    return intro+'\n\nKeep the stretches easy. Skip anything uncomfortable and stop if it hurts. Full rest is fine too.';
  const guidance=legs && upper ? 'Choose gentle leg mobility if easy movement feels comfortable. Pick upper-body mobility to give your legs a break.' :
    legs ? 'Keep leg movements easy and stay in a comfortable range.' :
    request.legs || request.noLegs ? 'This keeps the focus on your upper body so your legs can rest.' :
    'Move at an easy pace.';
  return intro+'\n\n'+guidance+' Stop if it hurts.';
}

// Prepare the same checked proposal for button taps, typed replies and restored chat.
// Never store an actionable exchange until both workouts and their neighbors are checked.
export async function prepareCoachReply(ctx,text,history,askModel,route=null) {
  // Per-turn approvals come only from the local checks below.
  ctx={...ctx,program:undefined,offerRest:false,moveTarget:undefined,recoveryDates:[]};
  const {workout,today,alternatives,allowedIds,weightCaps,availableWods=[],injuries=[],fullPlanContext=[]}=ctx;
  const last=history[history.length-1];
  const oldOffer=!route && (affirmative(text) || /^(?:you decide|your call|you pick|do what you think is best(?: coach)?)[.!]*$/i.test(text.trim())) && last?.role==='assistant' && !last.options?.length &&
    mentionsExchange(last.content) && !/^(Saved|Undone|Restored) ·/.test(last.content);
  const recentUser=history.slice(-6).reverse().filter(m=>m.role==='user' && !affirmative(m.content));
  const requestText=oldOffer && recentUser.length ? recentUser[0].content : text;
  const cache=new Map();
  let request=route ? route.request : dayRequest(requestText,ctx);
  const prior=route?[]:recoveryThread(history,workout?.is_rest_day);
  const advice=route ? !!route.advice : asksForPlan(text) && prior.length>0 && !soreness(text) && !request;
  const exerciseEdit=/\b(?:swap|switch|replace|skip|remove|change|adjust)\b.{0,40}\b(?:exercise|sets?|reps?|weight)\b/i.test(requestText);
  const sameDay=request?.source===workout?.date && !!request?.source;
  const related=advice || sameDay || /^(?:and |but )?(?:why(?: not)?|what about tomorrow(?:['’]s (?:pull|pool))?)\??$/i.test(text.trim());
  const recovery=route ? !!route.signal : !exerciseEdit && !injuryLanguage(text) && (soreness(requestText) || (related && prior.length>0));
  if (!route && recovery && !request && /\btomorrow\b/i.test(requestText) && workout?.date===today)
    request={source:today,target:addDays(today,1)};
  const retryPrefix=oldOffer ? 'That suggestion didn’t have a confirmed swap. I checked your schedule again. ' : '';
  if (oldOffer && !recovery && !request && workout && !injuryLanguage(requestText)) request={source:workout.date};

  const asksAboutRecovery=/\b(?:why|where|what about|can i|could i)\b.*\b(?:active recovery|recovery workout|mobility routine)\b/i.test(text);
  const requestedSession=route ? route.session : !request && !exerciseEdit && !oldOffer &&
    (workoutRequest(text) || (asksAboutRecovery && !injuryLanguage(text) ? workoutRequest('recovery workout') : null));
  if ((recovery || requestedSession?.kind==='mobility') && prior.some(injuryLanguage)) {
    return {content:'Active recovery unavailable\nYou mentioned pain or an injury. I’ll leave today’s workout unchanged.',options:[]};
  }
  const constraints=route ? route.signal : [soreness(requestText) ? requestText : '',...prior].filter(Boolean).join(' ');
  let sessionReply=false;
  let response;
  if (workout?.is_rest_day && (recovery || requestedSession?.kind==='mobility')) {
    if (route?.restOnly) return {content:'This is already a rest day. No exercises are scheduled.',options:[]};
    const intent=route?.session || (constraints ? workoutRequest(text,constraints) : requestedSession);
    if (!intent || intent.kind!=='mobility') return {content:unavailable(ctx,intent),blockCode:ctx.blockCode,options:[]};
    const sessions=await proposeWorkouts(ctx,{...intent,offerLegMobility:true});
    if (!sessions.length) return {content:unavailable(ctx,intent),blockCode:ctx.blockCode,options:[]};
    sessionReply=true;
    response={options:sessionOptions(ctx),message:mobilityMessage(ctx,true)};
  } else if (recovery) {
    const {options:choices,reason,move}=route?.restOnly ? {options:[]} :
      route?.signal?.severity==='high' ? {options:[],reason:'Given how tired you feel, I’d leave the other training days alone.'} :
      await recoveryOptions(ctx,constraints,cache,request?.target);
    ctx.recoveryDates=choices.map(o=>o.action.date2);
    let message=recoveryMessage(ctx,choices,reason,advice,request?.target);
    ctx.offerRest=!choices.length && workout?.date===today && !started(workout) && !workout.is_rest_day;
    if (ctx.offerRest) {
      choices.push({recommended:true,action:{type:'restToday',dayId:workout.id}});
      if (move) {
        ctx.moveTarget=cache.get(move.date2);
        choices.push({action:move});
      }
    }
    // A swap and a replacement have different consequences. A single
    // verified swap keeps its yes/no prompt. Mobility is also a quick action.
    const wantsMobility=route ? route.preferMobility : requestedSession?.kind==='mobility';
    const restExchange=choices.some(o=>o.rest);
    if (!route?.restOnly && (ctx.offerRest || wantsMobility || (restExchange && !request?.target))) {
      const intent=route?.session || workoutRequest(text,constraints);
      await proposeWorkouts(ctx,wantsMobility && intent ? {...intent,offerLegMobility:true} : intent);
      const sessions=sessionOptions(ctx);
      if (!sessions.length) {
        message+='\n\n'+unavailable(ctx,intent);
      } else if (wantsMobility) {
        for (const choice of choices) choice.recommended=false;
        choices.unshift(...sessions);
        message=mobilityMessage(ctx);
      } else {
        choices.splice(1,0,...sessions.map(o=>({...o,recommended:false})));
        if (sessions[0].action.candidateId==='restore-full' && !request?.target)
          message='I’d rest from '+workout.title+'. If easy movement feels good, try the 10-minute full-body stretch. Stop if it hurts.'+
            (restExchange?'\n\nStretching replaces this workout. Moving your rest day trades the two dates.':'');
        else if (restExchange) message+='\n\nActive recovery replaces this workout instead of moving it.';
      }
    } else if (choices.length && !request?.target) {
      const intent=route?.session || workoutRequest(text,constraints);
      message+='\n\n'+(sessionBlocker({...ctx,day:workout,request:intent}) ? unavailable(ctx,intent)
        : 'Want guided movement instead? Tap “Recovery workout.”');
    }
    response={options:choices,message};
  } else if (route?.response) {
    response=route.response;
  } else if (request) {
    response=await dayOptions(ctx,request,cache);
    if (request.target && response.options[0]?.action?.date2===request.target) {
      // A specific exchange needs just one yes/no decision.
      response.options=response.options.slice(0,1);
    }
  } else if (oldOffer) {
    return {content:'There was no confirmed swap to apply. Your schedule is unchanged.',options:[]};
  } else if (!route && asksForPlan(text) && !injuryLanguage(text) && last?.role==='assistant' &&
             /clear swap|back-to-back days|keep the other days in place/i.test(last.content)) {
    return {content:'I’d leave the other dates alone and adjust today. What’s getting in the way — tired muscles, equipment, or time?',options:[]};
  } else if (requestedSession && (ctx.profile || requestedSession.kind==='mobility')) {
    // Preserve recent constraints if the athlete asks for a different session.
    const intent=prior.length ? workoutRequest(text,prior.join(' ')) : requestedSession;
    let candidates=await proposeWorkouts(ctx,intent?.kind==='mobility'?{...intent,offerLegMobility:true}:intent);
    let alternative='';
    // A missed template is different from a blocked day. Only offer a
    // separate, clearly labelled option if all the original gates pass.
    if (!candidates.length && ['wod','run'].includes(intent?.kind) && !intent.upperCore && !intent.edit && !intent.includeGear &&
        !intent.focus && !intent.noUpper && !intent.noLegs && !sessionBlocker({...ctx,day:workout,request:intent})) {
      candidates=await proposeWorkouts(ctx,{kind:'mobility',minutes:intent.minutes,bodyweight:true,omit:intent.omit});
      if (candidates.length) alternative='I couldn’t fit '+(intent.kind==='run'?'a run':'a WOD')+
        ' around nearby workouts and your movement limits. I can offer 10 minutes of mobility instead. You can also tap “Swap days”.\n\n';
    }
    if (!candidates.length) {
      const why=requestedSession.kind==='mobility' ? unavailable(ctx,intent) :
        sessionBlocker({...ctx,day:workout,request:intent}) ||
        (intent?.edit ? 'I couldn’t replace just that lift and keep the other exercises. Tell me which equipment is available or tap “New workout”.' :
          intent?.includeGear ? 'I couldn’t fit '+intent.includeGear+' into this session within your time and recovery limits. Try a different focus or tap “Swap days” to check another date.' :
          intent?.rejectedWork?.length ? 'I ran out of different lineups for '+intent.targets.join(' + ')+'. Which area should I prioritize, or what other gear can you use?' :
          intent?.targets ? 'I couldn’t fit '+intent.targets.join(' + ')+' with the current time, equipment and neighboring days. Which area matters most today?' :
          intent?.pair ? 'I couldn’t fit both muscle groups with today’s time, equipment and neighboring workouts. Try a single area or a different time limit.' :
          intent?.upperCore?'I couldn’t match two core exercises to your movement limits and nearby workouts. Try upper-body strength or recovery.':
          intent?.kind==='wod'?'I need at least two compatible movements for a WOD without repeating nearby training. Tap “Recovery workout” for a lighter option or “Swap days” to move this session.' :
          'I can’t fit that session around your limits and nearby workouts. Tap “Recovery workout” for gentle movement or “Swap days” to check another date.');
      return {content:why+' Nothing changed.',blockCode:ctx.blockCode || sessionGate({...ctx,day:workout,request:intent})?.code || 'no_candidate',options:[]};
    }
    sessionReply=true;
    const best=candidates[0];
    const changed=intent.edit && best.blocks.find(b=>b.name==='STRENGTH')?.moves[intent.edit.index];
    const why=changed ? 'In the preview I’d replace '+trainingCatalog[intent.edit.ids[intent.edit.index]].name+
      ' with '+trainingCatalog[changed.id].name+' and keep the other lifts.\n\n' :
      best.kind==='mobility' && !intent.kind ? 'I’d keep training light given your schedule. ' :
      best.kind==='modified' ? 'I kept your original movements and reduced the workload. ' :
      intent.kind==='modified' ? 'I couldn’t trim the scheduled workout to fit, so here’s a shorter alternative. ' : '';
    response={options:sessionOptions(ctx),message:alternative ? alternative+mobilityMessage(ctx) :
      intent.upperCore ? upperCoreMessage(best,intent,workout.date) :
      best.blocks[1].name===pacedWod ?
        'I’d replace '+workout.title+' with an easy '+best.minutes+'-minute WOD on '+dayLabel(workout.date)+'.\n'+
        '3 min warm-up · '+best.blocks[1].minutes+' min of intervals · 3 min cooldown.\n'+
        'Do one movement every other minute. Rest after the reps and take the next minute off. Other days stay the same.' :
      best.kind==='wod' && best.blocks[1].name.startsWith('WOD · ') ?
        'I’d choose '+best.title+' for '+dayLabel(workout.date)+'. '+best.minutes+' min total.\n'+
        best.blocks[0].minutes+' min warm-up · '+best.blocks[1].minutes+' min '+best.blocks[1].type+
        ' · '+best.blocks[2].minutes+' min cooldown.\nOnly this workout would change.' :
      best.kind==='mobility' && intent.kind==='mobility' ? mobilityMessage(ctx) :
      intent.targets ? why+'I’d choose '+best.title+'. '+best.minutes+' min including warm-up and cooldown. '+
        (['goal-compact','goal-express'].includes(best.id)?(best.blocks[1].moves.every(m=>parseInt(m.sets)===1)?
          'One set per area fits your time limit. ':'It keeps every requested area in a shorter session. '):best.id==='goal-alternate'?'This changes the exercise selection. ':'')+
        'Only this workout would change.' : why+'I’d choose '+best.title+' for '+dayLabel(workout.date)+'. Only this workout would change.'};
    if (intent.includeGear) {
      const lifts=best.blocks.slice(1,-1).flatMap(b=>b.moves).filter(m=>usesEquipment(trainingCatalog[m.id],intent.includeGear));
      const lower=best.id==='lower-core';
      const intro=lower?'I couldn’t fit upper-body lifts within your limits. Here’s a lower-body option instead.\n\n':'';
      response.message=intro+'I’d use '+intent.includeGear+' for '+lifts.map(m=>trainingCatalog[m.id].name).join(' and ')+'.\n'+
        best.title+' · '+best.minutes+' min including warm-up and cooldown. Only this workout would change.';
    }
  } else {
    if (route) return {content:'I need more detail before changing this workout. Nothing changed.',options:[]};
    const canSuggest=ctx.profile && !/\b(?:benchmark|retest)\b/i.test(text) && !injuryLanguage(text) && !prior.length && !exerciseEdit &&
      /\b(?:session|training|workout|routine|work out)\b/i.test(text);
    const menu=canSuggest ? await proposeWorkouts(ctx,workoutRequest('Build a workout')) : [];
    const raw=await askModel(menu.map(({id,title,minutes,score})=>({id,title,minutes,score})));
    response=prescribeEdits(raw,ctx,text);
    const actions=[...(response.actions||[]),...(response.options||[]).flatMap(o=>o?.actions || [o?.action])].filter(Boolean);
    const choice=actions.find(a=>a.type==='chooseWorkout');
    if (choice && menu.some(c=>c.id===choice.candidateId)) {
      response={options:sessionOptions(ctx,choice.candidateId),message:'These options fit your schedule and equipment. Only this session would change.'};
      sessionReply=true;
    } else if (actions.some(a=>['chooseWorkout','replaceSession','restToday','moveAndRest','addExercise','addExerciseOnDate'].includes(a.type))) {
      return {content:'That edit isn’t in the verified choices. Tap “New workout” to see what fits. Nothing changed.',options:[]};
    }
  }

  const modelDay=[...(response.actions||[]),...(response.options||[]).flatMap(o=>o?.actions || [o?.action])].some(a=>a?.type==='swapDay');
  const proseDay=mentionsExchange(response.message);
  const loads=!sessionReply && !request && !recovery && !modelDay && !proseDay && workout && !response.local
    ? await loadChoices(ctx,text,response.message || '') : [];
  if (loads.length) response={options:loads};

  const days=new Map();
  async function verify(raw,allowFallback) {
    const proposed=coachChoices(raw,ctx,requestText,allowFallback);
    const checked=[];
    for (const option of proposed.slice(0,-2)) {
      const action=option.actions.find(a=>a.type==='swapDay');
      if (action) {
        if (injuryLanguage(requestText) || !workout) continue;
        const pair=await inspectSwap(workout.plan_id,action.date1,action.date2,cache);
        if (!pair || pair.conflicts.length) continue;
        days.set(action.date1,pair.source);
        days.set(action.date2,pair.target);
      }
      checked.push(option);
    }
    if (!days.size && checked.length===proposed.length-2) return proposed;
    // Rebuild the recommendation and delegation button after removing blocked pairs.
    return coachChoices({options:checked},{...ctx,swapTargets:Object.fromEntries(days)},requestText,false);
  }
  let options=await verify(response,!route && !sessionReply && !request && !recovery && !modelDay && !proseDay);
  if (!options.length && (modelDay || proseDay) && !recovery && !request && workout && !injuryLanguage(requestText)) {
    // Never execute dates from model prose. Only offer freshly verified exchanges.
    request={source:workout.date};
    response=await dayOptions(ctx,request,cache);
    options=await verify(response,false);
  }

  if (!options.length) {
    if (request || recovery) {
      const why=response.options?.length ? 'I couldn’t verify those dates. Open today’s workout and tap “Swap days” to check again. Nothing moved.' : response.message;
      return {content:retryPrefix+why,blockCode:ctx.blockCode,options};
    }
    const invalid=modelDay || proseDay || response.actions?.length || response.options?.length ||
      /i.ve (added|changed|swapped|adjusted)|done mate/i.test(response.message);
    return {content:invalid ? 'Nothing changed. I couldn’t verify that edit. For a day swap, tap “Swap days.” For an exercise, tell me its name.' : response.message,options};
  }

  // An alternative to a blocked date pair must be explicitly selected.
  const requireSelection=!!request?.target && options[0].actions[0].date2!==request.target;
  const context={workout,program:ctx.program,adaptation:route?.response?.adaptation,swapRestrictions:ctx.swapRestrictions,requireSelection,offerRest:ctx.offerRest,moveTarget:ctx.moveTarget,swapTargets:Object.fromEntries(days),loadTarget:ctx.loadTarget,today,alternatives,allowedIds,weightCaps,
    availableWods:availableWods.map(({id,name})=>({id,name})),injuries:injuries.map(({id})=>({id})),
    fullPlanContext:fullPlanContext.filter(d=>d.date>=today).map(({date,is_completed,title})=>({date,is_completed,title}))};
  const reason=request || recovery || sessionReply || (route?.response?.local && route.response.message) ? response.message
    : options[0].actions.every(a=>a.type==='swap') ?
      (started(workout)?'I’ll keep your logged work. ':'')+'Only the exercises shown would change. Choose a fresh load for any new weighted lift.'
    : loads.length ? 'I’d try the lower weight for one session first.'
    : days.size ? 'Each swap shows both days after the change.'
    : (response.local && !route ? 'Offline options for ' : 'Choose a change for ')+(workout?.date || today)+'.';
  const instruction=ctx.offerRest || sessionReply ? 'Tap a choice or say “you decide.”'
    : singleVerifiedSwap({options,context})
    ? 'Reply “yes” to swap just these two days, or “no” to keep your plan.'
    : days.size ? 'Tap a choice, reply with its number, or say “you decide.”' : 'Tap a choice or reply with its number.';
  const prompt=ctx.offerRest || (recovery && !singleVerifiedSwap({options,context}))
    ? 'Nothing changes until you choose.' : 'Nothing saved yet. '+instruction;
  return {content:retryPrefix+reason+'\n\n'+prompt,blockCode:ctx.blockCode,options,context};
}
