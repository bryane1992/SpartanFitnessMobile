import {coachChoices} from './coachHarness';
import {affirmative, injuryLanguage, loadChoices, singleVerifiedSwap, soreness, started} from './coachFollowup';
import {dayLabel, dayOptions, dayRequest, inspectSwap, recoveryChoices} from './daySwaps';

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

function recoveryMessage(ctx,choices) {
  const day=ctx.workout;
  if (!day || day.date<ctx.today) return 'Open today’s workout or an upcoming day to check swaps. Nothing changed.';
  if (day.is_rest_day) return dayLabel(day.date)+' is already a rest day. Nothing changed.';
  if (started(day)) return 'You’ve logged work on '+dayLabel(day.date)+'. I can’t move a started session. Your log is intact. Which remaining exercise should we change?';
  if (!choices.length) return 'I couldn’t find an unstarted rest day or suitable workout in the next seven days that avoids back-to-back muscle groups. Nothing moved. Which exercise would you like to change instead?';
  return choices[0].rest ? 'I’d move your rest day forward. Each option shows both days after the swap.'
    : 'I found a session without lower-body work in its main blocks. Here’s where both workouts would go.';
}

// Prepare the same checked proposal for button taps, typed replies and restored chat.
// Never store an actionable exchange until both workouts and their neighbors are checked.
export async function prepareCoachReply(ctx,text,history,askModel) {
  const {workout,today,alternatives,allowedIds,weightCaps,availableWods=[],injuries=[],fullPlanContext=[]}=ctx;
  const last=history[history.length-1];
  const oldOffer=(affirmative(text) || /^(?:you decide|your call|you pick|do what you think is best(?: coach)?)[.!]*$/i.test(text.trim())) && last?.role==='assistant' && !last.options?.length &&
    mentionsExchange(last.content) && !/^(Saved|Undone|Restored) ·/.test(last.content);
  const recentUser=history.slice(-6).reverse().filter(m=>m.role==='user' && !affirmative(m.content));
  const requestText=oldOffer && recentUser.length ? recentUser[0].content : text;
  const cache=new Map();
  let request=dayRequest(requestText,ctx);
  const recovery=soreness(requestText) && !/\b(?:swap|switch|replace|skip|remove|change|adjust)\b.{0,40}\b(?:exercise|sets?|reps?|weight)\b/i.test(requestText);
  const retryPrefix=oldOffer ? 'That suggestion didn’t have a confirmed swap. I checked your schedule again. ' : '';
  if (oldOffer && !recovery && !request && workout && !injuryLanguage(requestText)) request={source:workout.date};

  let response;
  if (recovery) {
    // A follow-up about legs must not discard an upper-body concern in this exchange.
    const earlier=recentUser.find(m=>m.content!==requestText && soreness(m.content));
    const constraints=earlier ? requestText+' '+earlier.content : requestText;
    const choices=await recoveryChoices(ctx,constraints,cache);
    ctx.recoveryDates=choices.map(o=>o.action.date2);
    response={options:choices,message:recoveryMessage(ctx,choices)};
  } else if (request) {
    response=await dayOptions(ctx,request,cache);
    if (request.target && response.options[0]?.action?.date2===request.target) {
      // A specific exchange needs just one yes/no decision.
      response.options=response.options.slice(0,1);
    }
  } else if (oldOffer) {
    return {content:'There was no confirmed swap to apply. Your schedule is unchanged.',options:[]};
  } else {
    response=await askModel();
  }

  const modelDay=[...(response.actions||[]),...(response.options||[]).flatMap(o=>o?.actions || [o?.action])].some(a=>a?.type==='swapDay');
  const proseDay=mentionsExchange(response.message);
  const loads=!request && !recovery && !modelDay && !proseDay && workout && !response.local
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
  let options=await verify(response,!request && !recovery && !modelDay && !proseDay);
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
  const context={workout,requireSelection,swapTargets:Object.fromEntries(days),loadTarget:ctx.loadTarget,today,alternatives,allowedIds,weightCaps,
    availableWods:availableWods.map(({id,name})=>({id,name})),injuries:injuries.map(({id})=>({id})),
    fullPlanContext:fullPlanContext.filter(d=>d.date>=today).map(({date,is_completed,title})=>({date,is_completed,title}))};
  const reason=request || recovery ? response.message
    : loads.length ? 'I’d try the lower weight for one session first.'
    : days.size ? 'Each swap shows both days after the change.'
    : (response.local ? 'Offline options for ' : 'Choose a change for ')+(workout?.date || today)+'.';
  const instruction=singleVerifiedSwap({options,context})
    ? 'Reply “yes” to swap just these two days, or “no” to keep your plan.'
    : days.size ? 'Tap a choice, reply with its number, or say “you decide.”' : 'Tap a choice or reply with its number.';
  return {content:retryPrefix+reason+' Nothing saved yet. '+instruction,options,context};
}
