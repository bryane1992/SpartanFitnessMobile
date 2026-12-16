import {planAccess,recordedExercise,recordedBlock} from '../core/planAccess';
import useSubscriptionStore from '../store/useSubscriptionStore';
import { workoutFocus } from '../core/phaseCalculator';
import { localDay, addDays } from '../core/planDates';
import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  TextInput,
  PanResponder, Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import useWorkoutStore from '../store/useWorkoutStore';
import { displayWeight, convertDistanceText, contentWidth } from '../utils/units';
import ExerciseSwapModal from './ExerciseSwapModal';
import ExerciseDetailModal from '../components/ExerciseDetailModal';
import { animatedGuides } from '../data/animatedGuides';
import { previousBenchmark } from '../data/database';
import WodTimer from '../components/WodTimer';

const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default function TodayWorkout({ navigation }) {
  const {
    todayWorkout: workout,
    selectedDate,
    isLoading,
    loadTodayWorkout,
    loadWorkoutForDate,
    toggleExercise,
    updateExerciseLog,
    saveAmrapRounds,
    completeDay,
    lastAdjustment,
    pendingAdjustment,
    confirmAdjustment,
    dismissAdjustment,
    pendingHeavy,
    dismissHeavy,
    tellCharlieHeavy,
    requestActiveRecovery,
    planStartDate, previewStart, startPlanToday, isGenerating,
  } = useWorkoutStore();

  const paid=useSubscriptionStore(s=>s.canUse('planGeneration'));
  const access=planAccess(workout,previewStart,paid);
  const blockRounds=useRef({});
  const [previousScore,setPreviousScore]=useState(null);
  const benchmark=workout?.blocks?.find(b=>/^(BENCHMARK|RETEST) · /.test(b.name));
  useEffect(()=>{
    let active=true;
    setPreviousScore(null);
    if (benchmark) previousBenchmark(workout,benchmark).then(score=>{
      if(active && score) setPreviousScore({id:benchmark.id,score});
    }).catch(()=>{});
    return ()=>{active=false;};
  },[benchmark,workout?.date]);
  const [expandedBlocks, setExpandedBlocks] = useState({});
  const [swapModal, setSwapModal] = useState(null);

  // Use refs so PanResponder always reads current values without stale closure
  const selectedDateRef = useRef(selectedDate);
  selectedDateRef.current = selectedDate;
  const loadWorkoutForDateRef = useRef(loadWorkoutForDate);
  loadWorkoutForDateRef.current = loadWorkoutForDate;

  const swipeResponder = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) =>
      Math.abs(g.dx) > Math.abs(g.dy) && Math.abs(g.dx) > 12,
    onPanResponderRelease: (_, g) => {
      const offset = g.dx < -40 ? 1 : g.dx > 40 ? -1 : 0;
      if (offset !== 0) {
        loadWorkoutForDateRef.current(addDays(selectedDateRef.current, offset));
      }
    },
  })).current;
  const [detailExerciseId, setDetailExerciseId] = useState(null);
  // Coach chat moved to global App.js — available on all screens
  const [repSuggestion, setRepSuggestion] = useState(null); // coach suggestion for rep drop-off

  useFocusEffect(
    useCallback(() => {
      loadTodayWorkout();
    }, [])
  );

  useEffect(() => {
    if (workout && Array.isArray(workout.blocks)) {
      const expanded = {};
      workout.blocks.forEach((_, i) => { expanded[i] = true; });
      setExpandedBlocks(expanded);
    }
  }, [workout?.id, workout?.blocks?.[0]?.id]);

  const toggleBlock = (idx) => {
    setExpandedBlocks(prev => ({ ...prev, [idx]: !prev[idx] }));
  };

  const goToDay = (offset) => {
    loadWorkoutForDate(addDays(selectedDate, offset));
  };

  const goToToday = () => {
    loadWorkoutForDate(localDay());
  };

  if (isLoading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#FF4136" />
          <Text style={styles.loadingText}>Loading workout...</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!workout) {
    const isTodaySelected = selectedDate === localDay();
    return (
      <SafeAreaView style={styles.container} {...swipeResponder.panHandlers}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => goToDay(-1)} style={styles.navArrow}>
            <Text style={styles.navArrowText}>{'\u25C0'}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={goToToday}>
            <Text style={styles.navDate}>{isTodaySelected ? 'TODAY' : selectedDate}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => goToDay(1)} style={styles.navArrow}>
            <Text style={styles.navArrowText}>{'\u25B6'}</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.centerContainer}>
          {(() => {
            const beforePlan = planStartDate && selectedDate < planStartDate;
            if (beforePlan) {
              const start = new Date(planStartDate + 'T12:00:00');
              const startStr = start.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
              return (
                <>
                  <Text style={styles.emptyTitle}>Plan Starts {startStr}</Text>
                  <Text style={styles.emptySub}>Preview the schedule or move this unstarted plan to today.</Text>
                  {isTodaySelected && (
                    <TouchableOpacity disabled={isGenerating} style={{padding:16}} onPress={()=>
                      Alert.alert('Start today?', 'Move this schedule without regenerating it. If today is a rest day, the next workout moves here for week one only.',[
                        {text:'Cancel',style:'cancel'},
                        {text:'Start today',onPress:()=>startPlanToday().catch(e=>Alert.alert('Plan unchanged',e.message))},
                      ])}>
                      <Text style={{color:'#ff746b',fontWeight:'800'}}>START TODAY</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity onPress={() => loadWorkoutForDate(planStartDate)} style={{ marginTop: 16, backgroundColor: '#FF4136', borderRadius: 8, paddingVertical: 10, paddingHorizontal: 20 }}>
                    <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13, letterSpacing: 1 }}>JUMP TO START</Text>
                  </TouchableOpacity>
                </>
              );
            }
            return (
              <>
                <Text style={styles.emptyTitle}>{isTodaySelected ? 'Rest Day' : 'No workout scheduled'}</Text>
                <Text style={styles.emptySub}>
                  {isTodaySelected
                    ? 'Recovery day. Use the arrows to browse your upcoming workouts.'
                    : 'Use the arrows to navigate to a training day.'}
                </Text>
              </>
            );
          })()}
        </View>
      </SafeAreaView>
    );
  }

  const isRestDay = !!workout.is_rest_day;
  const isRecovery = !isRestDay && workout.focus==='mobility';
  const isCompleted = !!workout.is_completed;
  const dateObj = new Date(selectedDate + 'T12:00:00');
  const dayLabel = DAY_LABELS[dateObj.getDay() === 0 ? 6 : dateObj.getDay() - 1];
  const isToday = selectedDate === localDay();

  const dayNavContent = (
    <View style={styles.dayNav}>
      <TouchableOpacity onPress={() => goToDay(-1)} style={styles.navArrow}>
        <Text style={styles.navArrowText}>{'<'}</Text>
      </TouchableOpacity>
      <TouchableOpacity onPress={goToToday}>
        <Text style={styles.navDate}>
          {isToday ? 'TODAY' : `${dayLabel} \u2022 ${selectedDate}`}
        </Text>
      </TouchableOpacity>
      <TouchableOpacity onPress={() => goToDay(1)} style={styles.navArrow}>
        <Text style={styles.navArrowText}>{'>'}</Text>
      </TouchableOpacity>
    </View>
  );

  if (access!=='open') {
    const history=access==='history';
    return (
      <SafeAreaView style={styles.container} {...swipeResponder.panHandlers}>
        {dayNavContent}
        <ScrollView contentContainerStyle={{padding:24,gap:14}}>
          <Text style={{color:'#ff675e',fontWeight:'800',letterSpacing:1.2}}>{history?'WORKOUT HISTORY':'GRITOS PRO'}</Text>
          <Text style={{color:'#fff',fontSize:26,fontWeight:'800'}}>{history?workout.title:'Continue your training plan'}</Text>
          {history && <>
            <Text style={{color:'#ccc'}}>{workout.is_completed?'Completed':'Partial workout'} · {workout.date}</Text>
            {(workout.blocks||[]).filter(recordedBlock).map(block=><View key={block.id} style={{gap:6}}>
              <Text style={{color:'#59DBC0',fontWeight:'700'}}>{block.name}</Text>
              {!!block.amrap_rounds && <Text style={{color:'#fff'}}>Rounds · {block.amrap_rounds}</Text>}
              {!!block.wod_elapsed && <Text style={{color:'#fff'}}>{block.wod_elapsed} seconds</Text>}
              {(block.exercises||[]).filter(recordedExercise).map(ex=><Text key={ex.id} style={{color:'#fff'}}>
                {[ex.name,ex.actual_reps && ex.actual_reps+' reps',ex.actual_weight && displayWeight(ex.actual_weight),ex.notes].filter(Boolean).join(' · ')}
              </Text>)}
            </View>)}
          </>}
          <Text style={{color:'#bbb',fontSize:16,lineHeight:24}}>
            {history?'Your logged work stays available on Free.':'Free includes your first seven plan days. Unlock future workouts, progression and recovery with Pro or Elite.'}
          </Text>
          <TouchableOpacity style={styles.recoveryButton} onPress={()=>navigation.navigate('Paywall',{featureName:'Full training plan'})}>
            <Text style={styles.recoveryButtonText}>View plans</Text>
          </TouchableOpacity>
          <TouchableOpacity style={{paddingVertical:12}} onPress={()=>navigation.navigate('Track')}>
            <Text style={{color:'#fff',fontSize:16}}>Log a workout for free</Text>
          </TouchableOpacity>
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (isRestDay) {
    return (
      <SafeAreaView style={styles.container} {...swipeResponder.panHandlers}>
        {dayNavContent}
        <View style={styles.centerContainer}>
          <Text style={styles.restTitle}>REST DAY</Text>
          <Text style={styles.restSub}>No workout scheduled</Text>
          {!isCompleted && selectedDate>=localDay() ? (
            <View style={{alignItems:'center'}}>
              <Text style={styles.restTip}>Want to move a little? Preview a 10-minute routine with Charlie.</Text>
              <TouchableOpacity accessibilityRole="button" style={styles.recoveryButton} onPress={requestActiveRecovery}>
                <Text style={styles.recoveryButtonText}>Choose active recovery</Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} {...swipeResponder.panHandlers}>
      <View style={styles.innerContainer}>
      {paid && pendingHeavy ? (
        <View style={[styles.adjustmentPrompt, { borderLeftColor: '#FF851B', borderLeftWidth: 3 }]}>
          <Text style={styles.adjustmentPromptTitle}>WEIGHT CHECK</Text>
          <Text style={styles.adjustmentPromptText}>
            {`Logged ${pendingHeavy.actual} on ${pendingHeavy.exerciseName} (prescribed ${pendingHeavy.prescribed}). If this weight is consistently too heavy, tell Coach Charlie to adjust your program.`}
          </Text>
          <View style={styles.adjustmentButtons}>
            <TouchableOpacity style={[styles.adjustmentBtnYes, { backgroundColor: '#FF851B' }]} onPress={tellCharlieHeavy}>
              <Text style={styles.adjustmentBtnYesText}>TELL CHARLIE</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.adjustmentBtnNo} onPress={dismissHeavy}>
              <Text style={styles.adjustmentBtnNoText}>DISMISS</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
      {paid && pendingAdjustment ? (
        <View style={styles.adjustmentPrompt}>
          <Text style={styles.adjustmentPromptTitle}>WEIGHT ADJUSTMENT</Text>
          <Text style={styles.adjustmentPromptText}>
            {`You logged ${pendingAdjustment.actual} on ${pendingAdjustment.exerciseName} (prescribed ${pendingAdjustment.prescribed}) — ${pendingAdjustment.pctDiff}% ${pendingAdjustment.direction}.`}
          </Text>
          <Text style={styles.adjustmentPromptSub}>Scale future workouts to match?</Text>
          <View style={styles.adjustmentButtons}>
            <TouchableOpacity style={styles.adjustmentBtnYes} onPress={confirmAdjustment}>
              <Text style={styles.adjustmentBtnYesText}>YES, ADJUST</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.adjustmentBtnNo} onPress={dismissAdjustment}>
              <Text style={styles.adjustmentBtnNoText}>KEEP AS-IS</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
      {paid && repSuggestion ? (
        <View style={styles.adjustmentPrompt}>
          <Text style={styles.adjustmentPromptTitle}>COACH SUGGESTION</Text>
          <Text style={styles.adjustmentPromptText}>{repSuggestion.message}</Text>
          <View style={styles.adjustmentButtons}>
            {repSuggestion.options.map((opt, i) => (
              <TouchableOpacity
                key={i}
                style={i === 0 ? styles.adjustmentBtnYes : styles.adjustmentBtnNo}
                onPress={async () => {
                  if (useSubscriptionStore.getState().isPro && opt.type === 'reduce_weight') {
                    const prescribed = parseFloat(repSuggestion.options.find(o => o.newWeight)?.newWeight);
                    const original = parseFloat(workout?.blocks?.flatMap(b => b.exercises || []).find(e => e.id === repSuggestion.planExerciseId)?.weight);
                    if (prescribed > 0 && original > 0) {
                      const { adjustFutureWeights } = require('../data/database');
                      await adjustFutureWeights(repSuggestion.exerciseId, prescribed / original);
                    }
                  }
                  setRepSuggestion(null);
                }}
              >
                <Text style={i === 0 ? styles.adjustmentBtnYesText : styles.adjustmentBtnNoText}>{opt.label}</Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity style={styles.adjustmentBtnNo} onPress={() => setRepSuggestion(null)}>
              <Text style={styles.adjustmentBtnNoText}>DISMISS</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
      {lastAdjustment ? (
        <View style={styles.adjustmentToast}>
          <Text style={styles.adjustmentText}>
            {`${lastAdjustment.exerciseName} scaled to ${lastAdjustment.newWeight} for ${lastAdjustment.count} future workout${lastAdjustment.count > 1 ? 's' : ''}`}
          </Text>
        </View>
      ) : null}
      <ScrollView showsVerticalScrollIndicator={false}>
        {dayNavContent}

        {/* Header */}
        <View style={[styles.header, { borderLeftColor: workout.color || '#FF4136' }]}>
          <Text style={[styles.phaseText,isRecovery && {color:'#59DBC0'}]}>{String(workoutFocus(workout))}</Text>
          <Text style={styles.titleText}>{String(workout.title || '')}</Text>
          {isRecovery ? (
            <Text style={styles.recoveryCue}>Two 30-second rounds per movement. Switch sides for the second round where needed. Rest 30 seconds after each round. Stay comfortable and stop if it hurts.</Text>
          ) : null}
          {isCompleted ? (
            <View style={styles.completedBadge}>
              <Text style={styles.completedBadgeText}>COMPLETED</Text>
            </View>
          ) : null}
        </View>

        {/* Workout Blocks */}
        {Array.isArray(workout.blocks) ? workout.blocks.map((block, blockIndex) => {
          const isOpen = !!expandedBlocks[blockIndex];
          const exercises = Array.isArray(block.exercises) ? block.exercises : [];
          const doneCount = exercises.filter(e => !!e.is_completed).length;
          const totalCount = exercises.length;
          const progress = totalCount > 0 ? (doneCount / totalCount) * 100 : 0;
          const blockColor = workout.color || '#FF4136';
          // Show TRACK RUN only on dedicated run blocks — not WODs/AMRAPs or warmups that incidentally include running
          const isWodBlock = !!block.is_amrap || /wod|amrap|emom|circuit/i.test(block.name || '');
          const isWarmupBlock = /warm.?up|movement.?prep|cool.?down/i.test(block.name || '');
          const runExercise = (!isWodBlock && !isWarmupBlock) ? exercises.find(ex =>
            /^(easy_run|interval_run|tempo_run|long_run|sprint_intervals|easy_jog)$/.test(ex.exercise_id || '')
          ) : null;
          const hasGps = !!block.has_gps || !!runExercise;
          const runTypeMap = { easy_run: 'EASY', interval_run: 'INTERVALS', tempo_run: 'TEMPO', long_run: 'LONG_RUN', sprint_intervals: 'INTERVALS', easy_jog: 'EASY' };
          const runType = runTypeMap[runExercise?.exercise_id] || 'EASY';
          const isAmrap = !!block.is_amrap;

          return (
            <View key={block.id || blockIndex} style={styles.block}>
              {/* Progress bar */}
              <View style={styles.blockProgress}>
                <View style={[styles.blockProgressFill, { width: `${progress}%`, backgroundColor: blockColor }]} />
              </View>

              {/* Block header */}
              <TouchableOpacity style={styles.blockHeader} onPress={() => toggleBlock(blockIndex)}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.blockName}>{String(block.name || '')}</Text>
                  <Text style={styles.blockType}>{
                    /amrap/i.test(block.type || '')
                      ? `AMRAP${block.time_cap ? ` ${block.time_cap}` : ''}`
                      : /emom/i.test(block.type || '')
                      ? `EMOM${block.time_cap ? ` ${block.time_cap}` : ''}`
                      : /for.?time/i.test(block.type || '')
                      ? `FOR TIME${block.time_cap ? ` • ${block.time_cap}` : ''}`
                      : `${block.type || ''}${block.time_cap ? ` • ${block.time_cap}` : ''}`
                  }</Text>
                </View>
                <View style={styles.blockRight}>
                  {hasGps ? (
                    <TouchableOpacity
                      style={styles.trackRunBtn}
                      onPress={() => navigation.navigate('GpsRunTracker', { date: selectedDate, runType })}
                    >
                      <Text style={styles.trackRunText}>TRACK RUN</Text>
                    </TouchableOpacity>
                  ) : null}
                  <Text style={styles.blockCount}>{`${doneCount}/${totalCount}`}</Text>
                  <Text style={styles.expandIcon}>{isOpen ? '\u25BC' : '\u25B6'}</Text>
                </View>
              </TouchableOpacity>

              {/* Exercises */}
              {isOpen ? (
                <View style={styles.exerciseList}>
                  {isAmrap && exercises[0]?.notes && /^(WOD · ENDURANCE|BENCHMARK|RETEST)/.test(block.name) ? (
                    <Text style={{color:'#E2E3EA',fontSize:14,lineHeight:20,marginVertical:8}}>{exercises[0].notes}</Text>
                  ) : null}
                  {exercises.map((exercise, exIndex) => (
                    <ExerciseRow
                      key={exercise.id || exIndex}
                      exercise={exercise}
                      recovery={isRecovery}
                      blockColor={blockColor}
                      onToggle={() => toggleExercise(exercise.id, !!exercise.is_completed)}
                      onLogChange={(field, value) => {
                        const reps = field === 'reps' ? value : (exercise.actual_reps || '');
                        const weight = field === 'weight' ? value : (exercise.actual_weight || '');
                        const notes = field === 'notes' ? value : (exercise.notes || '');
                        updateExerciseLog(exercise.id, reps, weight, notes);
                      }}
                      onLongPress={() => {
                        setSwapModal({
                          planExerciseId: exercise.id,
                          exerciseId: exercise.exercise_id,
                        });
                      }}
                      onNamePress={() => setDetailExerciseId(exercise.exercise_id)}
                      onRepDropOff={(data) => {
                        if (!paid) return;
                        const isCompound = /bench|squat|deadlift|row|press|clean|jerk|snatch/i.test(data.exerciseName);
                        const avgReps = Math.round(data.actualReps.reduce((a, b) => a + b, 0) / data.actualReps.length);
                        const weightNum = parseFloat(data.weight) || 0;
                        const reducedWeight = `${Math.round((weightNum * 0.9) / 5) * 5} lb`;
                        const reducedReps = Math.max(3, data.targetReps - 2);

                        if (isCompound) {
                          setRepSuggestion({
                            exerciseName: data.exerciseName,
                            exerciseId: data.exerciseId,
                            planExerciseId: data.planExerciseId,
                            message: `You hit ${data.actualReps.join('/')} on ${data.exerciseName} at ${data.weight} (target: ${data.targetSets}x${data.targetReps}).`,
                            options: [
                              { label: `Drop to ${data.targetSets}x${reducedReps} at ${data.weight}`, type: 'reduce_reps', newReps: reducedReps },
                              { label: `Reduce to ${reducedWeight}, keep ${data.targetSets}x${data.targetReps}`, type: 'reduce_weight', newWeight: reducedWeight },
                            ],
                          });
                        } else {
                          setRepSuggestion({
                            exerciseName: data.exerciseName,
                            exerciseId: data.exerciseId,
                            planExerciseId: data.planExerciseId,
                            message: `${data.actualReps.join('/')} on ${data.exerciseName} at ${data.weight} (target: ${data.targetSets}x${data.targetReps}). Looks a bit heavy.`,
                            options: [
                              { label: `Adjust to ${reducedWeight}`, type: 'reduce_weight', newWeight: reducedWeight },
                            ],
                          });
                        }
                      }}
                    />
                  ))}

                  {previousScore && previousScore.id===block.id ? (
                    <Text style={[styles.blockType,{color:'#01FF70',marginVertical:8}]}>
                      Previous attempt · {previousScore.score}
                    </Text>
                  ) : null}
                  {/* WOD Timer */}
                  {isAmrap ? (() => {
                    const blockType = /emom/i.test(block.name || '') || /emom/i.test(block.type || '') ? 'EMOM' : /amrap/i.test(block.type || '') ? 'AMRAP' : 'FOR TIME';
                    const isForTimeBlock = blockType === 'FOR TIME';
                    // Parse target rounds from scheme stored in time_cap (e.g. "10 rounds" → 10)
                    const roundsMatch = isForTimeBlock && (block.time_cap || '').match(/^(\d+)\s*rounds?/i);
                    const targetRounds = roundsMatch ? parseInt(roundsMatch[1]) : 0;
                    return (
                      <WodTimer
                        key={block.name+'-'+block.id}
                        stations={block.name==='WOD · ENDURANCE EMOM'?exercises.map(e=>e.name):null}
                        type={blockType}
                        timeCap={block.time_cap}
                        targetRounds={targetRounds}
                        onRoundsChange={(roundCount) => {
                          blockRounds.current[block.id]=String(roundCount);
                          saveAmrapRounds(block.id, `${roundCount}`);
                        }}
                        onComplete={({ elapsed, rounds: roundCount }) => {
                          blockRounds.current[block.id]=String(roundCount);
                          saveAmrapRounds(block.id, `${roundCount}`, elapsed);
                        }}
                      />
                    );
                  })() : null}

                  {/* Rounds and optional extra reps */}
                  {isAmrap && !/emom/i.test(block.type) ? (() => {
                    const isForTimeBlock = /for.?time/i.test(block.type || '');
                    const label = isForTimeBlock ? 'ROUNDS COMPLETED' : 'AMRAP ROUNDS';
                    return (
                      <View style={styles.amrapRow}>
                        <Text style={styles.amrapLabel}>{label}</Text>
                        <View style={styles.amrapInputs}>
                          <TextInput
                            style={styles.amrapInput}
                            placeholder="Rounds"
                            placeholderTextColor="rgba(1,255,112,0.3)"
                            keyboardType="numeric"
                            defaultValue={block.amrap_rounds ? String(block.amrap_rounds).split('+')[0] : ''}
                            onEndEditing={(e) => {
                              const existing = blockRounds.current[block.id] ?? String(block.amrap_rounds || '');
                              const reps = existing.includes('+') ? existing.split('+')[1] : '';
                              const value=e.nativeEvent.text+(reps?'+'+reps:'');
                              blockRounds.current[block.id]=value;
                              saveAmrapRounds(block.id,value);
                            }}
                          />
                          {!isForTimeBlock ? (
                            <>
                              <Text style={styles.amrapPlus}>+</Text>
                              <TextInput
                                style={styles.amrapInput}
                                placeholder="Reps"
                                placeholderTextColor="rgba(1,255,112,0.3)"
                                keyboardType="numeric"
                                defaultValue={block.amrap_rounds && String(block.amrap_rounds).includes('+') ? String(block.amrap_rounds).split('+')[1] : ''}
                                onEndEditing={(e) => {
                                  const existing = blockRounds.current[block.id] ?? String(block.amrap_rounds || '');
                                  const rounds = existing.includes('+') ? existing.split('+')[0] : existing;
                                  const value=(rounds||'0')+(e.nativeEvent.text?'+'+e.nativeEvent.text:'');
                                  blockRounds.current[block.id]=value;
                                  saveAmrapRounds(block.id,value);
                                }}
                              />
                            </>
                          ) : null}
                        </View>
                      </View>
                    );
                  })() : null}
                </View>
              ) : null}
            </View>
          );
        }) : null}

        {/* Complete Day Button */}
        {!isCompleted && Array.isArray(workout.blocks) && workout.blocks.length > 0 ? (
          <TouchableOpacity style={styles.completeDayButton} onPress={() => completeDay(workout.id)}>
            <Text style={styles.completeDayText}>COMPLETE WORKOUT</Text>
          </TouchableOpacity>
        ) : null}

        <View style={styles.footer}>
          <Text style={styles.footerText}>Long press exercise to swap</Text>
        </View>
      </ScrollView>

      {swapModal ? (
        <ExerciseSwapModal
          visible={true}
          exerciseId={swapModal.exerciseId}
          planExerciseId={swapModal.planExerciseId}
          onClose={() => setSwapModal(null)}
        />
      ) : null}

      <ExerciseDetailModal
        visible={!!detailExerciseId}
        exerciseId={detailExerciseId}
        onClose={() => setDetailExerciseId(null)}
      />

      {/* AI Coach button moved to global App.js — available on all screens */}
      </View>
    </SafeAreaView>
  );
}

// ═══════════════════════════════════════════════════════════════
// Exercise Row Component with logging
// ═══════════════════════════════════════════════════════════════

function ExerciseRow({ exercise, recovery, blockColor, onToggle, onLogChange, onLongPress, onNamePress, onRepDropOff }) {
  const isDone = !!exercise.is_completed;
  const [isExpanded, setIsExpanded] = useState(false);
  const rawName = String(exercise.name || 'Exercise');
  const name = rawName.includes('_')
    ? rawName.replace(/_/g, ' ').replace(/\b(db|kb|rdl|ohp)\b/gi, m => m.toUpperCase()).replace(/\b\w/g, c => c.toUpperCase())
    : rawName;
  const sets = convertDistanceText(String(exercise.sets || ''));
  const weight = exercise.weight ? convertDistanceText(displayWeight(exercise.weight)) : '';
  const rest = exercise.rest ? String(exercise.rest) : '';
  const swapped = exercise.swapped_from ? ' (swapped)' : '';

  // Cardio/run exercises display differently — no weight logging, show duration + effort
  const isCardio = exercise.category === 'cardio' || /^(easy_run|interval_run|tempo_run|long_run|sprint_intervals|easy_jog|strides)$/.test(exercise.exercise_id || '');

  // Parse target reps and sets from prescribed (e.g., "4x10" → 4 sets of 10)
  const targetReps = parseInt((sets.match(/x(\d+)/) || [])[1]) || 0;
  const targetSets = parseInt(sets) || 1;

  // Parse existing per-set data from actual_reps (e.g., "10,9,9,7")
  const existingReps = (exercise.actual_reps || '').split(',').map(r => r.trim()).filter(Boolean);
  const [setData, setSetData] = useState(() => {
    return Array.from({ length: Math.max(targetSets, 1) }, (_, i) => ({
      reps: existingReps[i] || '',
      weight: exercise.actual_weight || weight || '',
    }));
  });

  // Sync set data back to the exercise log as comma-separated values
  const syncToLog = (updatedSets) => {
    const repsStr = updatedSets.map(s => s.reps).filter(Boolean).join(',');
    // Use max weight across all sets so autoregulation triggers if any set is heavier
    const numericWeights = updatedSets.map(s => parseFloat(s.weight)).filter(v => !isNaN(v));
    const weightStr = numericWeights.length > 0 ? String(Math.max(...numericWeights)) : (updatedSets[0]?.weight || '');
    onLogChange('reps', repsStr);
    onLogChange('weight', weightStr);

    // Check for rep drop-off
    if (targetReps > 0 && onRepDropOff) {
      const repNums = updatedSets.map(s => parseInt(s.reps)).filter(r => !isNaN(r));
      // Only trigger after ALL sets are logged
      if (repNums.length >= targetSets) {
        const missedSets = repNums.filter(r => r < targetReps - 1).length;
        const lastSet = repNums[repNums.length - 1];
        const lastSetDrop = lastSet / targetReps;
        if (missedSets >= 2 || lastSetDrop < 0.75) {
          onRepDropOff({
            exerciseName: name, exerciseId: exercise.exercise_id,
            planExerciseId: exercise.id, targetReps, targetSets,
            actualReps: repNums, weight: exercise.weight,
          });
        }
      }
    }
  };

  const updateSet = (index, field, value) => {
    const updated = [...setData];
    updated[index] = { ...updated[index], [field]: value };
    setSetData(updated);
  };

  return (
    <View>
      <TouchableOpacity
        style={[
          styles.exerciseRow,
          { borderLeftColor: isDone ? 'rgba(255,255,255,0.08)' : blockColor },
          isDone ? styles.exerciseRowDone : null,
        ]}
        onPress={recovery ? onNamePress : () => setIsExpanded(!isExpanded)}
        onLongPress={recovery ? undefined : onLongPress}
      >
        {/* Checkbox — tap to complete */}
        <TouchableOpacity
          style={[styles.checkbox, isDone ? { backgroundColor: blockColor, borderColor: 'transparent' } : null]}
          onPress={onToggle}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          {isDone ? <Text style={styles.checkIcon}>{'\u2713'}</Text> : null}
        </TouchableOpacity>

        {/* Exercise info */}
        <View style={styles.exerciseContent}>
          <View style={styles.exerciseTopRow}>
            <Text
              style={[styles.exerciseName, isDone ? styles.exerciseNameDone : null]}
              numberOfLines={1}
            >{`${name}${swapped}`}</Text>
            {isCardio ? (
              <Text style={[styles.exerciseRx, { color: blockColor }, isDone ? styles.exerciseRxDone : null]}>
                {String(exercise.reps || sets)}
              </Text>
            ) : (
              <Text style={[styles.exerciseRx, { color: blockColor }, isDone ? styles.exerciseRxDone : null]}>{sets}</Text>
            )}
          </View>
          {recovery ? (
            <Text style={styles.exerciseLoad}>Easy movement · {rest} rest</Text>
          ) : isCardio ? (
            <Text style={styles.exerciseLoad}>{String(exercise.weight || 'Cardio')}</Text>
          ) : (
            <Text style={styles.exerciseLoad}>{rest ? `${weight} \u2014 ${rest}` : weight}</Text>
          )}
        </View>

        {/* Local catalog videos and imported exercises with remote media. */}
        {exercise.exercise_id && (animatedGuides[exercise.exercise_id] || exercise.gif_url || exercise.api_id) ? (
          <TouchableOpacity style={styles.demoBtn} onPress={onNamePress}
            accessibilityRole="button" accessibilityLabel={'Show demo for ' + name}
            hitSlop={{top: 10, bottom: 10, left: 4, right: 4}}>
            <Text style={styles.demoBtnText}>GIF</Text>
          </TouchableOpacity>
        ) : null}
      </TouchableOpacity>

      {/* Per-set rows — not shown for cardio/run exercises */}
      {isExpanded && !isCardio && !recovery ? (
        <View style={styles.setLogContainer}>
          {setData.map((s, i) => {
            const repNum = parseInt(s.reps);
            const hitTarget = !isNaN(repNum) && repNum >= targetReps;
            const missed = !isNaN(repNum) && repNum < targetReps - 1;
            return (
              <View key={i} style={styles.setRow}>
                <Text style={styles.setLabel}>{`SET ${i + 1}`}</Text>
                <TextInput
                  style={[styles.setInput, hitTarget && styles.setInputHit, missed && styles.setInputMiss]}
                  placeholder={`${targetReps}`}
                  placeholderTextColor="rgba(255,255,255,0.15)"
                  keyboardType="number-pad"
                  defaultValue={s.reps}
                  onEndEditing={(e) => {
                    updateSet(i, 'reps', e.nativeEvent.text);
                    // Sync after last set
                    const updated = [...setData];
                    updated[i] = { ...updated[i], reps: e.nativeEvent.text };
                    syncToLog(updated);
                  }}
                />
                <Text style={styles.setDivider}>@</Text>
                <TextInput
                  style={styles.setInput}
                  placeholder={weight.replace(' lb', '')}
                  placeholderTextColor="rgba(255,255,255,0.15)"
                  keyboardType="number-pad"
                  defaultValue={s.weight.replace(' lb', '')}
                  onEndEditing={(e) => {
                    updateSet(i, 'weight', e.nativeEvent.text);
                    const updated = [...setData];
                    updated[i] = { ...updated[i], weight: e.nativeEvent.text };
                    syncToLog(updated);
                  }}
                />
                <Text style={styles.setUnit}>lb</Text>
              </View>
            );
          })}
          {/* Notes row */}
          <TextInput
            style={styles.setNoteInput}
            placeholder="Notes..."
            placeholderTextColor="rgba(255,255,255,0.15)"
            defaultValue={String(exercise.notes || '')}
            onEndEditing={(e) => onLogChange('notes', e.nativeEvent.text)}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0A0A0A',
    alignItems: 'center',
  },
  innerContainer: {
    width: contentWidth(),
    flex: 1,
  },
  adjustmentPrompt: {
    backgroundColor: 'rgba(255,65,54,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,65,54,0.3)',
    marginHorizontal: 12,
    marginTop: 4,
    marginBottom: 2,
    borderRadius: 10,
    padding: 14,
  },
  adjustmentPromptTitle: {
    color: '#FF4136',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.5,
    marginBottom: 6,
  },
  adjustmentPromptText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
  },
  adjustmentPromptSub: {
    color: 'rgba(255,255,255,0.4)',
    fontSize: 11,
    marginTop: 4,
    fontFamily: 'monospace',
  },
  adjustmentButtons: {
    flexDirection: 'row',
    marginTop: 10,
    gap: 8,
  },
  adjustmentBtnYes: {
    flex: 1,
    backgroundColor: 'rgba(1,255,112,0.15)',
    borderWidth: 1,
    borderColor: 'rgba(1,255,112,0.3)',
    borderRadius: 6,
    paddingVertical: 10,
    alignItems: 'center',
  },
  adjustmentBtnYesText: {
    color: '#01FF70',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1,
  },
  adjustmentBtnNo: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    borderRadius: 6,
    paddingVertical: 10,
    alignItems: 'center',
  },
  adjustmentBtnNoText: {
    color: 'rgba(255,255,255,0.4)',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
  },
  // Per-set logging
  setLogContainer: {
    backgroundColor: 'rgba(255,255,255,0.02)',
    marginHorizontal: 12,
    marginTop: -2,
    marginBottom: 4,
    borderRadius: 0,
    borderBottomLeftRadius: 8,
    borderBottomRightRadius: 8,
    borderWidth: 1,
    borderTopWidth: 0,
    borderColor: 'rgba(255,255,255,0.05)',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  setRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 5,
  },
  setLabel: {
    color: 'rgba(255,255,255,0.25)',
    fontSize: 9,
    fontWeight: '700',
    fontFamily: 'monospace',
    letterSpacing: 1,
    width: 42,
  },
  setInput: {
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    borderRadius: 5,
    paddingVertical: 6,
    paddingHorizontal: 10,
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
    fontFamily: 'monospace',
    width: 55,
    textAlign: 'center',
  },
  setInputHit: {
    borderColor: 'rgba(1,255,112,0.3)',
  },
  setInputMiss: {
    borderColor: 'rgba(255,65,54,0.3)',
  },
  setDivider: {
    color: 'rgba(255,255,255,0.15)',
    fontSize: 12,
    marginHorizontal: 6,
  },
  setUnit: {
    color: 'rgba(255,255,255,0.2)',
    fontSize: 10,
    fontFamily: 'monospace',
    marginLeft: 4,
  },
  setNoteInput: {
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderRadius: 5,
    paddingVertical: 6,
    paddingHorizontal: 10,
    color: 'rgba(255,255,255,0.5)',
    fontSize: 11,
    fontFamily: 'monospace',
    marginTop: 4,
  },

  adjustmentToast: {
    backgroundColor: 'rgba(1,255,112,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(1,255,112,0.25)',
    marginHorizontal: 12,
    marginTop: 4,
    marginBottom: 2,
    borderRadius: 8,
    padding: 10,
  },
  adjustmentText: {
    color: '#01FF70',
    fontSize: 12,
    fontWeight: '700',
    fontFamily: 'monospace',
    textAlign: 'center',
    letterSpacing: 0.3,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
  },
  loadingText: {
    color: 'rgba(255,255,255,0.4)',
    fontSize: 13,
    fontFamily: 'monospace',
    marginTop: 12,
  },
  emptyTitle: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
  },
  emptySub: {
    color: 'rgba(255,255,255,0.3)',
    fontSize: 12,
    marginTop: 8,
    textAlign: 'center',
  },
  todayButton: {
    backgroundColor: '#FF4136',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 6,
    marginTop: 20,
  },
  todayButtonText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
    fontFamily: 'monospace',
  },
  // Day Nav
  dayNav: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 15,
    paddingVertical: 10,
    backgroundColor: 'rgba(255,255,255,0.02)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.05)',
  },
  navArrow: { padding: 8 },
  navArrowText: { color: 'rgba(255,255,255,0.4)', fontSize: 18, fontWeight: '300' },
  navDate: { color: '#fff', fontSize: 12, fontWeight: '600', letterSpacing: 1.5, fontFamily: 'monospace' },
  // Header
  header: {
    padding: 16,
    backgroundColor: 'rgba(255,255,255,0.02)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.05)',
    borderLeftWidth: 4,
  },
  phaseText: { color: 'rgba(255,255,255,0.3)', fontSize: 10, fontWeight: '600', letterSpacing: 1.2, fontFamily: 'monospace', textTransform: 'uppercase' },
  titleText: { color: '#fff', fontSize: 22, fontWeight: '800', letterSpacing: 0.5, marginTop: 4, textTransform: 'uppercase' },
  completedBadge: { backgroundColor: 'rgba(76,175,80,0.1)', borderWidth: 1, borderColor: 'rgba(76,175,80,0.2)', paddingVertical: 4, paddingHorizontal: 10, borderRadius: 4, marginTop: 8, alignSelf: 'flex-start' },
  completedBadgeText: { color: '#4CAF50', fontSize: 10, fontWeight: '700', letterSpacing: 1, fontFamily: 'monospace' },
  // Rest
  recoveryButton: {marginTop:18,paddingHorizontal:20,paddingVertical:14,backgroundColor:'#59DBC0',borderRadius:12},
  recoveryButtonText: {color:'#071D18',fontSize:15,fontWeight:'800'},
  recoveryCue: {marginTop:8,color:'#D1DAD8',fontSize:14,lineHeight:20},
  restTitle: { color: '#fff', fontSize: 24, fontWeight: '800', letterSpacing: 1 },
  restSub: { color: '#D0D0D0', fontSize: 15, marginTop: 6 },
  restTip: { color: '#A0A0A0', fontSize: 14, lineHeight: 20, marginTop: 18, maxWidth: 290, textAlign: 'center' },
  // Blocks
  block: {
    margin: 10,
    marginBottom: 8,
    backgroundColor: 'rgba(255,255,255,0.02)',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.05)',
    overflow: 'hidden',
  },
  blockProgress: { height: 2, backgroundColor: 'rgba(255,255,255,0.04)' },
  blockProgressFill: { height: '100%', borderRadius: 1 },
  blockHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 12 },
  blockName: { color: '#fff', fontSize: 14, fontWeight: '700', letterSpacing: 0.5 },
  blockType: { color: 'rgba(255,255,255,0.2)', fontSize: 9, marginTop: 2, letterSpacing: 1.1, textTransform: 'uppercase', fontFamily: 'monospace' },
  blockRight: { flexDirection: 'row', alignItems: 'center' },
  trackRunBtn: {
    backgroundColor: '#0074D9',
    borderWidth: 1,
    borderColor: '#fff',
    borderRadius: 5,
    paddingVertical: 6,
    paddingHorizontal: 10,
    marginRight: 10,
  },
  trackRunText: { color: '#fff', fontSize: 10, fontWeight: '700', fontFamily: 'monospace', letterSpacing: 0.5 },
  blockCount: { color: 'rgba(255,255,255,0.2)', fontSize: 10, fontFamily: 'monospace', marginRight: 8 },
  expandIcon: { color: 'rgba(255,255,255,0.2)', fontSize: 10 },
  // Exercises
  exerciseList: { paddingHorizontal: 12, paddingBottom: 10 },
  exerciseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
    marginBottom: 4,
    borderRadius: 7,
    borderLeftWidth: 3,
  },
  exerciseRowDone: { opacity: 0.45, backgroundColor: 'rgba(255,255,255,0.01)' },
  checkbox: {
    width: 19,
    height: 19,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  checkIcon: { color: '#000', fontSize: 11, fontWeight: '800' },
  coachFab: {
    position: 'absolute',
    bottom: 20,
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#FF4136',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 8,
    shadowColor: '#FF4136',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },
  coachFabText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: 1,
  },
  exerciseContent: { flex: 1, marginRight: 8 },
  demoBtn: {
    backgroundColor: 'rgba(255,65,54,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,65,54,0.25)',
    borderRadius: 5,
    paddingVertical: 4,
    paddingHorizontal: 8,
    alignSelf: 'center',
  },
  demoBtnText: {
    color: '#FF4136',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
    fontFamily: 'monospace',
  },
  exerciseTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  exerciseName: { color: '#fff', fontSize: 13, fontWeight: '500', letterSpacing: 0.4, textTransform: 'uppercase', flex: 1 },
  exerciseNameDone: { textDecorationLine: 'line-through', color: 'rgba(255,255,255,0.4)' },
  exerciseRx: { fontSize: 11, fontWeight: '600', fontFamily: 'monospace', marginLeft: 8 },
  exerciseRxDone: { opacity: 0.4 },
  exerciseLoad: { fontSize: 10, color: 'rgba(255,255,255,0.25)', marginTop: 2 },
  // Log inputs
  logRow: {
    flexDirection: 'row',
    paddingHorizontal: 41,
    paddingBottom: 6,
    paddingTop: 2,
  },
  logInput: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    borderRadius: 5,
    paddingVertical: 5,
    paddingHorizontal: 8,
    color: '#fff',
    fontFamily: 'monospace',
    fontSize: 11,
    marginRight: 5,
  },
  // AMRAP
  amrapRow: {
    padding: 10,
    marginTop: 4,
    backgroundColor: 'rgba(1,255,112,0.04)',
    borderRadius: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  amrapLabel: {
    color: '#01FF70',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    fontFamily: 'monospace',
  },
  amrapInputs: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  amrapInput: {
    width: 55,
    backgroundColor: 'rgba(1,255,112,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(1,255,112,0.2)',
    borderRadius: 5,
    paddingVertical: 5,
    paddingHorizontal: 8,
    color: '#01FF70',
    fontFamily: 'monospace',
    fontSize: 12,
    textAlign: 'center',
  },
  amrapPlus: {
    color: '#01FF70',
    fontSize: 14,
    fontWeight: '700',
    marginHorizontal: 6,
  },
  // Complete Day
  completeDayButton: { backgroundColor: '#FF4136', margin: 12, padding: 14, borderRadius: 8, alignItems: 'center' },
  completeDayText: { color: '#fff', fontSize: 13, fontWeight: '700', letterSpacing: 1.5, fontFamily: 'monospace' },
  footer: { padding: 16, alignItems: 'center' },
  footerText: { color: 'rgba(255,255,255,0.15)', fontSize: 10, fontFamily: 'monospace' },
});
