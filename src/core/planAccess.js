import {addDays} from './planDates';

// One calendar window per local account. Moving a future start earlier may
// move the window earlier, but regenerating a plan cannot extend it.
export function firstPreviewDay(saved,start) {
  if (!saved) return start;
  return start && start<saved ? start : saved;
}

export function inPreview(day,start) {
  return Boolean(day && start && day>=start && day<addDays(start,7));
}

export function recordedExercise(ex) {
  return !!(ex.is_completed || ex.actual_weight!=null || ex.actual_reps!=null || ex.logged_sets!=null || ex.has_user_note || ex.has_effort);
}

export function recordedBlock(block) {
  return !!(block.amrap_rounds || block.wod_elapsed || block.exercises?.some(recordedExercise));
}

export function planAccess(day,start,paid) {
  if (paid || inPreview(day?.date,start)) return 'open';
  if (day?.is_completed || day?.has_log || day?.blocks?.some(recordedBlock)) return 'history';
  return 'locked';
}
