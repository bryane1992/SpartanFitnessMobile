import { firstPreviewDay,recordedBlock } from '../core/planAccess';
import useSubscriptionStore from './useSubscriptionStore';
import {moveUnstartedPlan,pauseSchedule} from '../core/movePlan';
import { localDay, addDays } from '../core/planDates';
import { create } from 'zustand';
import AsyncStorage from '../data/accountStorage';
import {
  getWorkoutForDate,
  getPlanOverview,
  saveAmrapRounds as dbSaveAmrapRounds,
  completeDay as dbCompleteDay,
  swapExercise as dbSwapExercise,
  getDatabase,
} from '../data/database';
import { generateAIPlan } from '../core/aiPlanGenerator';
import { saveTrainingLog,finishLoggedSets,waitForTrainingLog } from '../data/adaptiveTraining';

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
  calendarDay:localDay(),
  lastAdjustment:null,
  pendingCoachMessage:null,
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

  refreshCalendarDay: async (today=localDay()) => {
    const {calendarDay,selectedDate,todayWorkout,isGenerating,currentPlanId}=get();
    if (calendarDay===today || !currentPlanId || isGenerating) return;
    const draft=todayWorkout && !todayWorkout.is_completed && todayWorkout.blocks?.some(recordedBlock);
    set({calendarDay:today});
    // Travel and midnight change the meaning of Today, never the dates of saved work.
    if (selectedDate===calendarDay && !draft) await get().loadWorkoutForDate(today);
  },

  loadWorkoutForDate: async (date) => {
    let { currentPlanId } = get();
    if (!currentPlanId) {
      await get().loadPlanMeta();
      currentPlanId = get().currentPlanId;
    }
    set({ selectedDate: date, isLoading: true, lastAdjustment:null });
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

  persistExercise: async (id,change) => {
    const planId=get().todayWorkout?.plan_id || get().currentPlanId;
    try {
      const expected=get().todayWorkout?.blocks.flatMap(b=>b.exercises).find(e=>e.id===id)?.exercise_id;
      const saved=await saveTrainingLog(id,{...change,expected:change.expected ?? expected,planId},paid());
      if (!saved) return;
      const {row,feedback}=saved;
      set(state=>{
        const workout=state.todayWorkout;
        if (!workout || workout.plan_id!==row.plan_id || workout.date!==row.date) return state;
        const fields={actual_weight:row.actual_weight,actual_reps:row.actual_reps,logged_sets:row.logged_sets,
          notes:row.notes,has_user_note:row.has_user_note,is_completed:row.is_completed};
        return {todayWorkout:{...workout,blocks:workout.blocks.map(b=>({...b,
          exercises:b.exercises.map(e=>e.id===id && e.exercise_id===row.exercise_id?{...e,...fields}:e)}))},
          lastAdjustment:feedback ? {...feedback,day:row.date} : null};
      });
      return saved;
    } catch {
      set({lastAdjustment:{day:get().todayWorkout?.date,name:'Log not saved',reason:'Please reopen the workout and try again.'}});
      return null;
    }
  },
  toggleExercise: (id,wasDone,expected)=>get().persistExercise(id,{done:!wasDone,expected}),
  saveSets: (id,sets,expected)=>get().persistExercise(id,{sets,expected}),
  saveNotes: (id,notes,expected)=>get().persistExercise(id,{notes,expected}),
  updateExerciseLog: (id,reps,weight,notes)=>get().persistExercise(id,{reps,weight,notes}),
  clearAdjustment: ()=>set({lastAdjustment:null}),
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

  completeExercise: (id,weight,reps)=>get().persistExercise(id,{done:true,weight,reps}),
  completeDay: async (planDayId) => {
    try {
      const planId=get().todayWorkout?.plan_id || get().currentPlanId;
      const feedback=await finishLoggedSets(planDayId,planId,paid());
      await dbCompleteDay(planDayId);
      await get().loadTodayWorkout();
      await get().loadPlanOverview();
      if (feedback.length && get().todayWorkout?.id===planDayId)
        set({lastAdjustment:{...feedback[0],day:get().todayWorkout.date}});
    } catch (e) {
      set({lastAdjustment:{day:get().todayWorkout?.date,name:'Workout not saved',reason:'Check your entries and try again.'}});
    }
  },

  swapExercise: async (planExerciseId, newExerciseId, oldExerciseId) => {
    try {
      const day=get().todayWorkout;
      await waitForTrainingLog();
      if (!day || day.id!==get().todayWorkout?.id || day.plan_id!==get().currentPlanId) return false;
      const swapped=await dbSwapExercise(planExerciseId,newExerciseId,oldExerciseId,day);
      await get().loadTodayWorkout();
      return !!swapped;
    } catch {
      return false;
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

  changeUpcoming: async (changes,from=localDay()) => {
    if (!paid()) throw Error('Full plan changes require Pro or Elite.');
    if (get().isGenerating) throw Error('A plan change is already in progress.');
    set({isGenerating:true});
    try {
      const id=get().currentPlanId;
      let result;
      if (changes.pauseWeeks!=null) {
        result=await pauseSchedule(id,from,changes.pauseWeeks);
      } else {
        const db=await getDatabase();
        const active=await db.getFirstAsync('SELECT profile FROM plan_activation WHERE id=1');
        const profile=JSON.parse(active.profile);
        if (changes.sessionDuration!=null) {
          if (![30,45,60,75,90].includes(changes.sessionDuration)) throw Error('Choose a session duration.');
          profile.sessionDuration=changes.sessionDuration;
        }
        if (Array.isArray(changes.equipment)) profile.equipment=changes.equipment;
        if (changes.returnWeeks!=null) {
          if (!Number.isInteger(changes.returnWeeks) || changes.returnWeeks<1 || changes.returnWeeks>6) throw Error('Choose one to six weeks off.');
          profile.returnWeeks=changes.returnWeeks;
          profile.returnDate=from;
        }
        const meta=await generateAIPlan(profile,null,null,id,from);
        result={profile,meta};
      }
      const {meta,profile}=result;
      await AsyncStorage.multiSet([['planMeta',JSON.stringify(meta)],['userProfile',JSON.stringify(profile)]]);
      set({planStartDate:meta.startDate,planEndDate:meta.eventDate,planPhases:meta.phases});
      await get().loadWorkoutForDate(get().selectedDate || localDay());
      await get().loadPlanOverview();
      return result;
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
      lastAdjustment:null,
      pendingCoachMessage:null,
      selectedDate: localDay(),
      calendarDay:localDay(),
      planDays: [],
      expandedBlocks: {},
      isGenerating: false,
      isLoading: false,
    });
  },
}));

export default useWorkoutStore;
