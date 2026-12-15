import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  ScrollView,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { requestCoachIntent } from '../data/coachApi';
import { saveCoachMessage, getCoachMessages, getActiveInjuries, getAlternatives, getWorkoutForDate, getRecentActualWeights, getFullPlanContext, getPlanRationales, getWodsFromDb, getWodByName } from '../data/database';
import { commitChoice, recoverReviewedFlag, undoChoice } from '../core/coachHarness';
import { resolveChoice, historyText } from '../core/coachFollowup';
import { clarifyChoice } from '../core/coachTurn';
import { prepareChatTurn } from '../core/semanticCoach';
import { trainingCatalog } from '../core/trainingCatalog';
import { catalogSlot } from '../core/benchmarkPlan';
import { localDay } from '../core/planDates';
import useWorkoutStore from '../store/useWorkoutStore';
import { buildExerciseMenu } from '../core/menuBuilder';
import { detectArchetype, adjustArchetypeForEquipment } from '../core/archetypes';

const QUICK_ACTIONS = [
  { label: 'Recovery workout', shortcut: {intent:'session',kind:'mobility'}, prompt: 'Build a recovery workout for today' },
  { label: 'Injury flags', review: true },
  { label: 'New workout', shortcut: {intent:'session',kind:'any'}, prompt: 'Build a different workout for today' },
  { label: 'Swap days', shortcut: {intent:'swap_days'}, prompt: 'Swap full days' },
  { label: 'Swap this', prompt: 'I need to swap the current exercise for something else.' },
  { label: 'Too heavy', prompt: 'This weight feels too heavy. Can you adjust it down?' },
  { label: 'Too easy', prompt: 'This is too easy. Can you make it harder?' },
  { label: 'Short on time', shortcut: {intent:'session',kind:'modified'}, prompt: "I'm short on time. Can you trim this workout to the essentials?" },
  { label: 'How am I doing?', prompt: "How's my progress looking? Give me a quick summary." },
  { label: 'Form check', prompt: 'Give me form cues for my current exercise.' },
];

export default function CoachChat({ visible, onClose, workout, sessionId }) {
  const [messages, setMessages] = useState([]);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [undoStack, setUndoStack] = useState([]);
  const busy = useRef(false);
  const [ready,setReady] = useState(false);
  const scrollRef = useRef(null);
  const mountedRef = useRef(true);
  const tier = require('../store/useSubscriptionStore').default(s => s.tier);
  const presentPaywall = require('../store/useSubscriptionStore').default(s => s.presentPaywall);
  const canUseCoach = tier !== 'free';

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    let active=true;
    getCoachMessages(sessionId).then(rows=>{
      if(active) setMessages(rows.map(({role,content,actions},i)=>{
        if (role==='assistant' && actions) {
          try {
            const saved=JSON.parse(actions);
            if(saved.version===1 && (i!==rows.length-1 || !saved.options?.length))
              return {role,content,options:saved.options,signal:saved.signal,fallback:saved.fallback};
            if(saved.version===1 && saved.context?.workout?.id===workout?.id &&
                JSON.stringify(saved.context.workout)===JSON.stringify(workout)) return {role,content,...saved};
            if(saved.version===1) return {role,content:'Workout changed. Ask for fresh options.'};
          } catch {}
        }
        return {role,content};
      }));
    }).catch(()=>{}).finally(()=>{if(active) setReady(true);});
    return ()=>{active=false;};
  },[sessionId]);

  useEffect(()=>{
    if(!ready || !visible || !canUseCoach) return;
    const store=useWorkoutStore.getState();
    if(store.pendingCoachMessage) {
      const message=store.pendingCoachMessage;
      store.clearPendingCoachMessage();
      if (message.kind==='mobility') {
        if (message.dayId===workout?.id) sendMessage('Show recovery workouts for this rest day',{intent:'session',kind:'mobility'});
      } else sendMessage(message);
    }
  },[ready,visible,canUseCoach]);

  const sendMessage = async (text,shortcut) => {
    if (!text.trim() || !ready || !canUseCoach || busy.current || isLoading) return;

    const pending=messages[messages.length-1];
    const choice=resolveChoice(pending,text);
    if (choice) {
      setInputText('');
      return handleChoice(choice,messages.length-1,text.trim());
    }
    const clarification=clarifyChoice(pending,text);
    busy.current=true;
    const userMsg = { role: 'user', content: text.trim(), actions: [] };
    const newMessages = [...messages, userMsg];
    setMessages(newMessages);
    setInputText('');
    setIsLoading(true);

    try {
      // Save user message
      await saveCoachMessage(sessionId, 'user', text.trim(), null);

      if (clarification) {
        const content=clarification;
        await saveCoachMessage(sessionId,'assistant',content,{version:1,context:pending.context,options:pending.options,signal:pending.signal});
        setMessages(prev=>[...prev,{...pending,content}]);
        busy.current=false;
        setIsLoading(false);
        return;
      }

      // Build context
      const profile = await AsyncStorage.getItem('userProfile');
      let parsedProfile = null;
      if (profile) {
        try { parsedProfile = JSON.parse(profile); } catch { parsedProfile = null; }
      }
      const injuries = await getActiveInjuries();

      // Build constrained swap pool from archetype-filtered menu
      let allowedSwapIds = null;
      try {
        let arch = detectArchetype(parsedProfile || {});
        arch = adjustArchetypeForEquipment(arch, parsedProfile?.equipment);
        const menu = buildExerciseMenu(parsedProfile || {}, arch);
        allowedSwapIds = new Set(menu.map(e => e.id));
      } catch {}

      // Gather alternatives — filtered by constrained menu + today's workout
      const alternatives = {};
      const todayExerciseIds = new Set();
      if (workout?.blocks) {
        for (const block of workout.blocks) {
          for (const ex of (block.exercises || [])) {
            todayExerciseIds.add(ex.exercise_id || ex.id);
          }
        }
        for (const block of workout.blocks) {
          for (const ex of (block.exercises || [])) {
            if (ex.is_completed) continue;
            try {
              const alts = await getAlternatives(ex.exercise_id || ex.id, parsedProfile);
              if (alts && alts.length > 0) {
                // Filter: not in today's workout AND in the constrained menu
                const original=trainingCatalog[ex.exercise_id];
                const filtered = alts.filter(a =>
                  original && original.pattern===trainingCatalog[a.id]?.pattern &&
                  !todayExerciseIds.has(a.id) &&
                  (!allowedSwapIds || allowedSwapIds.has(a.id))
                );
                if (filtered.length > 0) {
                  alternatives[ex.id] = filtered.slice(0, 3).map(a => ({ id: a.id, name: a.name }));
                }
              }
            } catch {}
          }
        }
      }

      // Load plan rationales for coach awareness
      let rationales = null;
      try {
        const planMeta = await AsyncStorage.getItem('planMeta');
        if (planMeta) {
          let parsedMeta;
          try { parsedMeta = JSON.parse(planMeta); } catch { parsedMeta = null; }
          if (parsedMeta?.planId) rationales = await getPlanRationales(parsedMeta.planId);
        }
      } catch {}

      // Load available WODs for swap suggestions
      let availableWods = [];
      try {
        const { buildWodMenu } = require('../core/menuBuilder');
        let arch = detectArchetype(parsedProfile || {});
        arch = adjustArchetypeForEquipment(arch, parsedProfile?.equipment);
        const { buildWodExercises } = require('../core/aiPlanGenerator');
        const stored = new Map((await getWodsFromDb()).map(w=>[w.id,w]));
        availableWods = buildWodMenu(parsedProfile || {}, arch).filter(({id})=>{
          const wod=stored.get(id);
          if (!wod?.movements?.length) return false;
          const current=workout?.blocks?.find(b=>b.is_amrap);
          if (current && !catalogSlot(wod,workout.blocks,current.id,parsedProfile?.sessionDuration)) return false;
          try {
            const items=buildWodExercises(wod,parsedProfile?.equipmentDetails,parsedProfile?.workingWeights,parsedProfile?.experience);
            return items.length && items.every(e=>allowedSwapIds?.has(e.id));
          } catch { return false; }
        });
      } catch {}

      // Load this week's schedule for day-swap awareness
      const now = new Date();
      const todayStr = new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
      let weekSchedule = [];
      let tomorrowWorkout = null;
      try {
        const { getDatabase: getDb } = require('../data/database');
        const db = await getDb();
        // Get 7 days starting from today
        weekSchedule = await db.getAllAsync(
          `SELECT date, title, is_rest_day FROM plan_days WHERE plan_id = ? AND date >= ? ORDER BY date LIMIT 7`,
          [workout?.plan_id || "",todayStr]
        );
        // Tomorrow's full workout for detailed context
        if (weekSchedule.length > 1) {
          tomorrowWorkout = await getWorkoutForDate(weekSchedule[1].date,workout?.plan_id);
        }
      } catch {}

      let recentActualWeights = [];
      try { recentActualWeights = await getRecentActualWeights(); } catch {}

      let fullPlanContext = [];
      try {
        const { currentPlanId } = require('../store/useWorkoutStore').default.getState();
        if (currentPlanId) fullPlanContext = await getFullPlanContext(currentPlanId);
      } catch {}

      // Look up any WOD mentioned by name in user's message
      let mentionedWod = null;
      try {
        const wodMatch = text.trim().match(/\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)\b/);
        if (wodMatch) mentionedWod = await getWodByName(wodMatch[1]);
      } catch {}

      const caps = {};
      const details = parsedProfile?.equipmentDetails || {};
      for (const ex of require('../data/exerciseSeed').seedExercises()) {
        const limit = details[ex.category === 'dumbbell' ? 'dumbbells' : ex.category]?.maxWeight;
        if (Number(limit)>0) caps[ex.id]=Number(limit);
        if (ex.category==='kettlebell') {
          const weights=String(details.kettlebell?.weights || '').split(',').map(Number).filter(n=>n>0);
          if (weights.length) caps[ex.id]=Math.max(...weights);
        }
      }
      const context = {
        allowedIds: [...(allowedSwapIds || [])], weightCaps:caps,
        profile: parsedProfile,
        workout: workout,
        today: todayStr,
        tomorrow: tomorrowWorkout,
        weekSchedule,
        injuries: injuries,
        alternatives: alternatives,
        rationales: rationales,
        availableWods: availableWods,
        recentActualWeights,
        fullPlanContext,
        mentionedWod,
      };

      const local=shortcut?.intent==='swap_days' ? {...shortcut,source:workout?.date} : shortcut;
      const reply=await prepareChatTurn(context,text.trim(),messages,()=>requestCoachIntent(
        newMessages.slice(-8).map(m=>({role:m.role,content:historyText(m)})),context,tier
      ),local);
      if (!mountedRef.current) return;
      const {content,options,context:compact,signal,fallback}=reply;
      await saveCoachMessage(sessionId,'assistant',content,{version:1,options,context:compact,signal,fallback});
      setMessages(prev=>[...prev,{role:'assistant',content,options,context:compact,signal,fallback}]);
    } catch (e) {
      console.error('Coach error:', e);
      if (!mountedRef.current) return;
      const msg = e.message || '';
      const content = msg.includes('401') || msg.includes('authenticated')
        ? 'I couldn’t verify your coach session. Check your sign-in and try again.'
        : msg.includes('403') || msg.includes('Pro subscription')
        ? 'AI Coach requires a Pro subscription. Upgrade in Settings to unlock.'
        : msg.includes('429') || msg.includes('limit')
        ? 'Weekly message limit reached. Upgrade to Elite for unlimited access.'
        : 'Having trouble connecting. Try again in a moment.';
      setMessages(prev => [...prev, {
        role: 'assistant',
        content,
        actions: [],
      }]);
    }

    busy.current=false;
    if (!mountedRef.current) return;
    setIsLoading(false);
  };

  const handleChoice = async (option, index, reply) => {
    if (busy.current || !ready) return;
    busy.current=true;
    setIsLoading(true);
    try {
      let content;
      if (reply) {
        await saveCoachMessage(sessionId,'user',reply,null);
        setMessages(prev=>[...prev,{role:'user',content:reply}]);
      }
      if (!option) {
        const receipt=undoStack[undoStack.length-1];
        await undoChoice(receipt,sessionId);
        setUndoStack(prev=>prev.slice(0,-1));
        content=receipt.undoContent;
      } else if (!option.actions.length) {
        content=workout?.is_rest_day ? 'Kept your rest day. Nothing scheduled.' : 'Kept this workout unchanged.';
        await saveCoachMessage(sessionId,'assistant',content,null);
      } else {
        if (messages[index].context.today!==localDay() || workout.plan_id!==useWorkoutStore.getState().currentPlanId)
          throw new Error('Schedule changed');
        const receipt=await commitChoice(option.actions,messages[index].context,sessionId);
        setUndoStack(prev=>[...prev.slice(-4),receipt]);
        content=receipt.content;
      }
      setMessages(prev=>[...prev,{role:'assistant',content}]);
      const store=useWorkoutStore.getState();
      await store.loadTodayWorkout();
      await store.loadPlanOverview();
    } catch {
      const failedSession=option?.actions?.some(action=>action.type==='replaceSession');
      const failedSwap=option?.actions?.some(action=>['swapDay','moveAndRest','restToday'].includes(action.type));
      const content=failedSession ? 'I couldn’t confirm this session. Tap “New workout” for options based on your latest plan.' : failedSwap
        ? 'I couldn’t confirm this swap. A workout, its neighbors, or your logged sets may have changed. Tap “Swap days” to check again.'
        : 'I couldn’t confirm this change. Check the workout and ask for fresh options.';
      await saveCoachMessage(sessionId,'assistant',content,null).catch(()=>{});
      setMessages(prev=>[...prev,{role:'assistant',content}]);
    } finally {
      busy.current=false;
      setIsLoading(false);
    }
  };

  const reviewFlags = async () => {
    if (!ready || busy.current || isLoading) return;
    const markRecovered = async flag => {
      if (busy.current || !mountedRef.current) return;
      busy.current=true;
      setIsLoading(true);
      try {
        const receipt=await recoverReviewedFlag(flag,sessionId);
        setUndoStack(prev=>[...prev.slice(-4),receipt]);
        setMessages(prev=>[...prev,{role:'assistant',content:receipt.content}]);
      } catch {
        Alert.alert('Couldn’t confirm the injury update','Review the current injury flags and try again.');
      } finally {
        busy.current=false;
        setIsLoading(false);
      }
    };
    try {
      const flags=await getActiveInjuries();
      if (!flags.length) return Alert.alert('No active injury flags');
      const show = index => {
        const flag=flags[index];
        const buttons=[{text:'Keep active',style:'cancel'}];
        if (flags.length>1) buttons.push({text:'Next flag',onPress:()=>show((index+1)%flags.length)});
        buttons.push({text:'Mark recovered',onPress:()=>markRecovered(flag)});
        Alert.alert(flag.body_part+' · '+flag.severity,
          'This flag blocks new workouts. Only mark it recovered if it no longer applies.',buttons);
      };
      show(0);
    } catch {
      Alert.alert('Couldn’t load injury flags','Try again in a moment.');
    }
  };

  if (!visible) return null;

  const latest=messages[messages.length-1];
  const firstAction=latest?.options?.[0]?.actions?.[0];
  const oneRestChoice=latest?.options?.length===3 && (firstAction?.type==='restToday' ||
    (firstAction?.type==='swapDay' && latest.context?.swapTargets?.[firstAction.date2]?.is_rest_day));
  const showFromStart=latest?.role==='assistant' && (latest.options?.length || latest.content.includes('\n\n'));

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.container}>
          {/* Header */}
          <View style={styles.header}>
            <View>
              <Text style={styles.headerTitle}>COACH CHARLIE</Text>
              <Text style={styles.headerSub}>Powered by Claude</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Text style={styles.closeBtnText}>X</Text>
            </TouchableOpacity>
          </View>

          {/* Free tier gate */}
          {!canUseCoach ? (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 }}>
              <Text style={{ color: '#FF4136', fontSize: 16, fontWeight: '900', letterSpacing: 1, marginBottom: 12 }}>PRO FEATURE</Text>
              <Text style={{ color: '#fff', fontSize: 15, fontWeight: '700', textAlign: 'center', marginBottom: 8 }}>Unlock Coach Charlie</Text>
              <Text style={{ color: 'rgba(255,255,255,0.4)', fontSize: 13, textAlign: 'center', lineHeight: 20, marginBottom: 28 }}>
                Get real-time coaching during your workouts, exercise swaps, weight adjustments, and injury guidance with a Pro subscription.
              </Text>
              <TouchableOpacity
                style={{ backgroundColor: '#FF4136', borderRadius: 12, paddingVertical: 14, paddingHorizontal: 32 }}
                onPress={() => { onClose(); presentPaywall('Coach Charlie'); }}
              >
                <Text style={{ color: '#fff', fontSize: 15, fontWeight: '900', letterSpacing: 1 }}>UPGRADE TO PRO</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {/* Messages + Quick Actions + Input — Pro/Elite only */}
          {canUseCoach ? (<><ScrollView
            ref={scrollRef}
            style={styles.messageList}
            keyboardShouldPersistTaps="handled"
            onContentSizeChange={() => { if (!showFromStart) scrollRef.current?.scrollToEnd({ animated: true }); }}
          >
            {messages.length === 0 ? (
              <View style={styles.emptyState}>
                <Text style={styles.emptyTitle}>Hey coach!</Text>
                <Text style={styles.emptyText}>Ask me anything about your workout, form, or training. I can swap exercises, adjust weights, and help with injuries.</Text>
              </View>
            ) : null}

            {messages.map((msg, i) => (
              <View key={i} style={[styles.msgRow, msg.role === 'user' ? styles.msgUser : styles.msgAssistant]}
                onLayout={i===messages.length-1 && showFromStart
                  ? e=>scrollRef.current?.scrollTo({y:Math.max(0,e.nativeEvent.layout.y-6),animated:true}) : undefined}>
                {msg.fallback ? <Text style={styles.localLabel}>Using local rules</Text> : null}
                <Text style={[styles.msgText, msg.role === 'user' ? styles.msgTextUser : styles.msgTextAssistant]}>
                  {msg.content}
                </Text>
                {i === messages.length - 1 && !isLoading && undoStack.length > 0 && !msg.options?.length ? (
                  <TouchableOpacity style={styles.undoButton} onPress={() => handleChoice(null)}>
                    <Text style={styles.undoButtonText}>UNDO</Text>
                  </TouchableOpacity>
                ) : null}
                {i === messages.length-1 && msg.options?.length > 0 ? (
                  <View style={styles.optionsList}>
                    {msg.options.map((opt, j) => (
                      // The delegate would just repeat the only rest button.
                      j===1 && oneRestChoice ? null :
                      <TouchableOpacity
                        key={j}
                        style={[styles.optionButton, opt.recommended && styles.optionButtonRecommended]}
                        onPress={() => handleChoice(opt, i)}
                      >
                        {opt.recommended ? (
                          <Text style={styles.optionRecommendedTag}>RECOMMENDED</Text>
                        ) : null}
                        <Text style={styles.optionLabel}>{!oneRestChoice && j<msg.options.length-2 ? (j+1)+'. ' : ''}{opt.label}</Text>
                        {opt.description ? <Text style={styles.optionDesc}>{opt.description}</Text> : null}
                      </TouchableOpacity>
                    ))}
                  </View>
                ) : null}
                {msg.chosenOption ? (
                  <View style={styles.chosenTag}>
                    <Text style={styles.chosenTagText}>You chose: {msg.chosenOption}</Text>
                  </View>
                ) : null}
              </View>
            ))}

            {isLoading ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator size="small" color="#FF4136" />
                <Text style={styles.loadingText}>Thinking...</Text>
              </View>
            ) : null}
          </ScrollView>

          {/* Quick Actions */}
          <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} style={styles.quickRow} contentContainerStyle={styles.quickContent}>
            {QUICK_ACTIONS.map((qa, i) => (
              <TouchableOpacity key={i} style={styles.quickChip} onPress={qa.review ? reviewFlags : () => sendMessage(qa.prompt,qa.shortcut)}>
                <Text style={styles.quickText}>{qa.label}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {/* Input */}
          <View style={styles.inputRow}>
            <TextInput
              style={styles.input}
              placeholder="Ask your coach..."
              placeholderTextColor="rgba(255,255,255,0.2)"
              value={inputText}
              onChangeText={setInputText}
              onSubmitEditing={() => sendMessage(inputText)}
              returnKeyType="send"
              multiline={true}
              blurOnSubmit={true}
              numberOfLines={3}
            />
            <TouchableOpacity
              style={[styles.sendBtn, (!inputText.trim() || isLoading) && styles.sendBtnDisabled]}
              onPress={() => sendMessage(inputText)}
              disabled={!inputText.trim() || isLoading}
            >
              <Text style={styles.sendBtnText}>SEND</Text>
            </TouchableOpacity>
          </View>
          </>) : null}

        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'flex-end' },
  container: { backgroundColor: '#0A0A0A', borderTopLeftRadius: 20, borderTopRightRadius: 20, height: '75%', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },

  // Header
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.06)' },
  headerTitle: { color: '#FF4136', fontSize: 16, fontWeight: '900', letterSpacing: 1.5 },
  headerSub: { color: 'rgba(255,255,255,0.25)', fontSize: 10, fontFamily: 'monospace', marginTop: 2 },
  closeBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' },
  closeBtnText: { color: 'rgba(255,255,255,0.5)', fontSize: 14, fontWeight: '700' },

  // Messages
  messageList: { flex: 1, paddingHorizontal: 14 },
  emptyState: { padding: 20, alignItems: 'center', marginTop: 20 },
  emptyTitle: { color: '#fff', fontSize: 18, fontWeight: '800', marginBottom: 8 },
  emptyText: { color: 'rgba(255,255,255,0.4)', fontSize: 13, textAlign: 'center', lineHeight: 20 },

  msgRow: { marginVertical: 6, maxWidth: '85%' },
  msgUser: { alignSelf: 'flex-end' },
  msgAssistant: { alignSelf: 'flex-start', maxWidth: '96%' },
  localLabel: {color:'#C5C5C5',fontSize:12,marginBottom:5,marginLeft:8},
  msgText: { padding: 12, borderRadius: 14, fontSize: 14, lineHeight: 20 },
  msgTextUser: { backgroundColor: '#FF4136', color: '#fff', borderBottomRightRadius: 4 },
  msgTextAssistant: { backgroundColor: 'rgba(255,255,255,0.06)', color: '#fff', borderBottomLeftRadius: 4 },

  actionsList: { marginTop: 6 },
  actionCard: { backgroundColor: 'rgba(1,255,112,0.08)', borderWidth: 1, borderColor: 'rgba(1,255,112,0.2)', borderRadius: 8, padding: 8, marginBottom: 4 },
  undoButton: { backgroundColor: 'rgba(255,65,54,0.15)', borderWidth: 1, borderColor: 'rgba(255,65,54,0.4)', borderRadius: 8, padding: 8, marginTop: 4, alignItems: 'center' },
  undoButtonText: { color: '#FF4136', fontSize: 11, fontWeight: '800', letterSpacing: 1, fontFamily: 'monospace' },
  actionType: { color: '#01FF70', fontSize: 9, fontWeight: '800', letterSpacing: 1, fontFamily: 'monospace' },
  actionReason: { color: 'rgba(255,255,255,0.5)', fontSize: 11, marginTop: 2 },

  // Option buttons
  optionsList: { marginTop: 8, gap: 6 },
  optionButton: {
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    borderRadius: 12,
    padding: 12,
  },
  optionButtonRecommended: {
    borderColor: '#FF4136',
    backgroundColor: 'rgba(255,65,54,0.08)',
  },
  optionRecommendedTag: {
    color: '#FF4136',
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 1.5,
    marginBottom: 4,
    fontFamily: 'monospace',
  },
  optionLabel: { color: '#fff', fontSize: 14, fontWeight: '700' },
  optionDesc: { color: '#D0D0D0', fontSize: 13, marginTop: 6, lineHeight: 19 },
  chosenTag: {
    marginTop: 6,
    backgroundColor: 'rgba(1,255,112,0.08)',
    borderRadius: 8,
    paddingVertical: 4,
    paddingHorizontal: 10,
    alignSelf: 'flex-start',
  },
  chosenTagText: { color: '#01FF70', fontSize: 11, fontWeight: '700', fontFamily: 'monospace' },

  loadingRow: { flexDirection: 'row', alignItems: 'center', padding: 12 },
  loadingText: { color: 'rgba(255,255,255,0.3)', fontSize: 12, marginLeft: 8, fontFamily: 'monospace' },

  // Quick Actions
  quickRow: { maxHeight: 44, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.04)' },
  quickContent: { paddingHorizontal: 12, paddingVertical: 8, alignItems: 'center' },
  quickChip: { backgroundColor: 'rgba(255,65,54,0.08)', borderWidth: 1, borderColor: 'rgba(255,65,54,0.2)', borderRadius: 20, paddingVertical: 6, paddingHorizontal: 14, marginRight: 8, height: 30, justifyContent: 'center', flexShrink: 0 },
  quickText: { color: '#FF4136', fontSize: 11, fontWeight: '700' },

  // Input
  inputRow: { flexDirection: 'row', padding: 12, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.06)', alignItems: 'flex-end' },
  input: { flex: 1, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', borderRadius: 16, paddingVertical: 10, paddingHorizontal: 16, color: '#fff', fontSize: 14, marginRight: 8, minHeight: 44, maxHeight: 110, textAlignVertical: 'top' },
  sendBtn: { backgroundColor: '#FF4136', borderRadius: 20, paddingHorizontal: 20, justifyContent: 'center' },
  sendBtnDisabled: { opacity: 0.4 },
  sendBtnText: { color: '#fff', fontSize: 12, fontWeight: '800', letterSpacing: 1 },

  noKeyBanner: { padding: 10, backgroundColor: 'rgba(255,133,27,0.1)', alignItems: 'center' },
  noKeyText: { color: '#FF851B', fontSize: 10, fontFamily: 'monospace' },
});
