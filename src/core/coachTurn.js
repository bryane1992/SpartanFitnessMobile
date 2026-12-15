import {prescribeEdits} from './coachPrescriptions';
import {workoutRequest} from './sessionEngine';
import {proposeWorkouts,sessionOptions} from './coachTools';
import {addDays} from './planDates';
import {coachChoices} from './coachHarness';
import {affirmative, injuryLanguage, loadChoices, singleVerifiedSwap, soreness, started} from './coachFollowup';
import {dayLabel, dayOptions, dayRequest, inspectSwap, recoveryOptions} from './daySwaps';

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
function recoveryThread(history) {
  const concerns=[];
  for (const m of history.slice(-12).reverse()) {
    if (m.role==='assistant') {
      if (/^(Saved|Undone|Restored) ·|^Kept this workout/i.test(m.content)) break;
      continue;
    }
    if (injuryLanguage(m.content)) break;
    if (soreness(m.content)) concerns.push(m.content);
    else if (!affirmative(m.content) && !asksForPlan(m.content) && !mentionsExchange(m.content) &&
      !/\b(?:tomorrow|pull|pool|option|why|your call|you decide)\b/i.test(m.content)) break;
  }
  return concerns;
}

const asksForPlan=input=>/\b(?:what (?:do|should|can|would) (?:i|we|you) (?:do|recommend|suggest|advise)|what (?:now|then|next)|what['’]s (?:your|the) (?:advice|plan|recommendation)|any (?:suggestions|ideas)|help me decide|you decide|your call|i (?:don['’]?t know|am unsure)|what else|now what|so what)\b/i.test(input);

function recoveryMessage(ctx,choices,reason,advice,requested,move) {
  const day=ctx.workout;
  if (!day || day.date<ctx.today) return 'Open today’s workout or an upcoming day to check swaps. Nothing changed.';
  if (day.is_rest_day) return dayLabel(day.date)+' is already a rest day. I’d keep it for recovery and leave the next workout in place.';
  if (started(day)) return 'You’ve logged work on '+dayLabel(day.date)+'. I’d stop here for today and leave the remaining sets unlogged. I’ll keep your recorded work and the rest of the week intact.';
  const tomorrow=ctx.fullPlanContext?.find(d=>d.date===addDays(day.date,1));
  const next=tomorrow ? ' Keep '+tomorrow.title+' on '+dayLabel(tomorrow.date)+'.' : '';
  const why=reason ? reason+' ' : '';
  if (!choices.length) {
    if (day.date!==ctx.today) return why+'I’d leave '+dayLabel(day.date)+' in place and reassess on the day. Nothing moved.';
    if (advice) return 'My pick is rest today.'+next+' Skip this session of '+day.title+' without doubling up later. You can undo this in chat.';
    const pick='I’d take today off and skip '+day.title+'.'+next;
    if (requested && move) return why+'You could do '+tomorrow.title+' today and rest tomorrow if you skip '+day.title+'. My pick is rest today.';
    return requested ? why+pick : pick+' '+(why.trim() || 'There’s no suitable unstarted session to bring forward.');
  }
  const best=choices[0];
  const date=best.action.date2;
  const title=ctx.fullPlanContext.find(d=>d.date===date)?.title;
  if (advice) return 'My pick is option 1. '+(best.rest ? 'Take the rest day' : 'Do '+title)+' on '+dayLabel(day.date)+
    ' and save '+day.title+' for '+dayLabel(date)+'. Only those two days change.';
  const suggestion=best.rest ? 'I’d bring your rest day forward' : 'I’d bring '+title+' forward';
  return why+suggestion+' and move '+day.title+' to '+dayLabel(date)+'.';
}

// Prepare the same checked proposal for button taps, typed replies and restored chat.
// Never store an actionable exchange until both workouts and their neighbors are checked.
export async function prepareCoachReply(ctx,text,history,askModel) {
  // Per-turn approvals come only from the local checks below.
  ctx={...ctx,program:undefined,offerRest:false,moveTarget:undefined,recoveryDates:[]};
  const {workout,today,alternatives,allowedIds,weightCaps,availableWods=[],injuries=[],fullPlanContext=[]}=ctx;
  const last=history[history.length-1];
  const oldOffer=(affirmative(text) || /^(?:you decide|your call|you pick|do what you think is best(?: coach)?)[.!]*$/i.test(text.trim())) && last?.role==='assistant' && !last.options?.length &&
    mentionsExchange(last.content) && !/^(Saved|Undone|Restored) ·/.test(last.content);
  const recentUser=history.slice(-6).reverse().filter(m=>m.role==='user' && !affirmative(m.content));
  const requestText=oldOffer && recentUser.length ? recentUser[0].content : text;
  const cache=new Map();
  let request=dayRequest(requestText,ctx);
  const prior=recoveryThread(history);
  const advice=asksForPlan(text) && prior.length>0 && !soreness(text) && !request;
  const exerciseEdit=/\b(?:swap|switch|replace|skip|remove|change|adjust)\b.{0,40}\b(?:exercise|sets?|reps?|weight)\b/i.test(requestText);
  const sameDay=request?.source===workout?.date && !!request?.source;
  const related=advice || sameDay || /^(?:and |but )?(?:why(?: not)?|what about tomorrow(?:['’]s (?:pull|pool))?)\??$/i.test(text.trim());
  const recovery=!exerciseEdit && !injuryLanguage(text) && (soreness(requestText) || (related && prior.length>0));
  if (recovery && !request && /\btomorrow\b/i.test(requestText) && workout?.date===today)
    request={source:today,target:addDays(today,1)};
  const retryPrefix=oldOffer ? 'That suggestion didn’t have a confirmed swap. I checked your schedule again. ' : '';
  if (oldOffer && !recovery && !request && workout && !injuryLanguage(requestText)) request={source:workout.date};

  const requestedSession=!request && !exerciseEdit && !oldOffer && workoutRequest(text);
  let sessionReply=false;
  let response;
  if (recovery) {
    const constraints=[soreness(requestText) ? requestText : '',...prior].join(' ');
    const {options:choices,reason,move}=await recoveryOptions(ctx,constraints,cache,request?.target);
    ctx.recoveryDates=choices.map(o=>o.action.date2);
    let message=recoveryMessage(ctx,choices,reason,advice,request?.target,move);
    ctx.offerRest=!choices.length && workout?.date===today && !started(workout) && !workout.is_rest_day;
    if (ctx.offerRest) {
      choices.push({recommended:true,action:{type:'restToday',dayId:workout.id}});
      if (move) {
        ctx.moveTarget=cache.get(move.date2);
        choices.push({action:move});
      }
    }
    // Keep a full swap intact when possible. If it fails, offer a local mobility
    // session alongside rest. Explicitly choosing it replaces only this day.
    if (ctx.offerRest || (requestedSession?.kind==='mobility' && !request)) {
      await proposeWorkouts(ctx,workoutRequest(text,constraints));
      const sessions=sessionOptions(ctx);
      if (sessions.length && requestedSession?.kind==='mobility') {
        for (const choice of choices) choice.recommended=false;
        choices.unshift(...sessions);
        message='I’d choose '+ctx.program.candidates[0].title+'. Only the selected workout changes.';
      } else {
        choices.push(...sessions.map(o=>({...o,recommended:false})));
      }
    }
    response={options:choices,message};
  } else if (request) {
    response=await dayOptions(ctx,request,cache);
    if (request.target && response.options[0]?.action?.date2===request.target) {
      // A specific exchange needs just one yes/no decision.
      response.options=response.options.slice(0,1);
    }
  } else if (oldOffer) {
    return {content:'There was no confirmed swap to apply. Your schedule is unchanged.',options:[]};
  } else if (asksForPlan(text) && !injuryLanguage(text) && last?.role==='assistant' &&
             /clear swap|back-to-back days|keep the other days in place/i.test(last.content)) {
    return {content:'I’d leave the other dates alone and adjust today. What’s getting in the way — tired muscles, equipment, or time?',options:[]};
  } else if (requestedSession && ctx.profile) {
    // Preserve recent constraints if the athlete asks for a different session.
    const intent=prior.length ? workoutRequest(text,prior.join(' ')) : requestedSession;
    const candidates=await proposeWorkouts(ctx,intent);
    if (!candidates.length) {
      const why=!workout || workout.date<today ? 'Open today’s workout or a future training day.' :
        workout.is_rest_day ? 'I’d leave this rest day in place.' :
        started(workout) ? 'You’ve logged work here. I’ll keep those sets intact. We can adjust an unfinished exercise.' :
        workout.blocks.some(b=>/^(BENCHMARK|RETEST)\b/i.test(b.name)) ? 'I’d keep this benchmark intact. Tap “Swap days” to move it.' :
        injuries.length ? 'I see an active injury. I won’t replace this session automatically. Which movement is affected?' :
        'I can’t fit that session into the time, equipment and adjacent workouts available. I’d keep the plan or take today off.';
      return {content:why+' Nothing changed.',options:[]};
    }
    sessionReply=true;
    const best=candidates[0];
    const why=best.kind==='mobility' && !intent.kind ? 'I’d keep training light given your schedule. ' :
      best.kind==='modified' ? 'I kept your original movements and reduced the workload. ' : '';
    response={options:sessionOptions(ctx),message:why+'I’d choose '+best.title+' for '+dayLabel(workout.date)+'. Only this workout would change.'};
  } else {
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
  let options=await verify(response,!sessionReply && !request && !recovery && !modelDay && !proseDay);
  if (!options.length && (modelDay || proseDay) && !recovery && !request && workout && !injuryLanguage(requestText)) {
    // Never execute dates from model prose. Only offer freshly verified exchanges.
    request={source:workout.date};
    response=await dayOptions(ctx,request,cache);
    options=await verify(response,false);
  }

  if (!options.length) {
    if (request || recovery) {
      const why=response.options?.length ? 'I couldn’t verify those dates. Open today’s workout and tap “Swap days” to check again. Nothing moved.' : response.message;
      return {content:retryPrefix+why,options};
    }
    const invalid=modelDay || proseDay || response.actions?.length || response.options?.length ||
      /i.ve (added|changed|swapped|adjusted)|done mate/i.test(response.message);
    return {content:invalid ? 'Nothing changed. I couldn’t verify that edit. For a day swap, tap “Swap days.” For an exercise, tell me its name.' : response.message,options};
  }

  // An alternative to a blocked date pair must be explicitly selected.
  const requireSelection=!!request?.target && options[0].actions[0].date2!==request.target;
  const context={workout,program:ctx.program,requireSelection,offerRest:ctx.offerRest,moveTarget:ctx.moveTarget,swapTargets:Object.fromEntries(days),loadTarget:ctx.loadTarget,today,alternatives,allowedIds,weightCaps,
    availableWods:availableWods.map(({id,name})=>({id,name})),injuries:injuries.map(({id})=>({id})),
    fullPlanContext:fullPlanContext.filter(d=>d.date>=today).map(({date,is_completed,title})=>({date,is_completed,title}))};
  const reason=request || recovery || sessionReply ? response.message
    : loads.length ? 'I’d try the lower weight for one session first.'
    : days.size ? 'Each swap shows both days after the change.'
    : (response.local ? 'Offline options for ' : 'Choose a change for ')+(workout?.date || today)+'.';
  const instruction=ctx.offerRest || sessionReply ? 'Tap a choice or say “you decide.”'
    : singleVerifiedSwap({options,context})
    ? 'Reply “yes” to swap just these two days, or “no” to keep your plan.'
    : days.size ? 'Tap a choice, reply with its number, or say “you decide.”' : 'Tap a choice or reply with its number.';
  return {content:retryPrefix+reason+' Nothing saved yet. '+instruction,options,context};
}
