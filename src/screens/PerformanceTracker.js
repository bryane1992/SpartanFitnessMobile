import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import usePerformanceStore from '../store/usePerformanceStore';
import useSubscriptionStore from '../store/useSubscriptionStore';
import { displayLoggedWeight as loggedWeight, displayDistance, distanceUnit, isMetric } from '../utils/units';
import { bestPlanScore, getWorkoutLog } from '../data/database';

const PHASE_COLORS = {
  foundation: '#FF4136',
  build: '#FF851B',
  peak: '#FFDC00',
  'race prep': '#01FF70',
  race_prep: '#01FF70',
};

const RUN_TYPE_COLORS = {
  INTERVALS: '#FF4136',
  TEMPO: '#FF851B',
  FARTLEK: '#FFDC00',
  LONG_RUN: '#0074D9',
  EASY: '#01FF70',
  RACE_PACE: '#B10DC9',
};

// Format per-set reps for display: "10,9,9,7" → "10/9/9/7" with target comparison
function formatRepsDisplay(actualReps, prescribedSets) {
  if (!actualReps) return String(prescribedSets || '');
  const reps = String(actualReps);
  if (reps.includes(',')) {
    // Per-set data — show as slash-separated
    return reps.split(',').map(r => r.trim()).join('/');
  }
  return reps;
}

function formatTime(seconds) {
  if (!(seconds>0)) return '--:--';
  const total=Math.round(seconds);
  const h=Math.floor(total/3600);
  const m=Math.floor(total/60)%60;
  const s=String(total%60).padStart(2,'0');
  return h ? h+':'+String(m).padStart(2,'0')+':'+s : m+':'+s;
}

function formatPace(decimalPace) {
  return formatTime(decimalPace*60/(isMetric()?1.60934:1));
}

function historyRow(entry,i) {
  const target=/^(\d+)\s*x\s*(\d+)$/i.exec(entry.sets||'');
  const reps=String(entry.reps||'').split(',').filter(s=>/^\d+$/.test(s.trim())).map(Number);
  const hit=target && reps.length===Number(target[1]) && reps.every(n=>n>=Number(target[2]));
  const missed=target && reps.some(n=>n<Number(target[2]));
  const custom=entry.source==='custom';
  return (
    <View key={i} style={styles.historyRow}>
      <Text style={styles.historyDate}>{String(entry.date||'')}{custom?' *':''}</Text>
      <Text style={styles.historyWeight}>{loggedWeight(entry.weight || '--')}</Text>
      <Text style={[styles.historyReps,hit && {color:'#01FF70'},missed && {color:'#FF4136'}]}>
        {formatRepsDisplay(entry.reps,'--')}
      </Text>
      <Text style={styles.historyTarget}>{custom?'LOG':String(entry.sets||'')}</Text>
    </View>
  );
}

export default function PerformanceTracker() {
  const {
    completedWorkouts,
    totalWorkouts,
    completionRate,
    exercisesLogged,
    totalRuns,
    totalRunDistance,
    personalRecords,
    runHistory,
    biggestGains,
    weeklyProgress,
    weekOverWeekLifts,
    runProgression,
    wodProgression,
    wodStats,
    customSessions,
    weeklySummary,
    exerciseSearchResults,
    selectedExerciseId,
    selectedExerciseHistory,
    isLoading,
    isLoadingExercise,
    loadDashboard,
    searchExercises,
    loadExerciseHistory,
    clearExerciseHistory,
  } = usePerformanceStore();

  const canSeeAdvancedStats = useSubscriptionStore(s => s.canUse('advancedStats'));
  const presentPaywall = useSubscriptionStore(s => s.presentPaywall);

  const [searchQuery, setSearchQuery] = useState('');
  const [expandedSection, setExpandedSection] = useState(null);
  const [activeTab, setActiveTab] = useState('lifts');
  const [workoutLog, setWorkoutLog] = useState([]);

  // Reload stats every time the tab is focused
  useFocusEffect(
    useCallback(() => {
      loadDashboard();
      getWorkoutLog(30).then(setWorkoutLog).catch(() => {});
    }, [])
  );

  const handleSearch = useCallback((text) => {
    setSearchQuery(text);
    searchExercises(text);
  }, []);

  const handleExerciseTap = (exerciseId) => {
    if (selectedExerciseId === exerciseId) {
      clearExerciseHistory();
    } else {
      loadExerciseHistory(exerciseId);
    }
  };

  if (isLoading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#FF4136" />
          <Text style={styles.loadingText}>Loading stats...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView showsVerticalScrollIndicator={false}>
        {/* Header */}
        <View style={styles.header}>
          <Text style={styles.headerTitle}>STATS</Text>
          <Text style={styles.headerSub}>Your progression at a glance</Text>
        </View>

        {/* Quick Stats Row */}
        <View style={styles.statsGrid}>
          <MiniStat value={String(completedWorkouts + (weeklySummary?.customSessions || 0))} label="WORKOUTS" color="#FF4136" />
          <MiniStat value={displayDistance(totalRunDistance,1).split(' ')[0]} label={isMetric()?'KM':'MILES'} color="#0074D9" />
          <MiniStat value={String(wodStats.totalPlanWods + wodStats.totalLibraryWods)} label="WODs" color="#FF851B" />
          <MiniStat value={`${completionRate}%`} label="COMPLETE" color="#01FF70" />
        </View>

        {/* Weekly Summary */}
        {weeklySummary && (weeklySummary.planSessions > 0 || weeklySummary.customSessions > 0) ? (
          <View style={styles.weeklySummary}>
            <Text style={styles.weeklySummaryText}>
              {weeklySummary.planSessions} plan + {weeklySummary.customSessions} custom this week
              {weeklySummary.customCardioMinutes > 0 ? ` \u2022 ${weeklySummary.customCardioMinutes}min cardio` : ''}
            </Text>
          </View>
        ) : null}

        {/* Tab Selector */}
        <View style={styles.tabRow}>
          {['lifts', 'runs', 'wods', 'prs', 'log'].map(tab => (
            <TouchableOpacity
              key={tab}
              style={[styles.tab, activeTab === tab && styles.tabActive]}
              onPress={() => setActiveTab(tab)}
            >
              <Text style={[styles.tabText, activeTab === tab && styles.tabTextActive]}>
                {tab === 'lifts' ? 'LIFTS' : tab === 'runs' ? 'RUNS' : tab === 'wods' ? 'WODs' : tab === 'prs' ? 'PRs' : 'LOG'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Pro gate banner — shown for free users above all tabs */}
        {!canSeeAdvancedStats ? (
          <TouchableOpacity style={styles.proGateBanner} onPress={() => presentPaywall()} activeOpacity={0.85}>
            <Text style={styles.proGateTitle}>UPGRADE TO PRO</Text>
            <Text style={styles.proGateSub}>Compare lifts, track weight progression and see run trends</Text>
            <Text style={styles.proGateCta}>UPGRADE</Text>
          </TouchableOpacity>
        ) : null}

        {/* ═══ LIFTS TAB ═══ */}
        {activeTab === 'lifts' ? (
          <View>
            {/* Week vs Week Comparison */}
            {canSeeAdvancedStats && weekOverWeekLifts.length > 0 ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>THIS WEEK vs LAST WEEK</Text>
                {weekOverWeekLifts.map((lift) => (
                  <View key={lift.exercise_id} style={styles.liftCompareRow}>
                    <View style={styles.liftInfo}>
                      <Text style={styles.liftName}>{String(lift.exercise_name)}</Text>
                      <Text style={styles.liftWeights}>
                        {loggedWeight(lift.lastWeek || '--')}{' → '}{loggedWeight(lift.thisWeek || '--')}
                      </Text>
                    </View>
                    <View style={[styles.deltaChip, { backgroundColor: lift.delta > 0 ? 'rgba(1,255,112,0.1)' : lift.delta < 0 ? 'rgba(255,65,54,0.1)' : 'rgba(255,255,255,0.05)' }]}>
                      <Text style={[styles.deltaText, { color: lift.delta > 0 ? '#01FF70' : lift.delta < 0 ? '#FF4136' : 'rgba(255,255,255,0.3)' }]}>
                        {lift.delta==null?'--':lift.delta===0?'=':(lift.delta>0?'+':'')+loggedWeight(lift.delta)}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            ) : (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>THIS WEEK vs LAST WEEK</Text>
                <Text style={styles.emptyText}>Complete exercises with logged weights to see comparisons</Text>
              </View>
            )}

            {/* Biggest Gains */}
            {canSeeAdvancedStats && biggestGains.length > 0 ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>BIGGEST STRENGTH GAINS</Text>
                {biggestGains.map((g) => (
                  <TouchableOpacity key={g.exercise_id} style={styles.gainRow} onPress={() => handleExerciseTap(g.exercise_id)}>
                    <View style={[styles.accentBar, { backgroundColor: '#01FF70' }]} />
                    <View style={styles.gainContent}>
                      <Text style={styles.gainName}>{String(g.exercise_name)}</Text>
                      <Text style={styles.gainRange}>{loggedWeight(g.from)}{' → '}{loggedWeight(g.to)}</Text>
                    </View>
                    <Text style={styles.gainAmount}>+{loggedWeight(g.gain)}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}

            {/* Inline Exercise History */}
            {canSeeAdvancedStats && selectedExerciseId && selectedExerciseHistory.length > 0 && activeTab === 'lifts' ? (
              <View style={styles.historyPanel}>
                <View style={styles.historyPanelHeader}>
                  <Text style={styles.historyPanelTitle}>WEIGHT PROGRESSION</Text>
                  <TouchableOpacity onPress={clearExerciseHistory}>
                    <Text style={styles.closeBtn}>CLOSE</Text>
                  </TouchableOpacity>
                </View>
                {isLoadingExercise ? (
                  <ActivityIndicator size="small" color="#FF4136" />
                ) : (
                  selectedExerciseHistory.map(historyRow)
                )}
              </View>
            ) : null}

            {/* Weekly Progress */}
            {canSeeAdvancedStats && weeklyProgress.length > 0 ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>WEEKLY PROGRESS</Text>
                <View style={styles.weeklyGrid}>
                  {weeklyProgress.map((week) => {
                    const pct = week.total_days > 0 ? (week.completed_days / week.total_days) * 100 : 0;
                    const phaseColor = PHASE_COLORS[week.phase?.toLowerCase()] || '#FF4136';
                    return (
                      <View key={week.week_number} style={styles.weekCell}>
                        <View style={styles.weekBarTrack}>
                          <View style={[styles.weekBarFill, { height: `${Math.max(pct, 3)}%`, backgroundColor: phaseColor }]} />
                        </View>
                        <Text style={[styles.weekLabel, pct === 100 && { color: phaseColor }]}>{`W${week.week_number}`}</Text>
                      </View>
                    );
                  })}
                </View>
              </View>
            ) : null}

            {/* Custom Sessions — expandable */}
            {customSessions?.length > 0 ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>YOUR LOGGED WORKOUTS</Text>
                {customSessions.slice(0, 8).map((sess) => {
                  const isExpanded = expandedSection === `custom-${sess.id}`;
                  const sourceLabel = sess.source === 'wod' ? 'WOD' : sess.source === 'ai_freetext' ? 'Logged' : 'Gym';
                  const srcColor = sess.source === 'wod' ? '#FF4136' : sess.source === 'ai_freetext' ? '#B10DC9' : '#FF851B';
                  return (
                    <TouchableOpacity key={sess.id} activeOpacity={0.7}
                      onPress={() => setExpandedSection(isExpanded ? null : `custom-${sess.id}`)}>
                      <View style={styles.customSessionRow}>
                        <View style={[styles.accentBar, { backgroundColor: srcColor }]} />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.customSessionTitle}>{String(sess.title || 'Workout')}</Text>
                          <Text style={styles.customSessionMeta}>
                            {String(sess.date || '')}{sess.duration_minutes ? `  ${sess.duration_minutes} min` : ''}
                            {sess.entries?.length ? `  ${sess.entries.length} exercises` : ''}
                          </Text>
                        </View>
                        <Text style={[styles.customSessionSource, { color: srcColor }]}>{sourceLabel}</Text>
                      </View>
                      {isExpanded && sess.entries?.length > 0 ? (
                        <View style={styles.customEntries}>
                          {sess.entries.map((entry, i) => (
                            <View key={i} style={styles.customEntryRow}>
                              <View style={styles.customEntryHeader}>
                                <Text style={styles.customEntryName}>{String(entry.exercise_name || '')}</Text>
                                {entry.weight_lbs ? <Text style={styles.customEntryWeight}>{loggedWeight(entry.weight_lbs)}</Text> : null}
                              </View>
                              <Text style={styles.customEntryDetail}>
                                {[
                                  entry.sets ? `${entry.sets} sets` : null,
                                  entry.reps ? `${entry.reps} reps` : null,
                                  entry.duration_minutes ? `${entry.duration_minutes} min` : null,
                                  entry.distance_miles ? displayDistance(entry.distance_miles) : null,
                                  entry.wod_score ? `Score: ${entry.wod_score}` : null,
                                  entry.category === 'sport' ? 'Sport' : entry.category === 'cardio' ? 'Cardio' : null,
                                ].filter(Boolean).join('  \u2022  ')}
                              </Text>
                            </View>
                          ))}
                        </View>
                      ) : null}
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : null}
          </View>
        ) : null}

        {/* ═══ RUNS TAB ═══ */}
        {activeTab === 'runs' ? (
          <View>
            {/* Run Progression Chart */}
            {canSeeAdvancedStats && runProgression.length > 0 ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>RUN PROGRESSION</Text>
                <View style={styles.runChart}>
                  {runProgression.map((week, i) => {
                    const maxDist = Math.max(...runProgression.map(w => w.total_distance || 0), 1);
                    const barHeight = ((week.total_distance || 0) / maxDist) * 100;
                    return (
                      <View key={i} style={styles.runChartBar}>
                        <View style={styles.runBarTrack}>
                          <View style={[styles.runBarFill, { height: `${Math.max(barHeight, 3)}%` }]} />
                        </View>
                        <Text style={styles.runBarDist}>{displayDistance(week.total_distance || 0, 1)}</Text>
                        <Text style={styles.runBarPace}>{formatPace(week.avg_pace)}</Text>
                        <Text style={styles.runBarLabel}>{`W${week.week_num}`}</Text>
                      </View>
                    );
                  })}
                </View>
                {/* Pace trend */}
                <View style={styles.paceRow}>
                  {runProgression.length >= 2 ? (() => {
                    const first = runProgression[0];
                    const last = runProgression[runProgression.length - 1];
                    if (!(first.avg_pace>0 && last.avg_pace>0)) return null;
                    const paceDelta=last.avg_pace-first.avg_pace;
                    return (
                      <>
                        <Text style={styles.paceTrend}>AVG PACE TREND</Text>
                        <Text style={[styles.paceValue, { color: paceDelta < 0 ? '#01FF70' : paceDelta > 0 ? '#FF4136' : '#fff' }]}>
                          {formatPace(first.avg_pace)}{' → '}{formatPace(last.avg_pace)} /{distanceUnit()}
                        </Text>
                      </>
                    );
                  })() : null}
                </View>
              </View>
            ) : (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>RUN PROGRESSION</Text>
                <Text style={styles.emptyText}>Complete runs to see your progression</Text>
              </View>
            )}

            {/* Recent Runs */}
            <View style={styles.section}>
              <TouchableOpacity onPress={() => setExpandedSection(expandedSection === 'runs' ? null : 'runs')}>
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle}>RECENT RUNS</Text>
                  <Text style={styles.sectionCount}>{totalRuns > 0 ? String(totalRuns) : '--'}</Text>
                </View>
              </TouchableOpacity>
              {runHistory.length === 0 ? (
                <Text style={styles.emptyText}>Complete a run to see history</Text>
              ) : (
                runHistory.slice(0, expandedSection === 'runs' ? 20 : 5).map((run) => {
                  const typeColor = RUN_TYPE_COLORS[run.run_type] || '#fff';
                  return (
                    <View key={run.id} style={styles.runRow}>
                      <View style={[styles.accentBar, { backgroundColor: typeColor }]} />
                      <View style={styles.runContent}>
                        <Text style={[styles.runType, { color: typeColor }]}>{String(run.run_type || '').replace('_', ' ')}</Text>
                        <Text style={styles.runDate}>{String(run.date || '')}</Text>
                      </View>
                      <View style={styles.runStats}>
                        <Text style={styles.runStatVal}>{displayDistance(Number(run.total_distance)||0)}</Text>
                        <Text style={styles.runStatSub}>{formatTime(run.total_time)}</Text>
                      </View>
                      <View style={styles.runPace}>
                        <Text style={styles.runStatVal}>{formatPace(run.avg_pace)}</Text>
                        <Text style={styles.runStatSub}>/{distanceUnit()}</Text>
                      </View>
                    </View>
                  );
                })
              )}
              {runHistory.length > 5 && expandedSection !== 'runs' ? (
                <TouchableOpacity onPress={() => setExpandedSection('runs')}>
                  <Text style={styles.viewAll}>VIEW ALL</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        ) : null}

        {/* ═══ WODs TAB ═══ */}
        {activeTab === 'wods' ? (
          <View>
            {/* WOD Progression */}
            {canSeeAdvancedStats && wodProgression.length > 0 ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>WOD PROGRESSION</Text>
                {(() => {
                  const byWod = new Map();
                  for (const entry of wodProgression) {
                    if (!byWod.has(entry.key)) byWod.set(entry.key,[]);
                    byWod.get(entry.key).push(entry);
                  }
                  return [...byWod].map(([key, entries]) => {
                    const first=entries[0];
                    const best=bestPlanScore(entries);
                    const timed=first.wod_type==='FOR TIME';
                    const maxRounds=Math.max(1,...entries.map(e=>e.rank?.[0]||0));
                    return (
                      <View key={key} style={{ marginBottom: 16 }}>
                        <Text style={styles.wodGroupName}>{first.name}</Text>
                        <Text style={styles.wodTimeCap}>{[first.wod_type,first.time_cap].filter(Boolean).join(' · ')}</Text>
                        <View style={styles.amrapChart}>
                          {entries.map((entry, i) => {
                            const ratio=!entry.rank ? 0 : timed ? best.wod_elapsed/entry.wod_elapsed : entry.rank[0]/maxRounds;
                            const phaseColor = PHASE_COLORS[entry.phase?.toLowerCase()] || '#FF4136';
                            return (
                              <View key={i} style={styles.amrapChartBar}>
                                <View style={styles.amrapBarTrack}>
                                  <View style={[styles.amrapBarFill, { height: Math.max(5,ratio*100)+'%', backgroundColor: phaseColor }]} />
                                </View>
                                <Text style={styles.amrapBarRounds}>{entry.wod_type==='AMRAP'?entry.amrap_rounds:entry.score}</Text>
                                <Text style={styles.amrapBarLabel}>W{entry.week_number}</Text>
                              </View>
                            );
                          })}
                        </View>
                        {best && entries.length>=2 ? (
                          <View style={styles.wodSummaryRow}>
                            <Text style={styles.wodSummaryLabel}>{timed?'BEST TIME':'BEST'}</Text>
                            <Text style={styles.wodSummaryValue}>{best.score}</Text>
                          </View>
                        ) : null}
                      </View>
                    );
                  });
                })()}
              </View>
            ) : (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>WOD PROGRESSION</Text>
                <Text style={styles.emptyText}>Complete WODs to see your progression</Text>
              </View>
            )}

            {/* Recent In-Plan WOD Completions */}
            {wodProgression.length > 0 ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>RECENT IN-PLAN WODS</Text>
                {[...wodProgression].reverse().slice(0, 8).map((entry, i) => {
                  const scoreStr=entry.score;
                  const typeLabel=entry.wod_type || 'WOD';
                  const section='wod-'+entry.date+'-'+i;
                  const expanded=expandedSection===section;
                  return (
                    <TouchableOpacity key={i} onPress={() => setExpandedSection(expanded?null:section)} activeOpacity={0.75}>
                      <View style={styles.wodScoreRow}>
                        <View style={[styles.accentBar, { backgroundColor: '#01FF70' }]} />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.wodScoreName}>{String(entry.wod_name || 'WOD').replace(/^WOD:\s*/i, '')}</Text>
                          <Text style={styles.wodScoreDate}>{String(entry.date || '')} · W{entry.week_number} {String(entry.phase || '').replace('_', ' ')}</Text>
                        </View>
                        <View style={styles.wodScoreBox}>
                          <Text style={[styles.wodScoreVal, !scoreStr && { color: 'rgba(255,255,255,0.3)' }]}>{scoreStr || 'No score'}</Text>
                          <Text style={styles.wodScoreType}>{typeLabel}</Text>
                        </View>
                      </View>
                      {expanded ? (
                        <View style={{ paddingLeft: 20, paddingBottom: 10, paddingRight: 12 }}>
                          {entry.movements ? (
                            <Text style={{ color: 'rgba(255,255,255,0.5)', fontSize: 11, lineHeight: 17, fontFamily: 'monospace' }}>
                              {String(entry.movements)}
                            </Text>
                          ) : null}
                          {entry.exercise_weights ? (
                            <Text style={{ color: 'rgba(255,255,255,0.35)', fontSize: 10, marginTop: 4, fontFamily: 'monospace' }}>
                              {String(entry.exercise_weights)}
                            </Text>
                          ) : null}
                        </View>
                      ) : null}
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : null}

            {/* WOD Library Scores */}
            {wodStats.recentScores.length > 0 ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>RECENT WOD SCORES</Text>
                {wodStats.recentScores.map((score, i) => (
                  <View key={i} style={styles.wodScoreRow}>
                    <View style={[styles.accentBar, { backgroundColor: '#FF4136' }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.wodScoreName}>{String(score.wod_name || score.wod_id || '')}</Text>
                      <Text style={styles.wodScoreDate}>{String(score.date || '')}</Text>
                    </View>
                    <View style={styles.wodScoreBox}>
                      <Text style={styles.wodScoreVal}>{String(score.score || '')}</Text>
                      <Text style={styles.wodScoreType}>{String(score.score_type || '').toUpperCase()}</Text>
                    </View>
                    {score.rx ? <Text style={styles.rxBadge}>RX</Text> : null}
                  </View>
                ))}
              </View>
            ) : null}

            {/* WOD Quick Stats */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>WOD SUMMARY</Text>
              <View style={styles.profileCard}>
                <View style={styles.wodStatRow}>
                  <Text style={styles.wodStatLabel}>In-Plan WODs</Text>
                  <Text style={styles.wodStatValue}>{String(wodStats.totalPlanWods)}</Text>
                </View>
                <View style={styles.wodStatRow}>
                  <Text style={styles.wodStatLabel}>Library WODs</Text>
                  <Text style={styles.wodStatValue}>{String(wodStats.totalLibraryWods)}</Text>
                </View>
                {wodStats.bestAmrap?.wod_name ? (
                  <View style={styles.wodStatRow}>
                    <Text style={styles.wodStatLabel}>Best AMRAP</Text>
                    <Text style={styles.wodStatValue}>{wodStats.bestAmrap.score}</Text>
                  </View>
                ) : null}
              </View>
            </View>
          </View>
        ) : null}

        {/* ═══ PRs TAB ═══ */}
        {activeTab === 'prs' ? (
          <View>
            {/* All-Time PRs */}
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>ALL-TIME PERSONAL RECORDS</Text>
                <Text style={styles.sectionCount}>{personalRecords.length > 0 ? String(personalRecords.length) : '--'}</Text>
              </View>
              {personalRecords.length === 0 ? (
                <Text style={styles.emptyText}>Log exercises with weight to track PRs</Text>
              ) : (
                personalRecords.slice(0, expandedSection === 'prs' ? undefined : 10).map((pr, idx) => (
                  <TouchableOpacity
                    key={pr.exercise_seed_id || pr.exercise_name || idx}
                    style={styles.prRow}
                    onPress={() => handleExerciseTap(pr.exercise_seed_id || pr.exercise_id)}
                  >
                    <View style={[styles.accentBar, { backgroundColor: '#FF4136' }]} />
                    <View style={styles.prContent}>
                      <Text style={styles.prName}>{String(pr.exercise_name || '')}</Text>
                      <Text style={styles.prDate}>{String(pr.date || '')}</Text>
                    </View>
                    <View style={styles.prWeightBox}>
                      <Text style={styles.prWeight}>{loggedWeight(pr.best_weight)}</Text>
                    </View>
                  </TouchableOpacity>
                ))
              )}
              {personalRecords.length > 10 && expandedSection !== 'prs' ? (
                <TouchableOpacity onPress={() => setExpandedSection('prs')}>
                  <Text style={styles.viewAll}>VIEW ALL {personalRecords.length} RECORDS</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {/* Inline Exercise History */}
            {canSeeAdvancedStats && selectedExerciseId && selectedExerciseHistory.length > 0 &&
              !exerciseSearchResults.some(e=>e.id===selectedExerciseId) ? (
              <View style={styles.historyPanel}>
                <View style={styles.historyPanelHeader}>
                  <Text style={styles.historyPanelTitle}>WEIGHT PROGRESSION</Text>
                  <TouchableOpacity onPress={clearExerciseHistory}>
                    <Text style={styles.closeBtn}>CLOSE</Text>
                  </TouchableOpacity>
                </View>
                {isLoadingExercise ? (
                  <ActivityIndicator size="small" color="#FF4136" />
                ) : (
                  selectedExerciseHistory.map(historyRow)
                )}
              </View>
            ) : null}

            {/* Exercise Search */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>SEARCH EXERCISE HISTORY</Text>
              <TextInput
                style={styles.searchInput}
                placeholder="Search exercises..."
                placeholderTextColor="rgba(255,255,255,0.2)"
                value={searchQuery}
                onChangeText={handleSearch}
              />
              {exerciseSearchResults.map((ex) => (
                <TouchableOpacity
                  key={ex.id}
                  style={[styles.searchRow, selectedExerciseId === ex.id ? styles.searchRowActive : null]}
                  onPress={() => handleExerciseTap(ex.id)}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.searchName}>{String(ex.name)}</Text>
                    <Text style={styles.searchMeta}>{`${String(ex.muscle_group || '')} / ${String(ex.category || '')}`}</Text>
                  </View>
                  <Text style={styles.searchArrow}>{selectedExerciseId === ex.id ? '\u25BC' : '\u25B6'}</Text>
                </TouchableOpacity>
              ))}

              {selectedExerciseId && exerciseSearchResults.some(e => e.id === selectedExerciseId) && selectedExerciseHistory.length > 0 ? (
                <View style={styles.historyPanel}>
                  {isLoadingExercise ? (
                    <ActivityIndicator size="small" color="#FF4136" />
                  ) : (
                    selectedExerciseHistory.map(historyRow)
                  )}
                </View>
              ) : null}
            </View>
          </View>
        ) : null}

        {/* ═══ LOG TAB ═══ */}
        {activeTab === 'log' ? (
          <View>
            {workoutLog.length === 0 ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>WORKOUT LOG</Text>
                <Text style={styles.emptyText}>Complete workouts to see your history here</Text>
              </View>
            ) : workoutLog.map((day, i) => (
              <View key={i} style={styles.section}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <Text style={styles.sectionTitle}>{String(day.title || 'Workout')}</Text>
                  <Text style={{ color: 'rgba(255,255,255,0.3)', fontSize: 10, fontFamily: 'monospace' }}>{String(day.date)}</Text>
                </View>
                <Text style={{ color: 'rgba(255,255,255,0.25)', fontSize: 9, fontFamily: 'monospace', letterSpacing: 1, marginBottom: 10 }}>
                  {day.partial?'PARTIAL · ':day.archived?'ARCHIVED · ':''}
                  {day.focus==='mobility' ? 'ACTIVE RECOVERY' : `WEEK ${day.week} · ${String(day.phase || '').toUpperCase()}`}
                </Text>
                {day.scores?.map((score,k)=><Text key={k} style={{color:'#bbb'}}>{score}</Text>)}
                {day.exercises.map((ex, j) => (
                  <View key={j} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.04)' }}>
                    <View style={{flex:1}}>
                      <Text style={{color:'#fff',fontSize:13,fontWeight:'500'}}>{String(ex.exercise_name || '')}</Text>
                      {ex.has_user_note ? <Text style={{color:'#bbb',fontSize:12}}>{ex.notes}</Text> : null}
                    </View>
                    <Text style={{ color: '#FF4136', fontSize: 13, fontWeight: '700', fontFamily: 'monospace', marginRight: 8 }}>
                      {day.focus==='mobility' ? ex.sets : loggedWeight(ex.actual_weight)}
                    </Text>
                    <Text style={{ color: 'rgba(255,255,255,0.4)', fontSize: 12, fontFamily: 'monospace', minWidth: 40, textAlign: 'right' }}>
                      {ex.actual_reps ? String(ex.actual_reps) : ''}
                    </Text>
                  </View>
                ))}
              </View>
            ))}
          </View>
        ) : null}

        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

// ═══════════════════════════════════════════════════════════════
// Mini Stat Component
// ═══════════════════════════════════════════════════════════════

function MiniStat({ value, label, color }) {
  return (
    <View style={styles.miniStat}>
      <Text style={[styles.miniStatValue, { color }]}>{value}</Text>
      <Text style={styles.miniStatLabel}>{label}</Text>
    </View>
  );
}

// ═══════════════════════════════════════════════════════════════
// Styles
// ═══════════════════════════════════════════════════════════════

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A0A0A' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { color: 'rgba(255,255,255,0.4)', fontSize: 13, fontFamily: 'monospace', marginTop: 12 },

  // Header
  header: { padding: 16, paddingBottom: 4 },
  headerTitle: { color: '#fff', fontSize: 28, fontWeight: '900', letterSpacing: 3 },
  headerSub: { color: 'rgba(255,255,255,0.2)', fontSize: 11, fontFamily: 'monospace', marginTop: 2 },

  // Quick Stats
  statsGrid: { flexDirection: 'row', paddingHorizontal: 12, marginTop: 8, marginBottom: 4 },
  miniStat: { flex: 1, alignItems: 'center', paddingVertical: 10 },
  miniStatValue: { fontSize: 22, fontWeight: '900', fontFamily: 'monospace' },
  miniStatLabel: { color: 'rgba(255,255,255,0.3)', fontSize: 8, fontWeight: '700', letterSpacing: 1.2, marginTop: 2 },

  // Tabs
  tabRow: { flexDirection: 'row', marginHorizontal: 12, marginTop: 8, marginBottom: 4, backgroundColor: 'rgba(255,255,255,0.03)', borderRadius: 8, padding: 3 },
  tab: { flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: 6 },
  tabActive: { backgroundColor: 'rgba(255,65,54,0.15)' },
  tabText: { color: 'rgba(255,255,255,0.3)', fontSize: 11, fontWeight: '700', letterSpacing: 1.5 },
  tabTextActive: { color: '#FF4136' },

  // Sections
  proGateBanner: { marginHorizontal: 12, marginTop: 12, backgroundColor: '#161616', borderWidth: 1, borderColor: '#333', borderRadius: 14, padding: 16, alignItems: 'center', gap: 4 },
  proGateTitle: { color: '#fff', fontSize: 13, fontWeight: '800', letterSpacing: 1.5, fontFamily: 'monospace' },
  proGateSub: { color: '#666', fontSize: 12, textAlign: 'center' },
  proGateCta: { color: '#FF4136', fontSize: 11, fontWeight: '800', letterSpacing: 1, backgroundColor: 'rgba(255,65,54,0.12)', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 6, marginTop: 6 },
  section: { marginHorizontal: 12, marginTop: 12, backgroundColor: 'rgba(255,255,255,0.02)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.05)', borderRadius: 10, padding: 12 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sectionTitle: { color: 'rgba(255,255,255,0.5)', fontSize: 10, fontWeight: '700', letterSpacing: 1.5, marginBottom: 10 },
  sectionCount: { color: 'rgba(255,255,255,0.2)', fontSize: 11, fontFamily: 'monospace', marginBottom: 10 },
  emptyText: { color: 'rgba(255,255,255,0.15)', fontSize: 12, fontStyle: 'italic', textAlign: 'center', paddingVertical: 16 },
  viewAll: { color: '#FF4136', fontSize: 10, fontWeight: '700', letterSpacing: 1, textAlign: 'center', marginTop: 10, fontFamily: 'monospace' },

  // Accent bar (left border indicator)
  accentBar: { width: 3, height: '100%', minHeight: 30, borderRadius: 2, marginRight: 10 },

  // Lift Comparison
  liftCompareRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.03)' },
  liftInfo: { flex: 1 },
  liftName: { color: '#fff', fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.3 },
  liftWeights: { color: 'rgba(255,255,255,0.3)', fontSize: 11, fontFamily: 'monospace', marginTop: 2 },
  deltaChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6 },
  deltaText: { fontSize: 14, fontWeight: '800', fontFamily: 'monospace' },

  // Gains
  gainRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.03)' },
  gainContent: { flex: 1 },
  gainName: { color: '#fff', fontSize: 13, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.3 },
  gainRange: { color: 'rgba(255,255,255,0.25)', fontSize: 10, fontFamily: 'monospace', marginTop: 2 },
  gainAmount: { color: '#01FF70', fontSize: 15, fontWeight: '800', fontFamily: 'monospace' },

  // Weekly Progress
  weeklyGrid: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', minHeight: 80 },
  weekCell: { width: `${100 / 8}%`, alignItems: 'center', height: 80, justifyContent: 'flex-end' },
  weekBarTrack: { width: 6, flex: 1, backgroundColor: 'rgba(255,255,255,0.04)', borderRadius: 3, overflow: 'hidden', justifyContent: 'flex-end' },
  weekBarFill: { width: '100%', borderRadius: 3, minHeight: 2 },
  weekLabel: { color: 'rgba(255,255,255,0.2)', fontSize: 7, fontFamily: 'monospace', marginTop: 3 },

  // Run Chart
  runChart: { flexDirection: 'row', alignItems: 'flex-end', height: 120, marginBottom: 8 },
  runChartBar: { flex: 1, alignItems: 'center', height: '100%', justifyContent: 'flex-end' },
  runBarTrack: { width: 10, flex: 1, backgroundColor: 'rgba(255,255,255,0.04)', borderRadius: 5, overflow: 'hidden', justifyContent: 'flex-end' },
  runBarFill: { width: '100%', borderRadius: 5, backgroundColor: '#0074D9', minHeight: 2 },
  runBarDist: { color: 'rgba(255,255,255,0.4)', fontSize: 8, fontFamily: 'monospace', marginTop: 2 },
  runBarPace: { color: 'rgba(255,255,255,0.25)', fontSize: 7, fontFamily: 'monospace' },
  runBarLabel: { color: 'rgba(255,255,255,0.2)', fontSize: 7, fontFamily: 'monospace', marginTop: 1 },
  paceRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4, paddingTop: 8, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.05)' },
  paceTrend: { color: 'rgba(255,255,255,0.3)', fontSize: 9, fontWeight: '700', letterSpacing: 1 },
  paceValue: { fontSize: 12, fontWeight: '700', fontFamily: 'monospace' },

  // Run History
  runRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.03)' },
  runContent: { flex: 1 },
  runType: { fontSize: 12, fontWeight: '700', letterSpacing: 0.5 },
  runDate: { color: 'rgba(255,255,255,0.2)', fontSize: 10, fontFamily: 'monospace', marginTop: 2 },
  runStats: { alignItems: 'flex-end', marginRight: 12 },
  runPace: { alignItems: 'flex-end', minWidth: 45 },
  runStatVal: { color: '#fff', fontSize: 13, fontWeight: '700', fontFamily: 'monospace' },
  runStatSub: { color: 'rgba(255,255,255,0.2)', fontSize: 9, fontFamily: 'monospace' },

  // PRs
  prRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.03)' },
  prContent: { flex: 1 },
  prName: { color: '#fff', fontSize: 13, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.3 },
  prDate: { color: 'rgba(255,255,255,0.2)', fontSize: 10, fontFamily: 'monospace', marginTop: 2 },
  prWeightBox: { flexDirection: 'row', alignItems: 'baseline' },
  prWeight: { color: '#FF4136', fontSize: 18, fontWeight: '900', fontFamily: 'monospace' },
  prWeightUnit: { color: 'rgba(255,65,54,0.5)', fontSize: 10, fontWeight: '700', marginLeft: 2 },

  // History Panel
  historyPanel: { marginHorizontal: 12, marginTop: 4, marginBottom: 8, backgroundColor: 'rgba(255,65,54,0.03)', borderWidth: 1, borderColor: 'rgba(255,65,54,0.1)', borderRadius: 8, padding: 10 },
  historyPanelHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  historyPanelTitle: { color: '#FF4136', fontSize: 10, fontWeight: '700', letterSpacing: 1, fontFamily: 'monospace' },
  closeBtn: { color: 'rgba(255,255,255,0.3)', fontSize: 10, fontWeight: '700', letterSpacing: 0.5, fontFamily: 'monospace' },
  historyRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 5, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.03)' },
  historyDate: { color: 'rgba(255,255,255,0.3)', fontSize: 10, fontFamily: 'monospace', width: 85 },
  historyWeight: { color: '#FF4136', fontSize: 13, fontWeight: '700', fontFamily: 'monospace', width: 65 },
  historyReps: { color: 'rgba(255,255,255,0.4)', fontSize: 11, fontFamily: 'monospace', flex: 1 },
  historyTarget: { color: 'rgba(255,255,255,0.15)', fontSize: 9, fontFamily: 'monospace', width: 40, textAlign: 'right' },

  // Exercise Search
  searchInput: { backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', borderRadius: 8, paddingVertical: 10, paddingHorizontal: 14, color: '#fff', fontSize: 13, fontFamily: 'monospace', marginBottom: 8 },
  searchRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 6, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.03)' },
  searchRowActive: { backgroundColor: 'rgba(255,65,54,0.05)' },
  searchName: { color: '#fff', fontSize: 13, fontWeight: '600', textTransform: 'uppercase' },
  searchMeta: { color: 'rgba(255,255,255,0.2)', fontSize: 10, fontFamily: 'monospace', marginTop: 2 },
  searchArrow: { color: 'rgba(255,255,255,0.15)', fontSize: 10 },

  // WOD Tab
  wodGroupName: { color: '#FF4136', fontSize: 14, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' },
  wodTimeCap: { color: 'rgba(255,255,255,0.25)', fontSize: 10, fontFamily: 'monospace', marginBottom: 8 },
  amrapChart: { flexDirection: 'row', alignItems: 'flex-end', height: 100, marginBottom: 8 },
  amrapChartBar: { flex: 1, alignItems: 'center', height: '100%', justifyContent: 'flex-end' },
  amrapBarTrack: { width: 14, flex: 1, backgroundColor: 'rgba(255,255,255,0.04)', borderRadius: 7, overflow: 'hidden', justifyContent: 'flex-end' },
  amrapBarFill: { width: '100%', borderRadius: 7, minHeight: 3 },
  amrapBarRounds: { color: '#fff', fontSize: 11, fontWeight: '800', fontFamily: 'monospace', marginTop: 3 },
  amrapBarLabel: { color: 'rgba(255,255,255,0.2)', fontSize: 7, fontFamily: 'monospace', marginTop: 1 },
  wodSummaryRow: { flexDirection: 'row', alignItems: 'center', marginTop: 4, paddingTop: 8, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.05)' },
  wodSummaryLabel: { color: 'rgba(255,255,255,0.3)', fontSize: 9, fontWeight: '700', letterSpacing: 1 },
  wodSummaryValue: { color: '#fff', fontSize: 13, fontWeight: '700', fontFamily: 'monospace', marginLeft: 8 },
  wodScoreRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.03)' },
  wodScoreName: { color: '#fff', fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.3 },
  wodScoreDate: { color: 'rgba(255,255,255,0.2)', fontSize: 10, fontFamily: 'monospace', marginTop: 2 },
  wodScoreBox: { alignItems: 'flex-end', marginRight: 8 },
  wodScoreVal: { color: '#FF4136', fontSize: 15, fontWeight: '900', fontFamily: 'monospace' },
  wodScoreType: { color: 'rgba(255,255,255,0.2)', fontSize: 8, fontFamily: 'monospace' },
  rxBadge: { color: '#01FF70', fontSize: 10, fontWeight: '900', letterSpacing: 1, backgroundColor: 'rgba(1,255,112,0.1)', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  wodStatRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.05)' },
  wodStatLabel: { color: 'rgba(255,255,255,0.4)', fontSize: 13, fontWeight: '600' },
  wodStatValue: { color: '#fff', fontSize: 14, fontWeight: '700', fontFamily: 'monospace' },
  profileCard: { backgroundColor: 'rgba(255,255,255,0.03)', borderRadius: 8, overflow: 'hidden' },

  // Weekly Summary
  weeklySummary: { marginHorizontal: 12, marginTop: 8, paddingVertical: 8, paddingHorizontal: 12, backgroundColor: 'rgba(255,65,54,0.04)', borderRadius: 8, borderWidth: 1, borderColor: 'rgba(255,65,54,0.08)' },
  weeklySummaryText: { color: 'rgba(255,255,255,0.4)', fontSize: 11, fontFamily: 'monospace', textAlign: 'center' },

  // Custom Sessions
  customSessionRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.04)' },
  customSessionTitle: { color: '#fff', fontSize: 14, fontWeight: '700' },
  customSessionMeta: { color: 'rgba(255,255,255,0.45)', fontSize: 11, marginTop: 3 },
  customSessionSource: { fontSize: 10, fontWeight: '700', letterSpacing: 0.5 },
  customEntries: { paddingLeft: 13, paddingBottom: 10, marginBottom: 4, backgroundColor: 'rgba(255,255,255,0.015)', borderRadius: 6 },
  customEntryRow: { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.03)' },
  customEntryHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  customEntryName: { color: 'rgba(255,255,255,0.85)', fontSize: 13, fontWeight: '600' },
  customEntryWeight: { color: '#FF4136', fontSize: 14, fontWeight: '800', fontFamily: 'monospace' },
  customEntryDetail: { color: 'rgba(255,255,255,0.5)', fontSize: 12, marginTop: 3 },
});
