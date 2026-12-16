import { firstPreviewDay } from '../core/planAccess';
import useSubscriptionStore from './useSubscriptionStore';
import {moveUnstartedPlan} from '../core/movePlan';
import { localDay, addDays } from '../core/planDates';
import { create } from 'zustand';
import AsyncStorage from '../data/accountStorage';
import {
  getWorkoutForDate,
  getPlanOverview,
  completeExercise as dbCompleteExercise,
  uncompleteExercise as dbUncompleteExercise,
  updateExerciseLog as dbUpdateExerciseLog,
  saveAmrapRounds as dbSaveAmrapRounds,
  completeDay as dbCompleteDay,
  swapExercise as dbSwapExercise,
  adjustFutureWeights as dbAdjustFutureWeights,
  getDatabase,
} from '../data/database';
import { generateAIPlan } from '../core/aiPlanGenerator';

const paid=()=>useSubscriptionStore.getState().canUse('planGeneration');
async function rememberPreview(start,existing=false) {
  const saved=await AsyncStorage.getItem('planPreviewStart');
  // Give upgrades from earlier betas a preview beginning on the current day.
  const first=existing && !saved && start<localDay()?localDay():start;
  const date=saved && existing?saved:firstPreviewDay(saved,first);
  if (date && saved!==date) await AsyncStorage.setItem('planPreviewStart',date);
  return date;
}

const useWorkoutStore = create((set, get) => ({
  // Plan metadata
  currentPlanId: null,
  planStartDate: null,
  previewStart:null,
  planEndDate: null,
  planPhases: [],
  totalWeeks: 0,

  // Today's view
  todayWorkout: null,
  selectedDate: localDay(),
  lastAdjustment: null, // { exerciseName, newWeight, count } — for success toast
  pendingAdjustment: null, // { exerciseName, exerciseId, prescribed, actual, ratio, direction, pctDiff } — for user prompt
  pendingHeavy: null, // { exerciseName, exerciseId, prescribed, actual, pctDiff } — nudge to Coach Charlie, no auto-cascade
  pendingCoachMessage: null, // pre-filled message for Coach Charlie, auto-sent when chat opens
  adjustedExercises: {}, // { exerciseId: true } — already adjusted this session
  dismissedExercises: {}, // { exerciseId: true } — user said "keep as is"
  lastAdjustmentRatio: {}, // { exerciseId: ratio } — track what we last adjusted to
  _lastCheckedWeights: {}, // { planExerciseId: weight } — prevent duplicate checks on same weight

  // Plan overview
  planDays: [],

  // UI state
  expandedBlocks: {},
  isGenerating: false,
  isLoading: false,

  // ─── Actions ────────────────────────────────────────────

  loadPlanMeta: async () => {
    try {
      const db = await getDatabase();
      const activation = await db.getFirstAsync('SELECT * FROM plan_activation WHERE id = 1');
      let meta = activation?.metadata || await AsyncStorage.getItem('planMeta');
      if (meta) {
        let parsed = JSON.parse(meta);
        const previewStart=await rememberPreview(parsed.startDate,true);
        if (paid() && parsed.ongoing && parsed.selections && !get().isGenerating) {
          const horizon = addDays(localDay(new Date(Date.now())),14);
          if (parsed.eventDate <= horizon) {
            set({isGenerating:true});
            try {
              const profile = JSON.parse(await AsyncStorage.getItem('userProfile') || activation.profile);
              while (paid() && parsed.eventDate <= horizon) {
                parsed = await generateAIPlan({...profile, planWeeks:0, hasRaceDate:false}, null, parsed);
                await AsyncStorage.setItem('planMeta', JSON.stringify(parsed));
              }
            } catch (e) { console.warn('Could not extend schedule', e.message); }
            finally { set({isGenerating:false}); }
          }
        }
        set({
          currentPlanId: parsed.planId,
          previewStart,
          planStartDate: parsed.startDate,
          planEndDate: parsed.eventDate,
          planPhases: parsed.phases,
          totalWeeks: parsed.totalWeeks,
        });
        return true;
      }
      return false;
    } catch (e) {
      console.error('Error loading plan meta:', e);
      return false;
    }
  },

  loadTodayWorkout: async () => {
    let { selectedDate, currentPlanId } = get();
    if (!currentPlanId) {
      await get().loadPlanMeta();
      currentPlanId = get().currentPlanId;
    }
    set({ isLoading: true });
    try {
      const workout = await getWorkoutForDate(selectedDate, currentPlanId);
      set({ todayWorkout: workout, isLoading: false });
    } catch (e) {
      console.error('Error loading workout:', e);
      set({ isLoading: false });
    }
  },

  loadWorkoutForDate: async (date) => {
    let { currentPlanId } = get();
    if (!currentPlanId) {
      await get().loadPlanMeta();
      currentPlanId = get().currentPlanId;
    }
    set({ selectedDate: date, isLoading: true, _lastCheckedWeights: {}, adjustedExercises: {}, dismissedExercises: {} });
    try {
      const workout = await getWorkoutForDate(date, currentPlanId);
      set({ todayWorkout: workout, isLoading: false });
    } catch (e) {
      console.error('Error loading workout:', e);
      set({ isLoading: false });
    }
  },

  loadPlanOverview: async () => {
    const { currentPlanId } = get();
    if (!currentPlanId) return;
    try {
      const days = await getPlanOverview(currentPlanId);
      set({ planDays: days });
    } catch (e) {
      console.error('Error loading plan overview:', e);
    }
  },

  toggleBlock: (blockIndex) => {
    set(state => ({
      expandedBlocks: {
        ...state.expandedBlocks,
        [blockIndex]: !state.expandedBlocks[blockIndex],
      },
    }));
  },

  toggleExercise: async (planExerciseId, isCurrentlyCompleted) => {
    // Optimistic update — toggle in state immediately, no full reload
    set(state => {
      const workout = state.todayWorkout;
      if (!workout?.blocks) return state;
      const updatedBlocks = workout.blocks.map(block => ({
        ...block,
        exercises: (block.exercises || []).map(ex =>
          ex.id === planExerciseId ? { ...ex, is_completed: isCurrentlyCompleted ? 0 : 1 } : ex
        ),
      }));
      return { todayWorkout: { ...workout, blocks: updatedBlocks } };
    });

    // Persist to DB in background
    try {
      if (isCurrentlyCompleted) {
        await dbUncompleteExercise(planExerciseId);
      } else {
        // Use already-entered actual weight if available, otherwise fall back to prescribed
        // so every completed exercise shows up in PRs and history
        const workout = get().todayWorkout;
        let actualWeight = null;
        let actualReps = null;
        if (workout?.blocks) {
          for (const block of workout.blocks) {
            const ex = (block.exercises || []).find(e => e.id === planExerciseId);
            if (ex) {
              const isBW = /^(BW|bodyweight|assisted|band)/i.test(String(ex.weight || ''));
              actualWeight = ex.actual_weight || (!isBW ? ex.weight : null);
              actualReps = ex.actual_reps || null;
              break;
            }
          }
        }
        await dbCompleteExercise(planExerciseId, actualWeight, actualReps);
      }
    } catch (e) {
      console.error('Error toggling exercise:', e);
      await get().loadTodayWorkout(); // Revert on failure
    }
  },

  updateExerciseLog: async (planExerciseId, actualReps, actualWeight, notes) => {
    try {
      await dbUpdateExerciseLog(planExerciseId, actualReps, actualWeight, notes);

      // Sync to Zustand state so toggleExercise reads the correct actual values
      set(state => {
        const workout = state.todayWorkout;
        if (!workout?.blocks) return state;
        return {
          todayWorkout: {
            ...workout,
            blocks: workout.blocks.map(block => ({
              ...block,
              exercises: (block.exercises || []).map(ex =>
                ex.id === planExerciseId
                  ? { ...ex, actual_weight: actualWeight ?? ex.actual_weight, actual_reps: actualReps ?? ex.actual_reps }
                  : ex
              ),
            })),
          },
        };
      });

      if (!paid()) return;
      // Autoregulation: detect significant weight difference and prompt user
      // Rules:
      // - Only check when weight actually changed (not on reps-only updates)
      // - Don't ask if user dismissed this exercise ("keep as is")
      // - Don't ask if already adjusted, UNLESS new weight is even higher
      const lastCheckedWeight = get()._lastCheckedWeights?.[planExerciseId];
      const weightChanged = actualWeight && String(actualWeight).trim() && String(actualWeight) !== String(lastCheckedWeight);
      if (weightChanged) {
        set({ _lastCheckedWeights: { ...get()._lastCheckedWeights, [planExerciseId]: actualWeight } });
        const workout = get().todayWorkout;
        const { dismissedExercises, adjustedExercises } = get();
        if (workout?.blocks) {
          for (const block of workout.blocks) {
            const exercise = (block.exercises || []).find(e => e.id === planExerciseId);
            if (exercise) {
              const exId = exercise.exercise_id;
              // User said "keep as is" — never ask again this session
              if (dismissedExercises[exId]) break;

              // Skip autoregulation for bodyweight exercises (weight = "BW", "Assisted", etc.)
              const weightStr = String(exercise.weight || '').trim();
              const isBW = !weightStr || /^(BW|bodyweight|assisted|band)/i.test(weightStr);
              if (isBW) break;

              const prescribed = parseFloat(exercise.weight);
              const actual = parseFloat(actualWeight);
              console.log(`[Autoregulation] ${exId}: prescribed=${prescribed}, actual=${actual}, diff=${prescribed > 0 ? Math.round(((actual-prescribed)/prescribed)*100) : '?'}%`);
              if (!isNaN(prescribed) && !isNaN(actual) && prescribed > 0 && actual > 0) {
                const diff = (actual - prescribed) / prescribed;

                if (diff > 0.10) {
                  // Upward — user beat the prescription. Safe to cascade up.
                  if (adjustedExercises[exId]) {
                    const lastRatio = get().lastAdjustmentRatio?.[exId] || 1;
                    const newRatio = actual / prescribed;
                    if (newRatio <= lastRatio) break;
                  }
                  const ratio = actual / prescribed;
                  set({
                    pendingAdjustment: {
                      exerciseName: exercise.name,
                      exerciseId: exId,
                      prescribed: `${prescribed} lb`,
                      actual: `${Math.round(actual / 5) * 5} lb`,
                      ratio,
                      direction: 'higher',
                      pctDiff: Math.round(diff * 100),
                    },
                  });
                } else if (diff < -0.10) {
                  // Downward — user lifted less than prescribed. Don't auto-cascade.
                  // Show a nudge so they can tell Coach Charlie to adjust the program.
                  set({
                    pendingHeavy: {
                      exerciseName: exercise.name,
                      exerciseId: exId,
                      prescribed: `${prescribed} lb`,
                      actual: `${Math.round(actual / 5) * 5} lb`,
                      pctDiff: Math.abs(Math.round(diff * 100)),
                    },
                  });
                }
              }
              break;
            }
          }
        }
      }
    } catch (e) {
      console.error('Error updating exercise log:', e);
    }
  },

  confirmAdjustment: async () => {
    if (!paid()) return set({pendingAdjustment:null});
    const pending = get().pendingAdjustment;
    if (!pending) return;
    try {
      const adjusted = await dbAdjustFutureWeights(pending.exerciseId, pending.ratio);
      set({
        pendingAdjustment: null,
        adjustedExercises: { ...get().adjustedExercises, [pending.exerciseId]: true },
        lastAdjustmentRatio: { ...get().lastAdjustmentRatio, [pending.exerciseId]: pending.ratio },
        lastAdjustment: { exerciseName: pending.exerciseName, newWeight: pending.actual, count: adjusted },
      });
      setTimeout(() => set({ lastAdjustment: null }), 4000);
    } catch (e) {
      console.error('Error adjusting future weights:', e);
      set({ pendingAdjustment: null });
    }
  },

  dismissAdjustment: () => {
    const pending = get().pendingAdjustment;
    if (pending) {
      set({ pendingAdjustment: null, dismissedExercises: { ...get().dismissedExercises, [pending.exerciseId]: true } });
    } else {
      set({ pendingAdjustment: null });
    }
  },

  dismissHeavy: () => {
    const pending = get().pendingHeavy;
    if (pending) {
      set({ pendingHeavy: null, dismissedExercises: { ...get().dismissedExercises, [pending.exerciseId]: true } });
    } else {
      set({ pendingHeavy: null });
    }
  },

  tellCharlieHeavy: () => {
    const pending = get().pendingHeavy;
    if (pending) {
      set({
        pendingHeavy: null,
        dismissedExercises: { ...get().dismissedExercises, [pending.exerciseId]: true },
        pendingCoachMessage: `${pending.exerciseName} feels too heavy at ${pending.prescribed}. I could only do it at ${pending.actual}. Can you adjust my program so future weeks use a weight I can actually work with?`,
      });
    }
  },

  requestActiveRecovery: () => {
    const day=get().todayWorkout;
    if (day?.is_rest_day && !day.is_completed && day.date>=localDay()) {
      set({pendingCoachMessage:{kind:'mobility',dayId:day.id}});
    }
  },
  clearPendingCoachMessage: () => set({ pendingCoachMessage: null }),

  saveAmrapRounds: async (planBlockId, rounds, elapsed = null) => {
    try {
      await dbSaveAmrapRounds(planBlockId, rounds, elapsed);
    } catch (e) {
      console.error('Error saving AMRAP rounds:', e);
    }
  },

  completeExercise: async (planExerciseId, actualWeight, actualReps) => {
    try {
      await dbCompleteExercise(planExerciseId, actualWeight, actualReps);
      await get().loadTodayWorkout(); // refresh
    } catch (e) {
      console.error('Error completing exercise:', e);
    }
  },

  completeDay: async (planDayId) => {
    try {
      await dbCompleteDay(planDayId);
      await get().loadTodayWorkout();
      await get().loadPlanOverview();
    } catch (e) {
      console.error('Error completing day:', e);
    }
  },

  swapExercise: async (planExerciseId, newExerciseId, oldExerciseId) => {
    try {
      await dbSwapExercise(planExerciseId, newExerciseId, oldExerciseId);
      await get().loadTodayWorkout(); // refresh
    } catch (e) {
      console.error('Error swapping exercise:', e);
    }
  },

  startPlanToday: async () => {
    const {currentPlanId,planStartDate,isGenerating}=get();
    if (isGenerating || !currentPlanId) return;
    set({isGenerating:true});
    try {
      const meta=await moveUnstartedPlan(currentPlanId,planStartDate,localDay());
      const previewStart=await rememberPreview(meta.startDate);
      set({previewStart,planStartDate:meta.startDate,planEndDate:meta.eventDate,planPhases:meta.phases,selectedDate:meta.startDate});
      try {
        const raw=await AsyncStorage.getItem('userProfile');
        const updates=[['planMeta',JSON.stringify(meta)]];
        if(raw) updates.push(['userProfile',JSON.stringify({...JSON.parse(raw),planStartDate:meta.startDate})]);
        await AsyncStorage.multiSet(updates);
      } catch { console.warn('Plan moved. Using SQLite metadata.'); }
      await get().loadTodayWorkout();
      await get().loadPlanOverview();
    } finally { set({isGenerating:false}); }
  },

  generateNewPlan: async (userProfile, onStatus) => {
    if (get().isGenerating) throw new Error("Already generating a plan.");
    set({ isGenerating: true });
    try {
      if (!paid()) {
        const first=await AsyncStorage.getItem('planPreviewStart');
        if(first && (userProfile.planStartDate||localDay())>=addDays(first,7))
          throw Error('Your seven-day preview is complete. Choose Pro or Elite to generate a new plan.');
      }
      if (onStatus) onStatus('Checking your equipment and schedule...');
      const result = await generateAIPlan(userProfile, onStatus, null, get().currentPlanId);
      const previewStart=await rememberPreview(result.startDate);
      await AsyncStorage.multiSet([['planMeta', JSON.stringify(result)], ['userProfile', JSON.stringify(userProfile)], ['onboardingComplete', 'true']]);

      set({
        currentPlanId: result.planId,
        previewStart,
        planStartDate: result.startDate,
        planEndDate: result.eventDate,
        planPhases: result.phases,
        totalWeeks: result.totalWeeks,
        selectedDate: result.startDate,
      });

      // Load the first day's workout
      await get().loadTodayWorkout();
      await get().loadPlanOverview();

      return result;
    } catch (e) {
      console.error('Error generating plan:', e);
      throw e;
    } finally {
      set({ isGenerating: false });
    }
  },

  resetStore: () => {
    set({
      currentPlanId: null,
      planStartDate: null,
      planEndDate: null,
      planPhases: [],
      totalWeeks: 0,
      todayWorkout: null,
      selectedDate: localDay(),
      planDays: [],
      expandedBlocks: {},
      isGenerating: false,
      isLoading: false,
    });
  },
}));

export default useWorkoutStore;
