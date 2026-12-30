import {localDay, prettyDay} from './planDates';
import {getWorkoutForDate} from '../data/database';

// The Workout tab can be browsing any date, including dates outside the plan.
// Only an explicit day selection or the rest-day button overrides local today.
export function coachFocus(store,route,restDay=null,today=localDay()) {
  const viewed=store.todayWorkout;
  const valid=viewed && viewed.plan_id===store.currentPlanId && viewed.date===store.selectedDate;
  if (restDay && (!valid || viewed.id!==restDay.dayId || !viewed.is_rest_day || viewed.date<today)) return null;
  const other=(route==='Workout' || restDay) && valid && viewed.date!==today ? viewed.date : null;
  return {today,date:restDay ? viewed.date : today,other};
}

export const coachThread=(planId,date)=>['coach',planId || 'none',date].join('-');

export async function readCoachDay(planId,date) {
  // The database's general date lookup can return a row from another plan
  // when no ID is given. Never use that fallback for chat.
  if (!planId || !date) return null;
  const day=await getWorkoutForDate(date,planId);
  if (day && (day.plan_id!==planId || day.date!==date)) throw Error('Schedule changed');
  return day;
}

function normalize(text) {
  return text.toLowerCase().replace(/[’']/g,'').replace(/[?!.,\s]+/g,' ').trim()
    .replace(/^(?:(?:hey |hi )?(?:coach |charlie )+|please )/,'')
    .replace(/^(?:can|could|would) you /,'').replace(/ (?:please|coach|charlie)$/,'');
}

// Keep these matches narrow. A qualifier (e.g. pain, limited equipment or
// only 15 minutes) needs the complete intent and safety checks.
export function directSessionRequest(text) {
  const query=normalize(text);
  if (/^(?:change|replace|switch|redo) (?:my |the |our )?(?:todays )?(?:workout|session)(?: (?:for )?today)?$/.test(query))
    return {intent:'session',kind:'any'};
  if (/^(?:(?:give me|make me|build me|build|create|i want|i need|can i get|can i have) )?(?:a |an )?(?:active )?recovery (?:workout|session|routine)(?: (?:for )?today)?$/.test(query))
    return {intent:'session',kind:'mobility'};
}

export function asksForWorkout(text) {
  const query=normalize(text);
  return /^(?:what(?:s| is)|show(?: me)?|tell me|read me|pull up) (?:my |the |our )?(?:todays )?(?:workout|work out|session|training|routine|schedule|wod|workout plan|plan)(?: (?:for )?today)?$/.test(query) ||
    /^(?:todays (?:workout|session|wod)|what (?:am i|are we) (?:doing|training|working on) today|what do (?:i|we) have(?: planned| scheduled)?(?: for)? today|(?:do i|do we) have a workout today|whats on (?:my |the )?schedule(?: for)? today)$/.test(query);
}

export function missingCoachDay(store,date,today) {
  if (!store.currentPlanId) return 'There’s no active plan. Create one in Settings to get started.';
  const when=date===today ? 'today' : 'on '+prettyDay(date);
  const info=store.planStartDate>date ? 'Your plan starts '+prettyDay(store.planStartDate)+'.' :
    store.planEndDate && store.planEndDate<date ? 'Your plan ended '+prettyDay(store.planEndDate)+'.' :
    'Check the calendar in Plan for upcoming sessions.';
  return 'No workout is scheduled '+when+'. '+info;
}

// Summarize saved prescriptions without sending a chat request or inferring an edit.
export function workoutBrief(day,today) {
  const when=day.date===today?'Today':prettyDay(day.date);
  if (day.is_rest_day) return when+' · Rest day\n\nNo exercises are scheduled. Tap “Recovery workout” to see gentle movement options.';
  const title=[when,day.focus==='mobility'?'Active recovery':null,day.title,day.is_completed?'Completed':null]
    .filter(Boolean).join(' · ');
  const blocks=day.blocks.map(block=>{
    const names=(block.exercises || []).map(ex=>ex.actual_reps==='SKIP' ? (ex.name || ex.exercise_id)+' (skipped)' : ex.name || ex.exercise_id).filter(Boolean);
    const heading=[block.name,block.is_amrap && block.time_cap].filter(Boolean).join(' · ');
    return [heading,names.join(', ')].filter(Boolean).join('\n');
  });
  return [title,...blocks].filter(Boolean).join('\n\n');
}
