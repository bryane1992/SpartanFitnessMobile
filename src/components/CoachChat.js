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
  Share,
  Switch,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '../data/accountStorage';
import { requestCoachIntent } from '../data/coachApi';
import { saveCoachMessage, getCoachMessages, getActiveInjuries, getWorkoutForDate, getRecentActualWeights, getFullPlanContext, getPlanRationales, getWodsFromDb, getWodByName } from '../data/database';
import { commitChoice, recoverReviewedFlag, undoChoice } from '../core/coachHarness';
import { resolveChoice, historyText } from '../core/coachFollowup';
import { clarifyChoice } from '../core/coachTurn';
import { prepareChatTurn } from '../core/semanticCoach';
import { coachReport, decisionRecord, failureCode } from '../core/coachDiagnostics';
import { sendCoachReport } from '../data/coachReports';
import {replacementPool,replacements} from '../core/exerciseOptions';
import {recordedExercise} from '../core/planAccess';
import { catalogSlot } from '../core/benchmarkPlan';
import { localDay, addDays } from '../core/planDates';
import { asksForWorkout, directSessionRequest, missingCoachDay, readCoachDay, workoutBrief } from '../core/coachDay';
import { dayLabel } from '../core/daySwaps';
import useWorkoutStore from '../store/useWorkoutStore';
import { buildExerciseMenu } from '../core/menuBuilder';
import { detectArchetype, adjustArchetypeForEquipment } from '../core/archetypes';

const QUICK_ACTIONS = [
  { label: 'Recovery workout', shortcut: {intent:'session',kind:'mobility'}, prompt: 'Build a recovery workout for today' },
  { label: 'Today’s workout', prompt: 'What is my workout for today?' },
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

export default function CoachChat({ visible, onClose, planId, sessionId, focus, onChangeDay, onConsumeTurn, onOpenWorkout }) {
  const {date,today,other,turn}=focus;
  const [workout,setWorkout]=useState(null);
  const [messages, setMessages] = useState([]);
  const [inputText, setInputText] = useState('');
  const [keyboardOpen,setKeyboardOpen]=useState(false);
  const [report,setReport]=useState(null);
  const reporting=useRef(false);
  const [isLoading, setIsLoading] = useState(false);
  const [undoStack, setUndoStack] = useState([]);
  const busy = useRef(false);
  const [ready,setReady] = useState(false);
  const scrollRef = useRef(null);
  const mountedRef = useRef(true);
  const tier = require('../store/useSubscriptionStore').default(s => s.tier);
  const presentPaywall = require('../store/useSubscriptionStore').default(s => s.presentPaywall);
  const canUseCoach = tier !== 'free';

  useEffect(()=>{
    if (!visible) { setKeyboardOpen(false); return; }
    const ios=Platform.OS==='ios';
    const show=Keyboard.addListener(ios?'keyboardWillShow':'keyboardDidShow',()=>setKeyboardOpen(true));
    const hide=Keyboard.addListener(ios?'keyboardWillHide':'keyboardDidHide',()=>setKeyboardOpen(false));
    return ()=>{show.remove();hide.remove();};
  },[visible]);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (busy.current) return;
    if (!visible || !canUseCoach) { setReady(false); return; }
    let active=true;
    setReady(false);
    Promise.all([readCoachDay(planId,date),getCoachMessages(sessionId)]).then(([current,rows])=>{
      if (!active) return;
      setWorkout(current);
      setMessages(rows.map(({role,content,actions},i)=>{
        if (role==='assistant' && actions) {
          try {
            const saved=JSON.parse(actions);
            if(saved.version===1 && (i!==rows.length-1 || !saved.options?.length))
              return {role,content,options:saved.options,limits:saved.limits,signal:saved.signal,fallback:saved.fallback,diagnostic:saved.diagnostic};
            if(saved.version===1 && current && saved.context?.today===localDay() &&
                JSON.stringify(saved.context.workout)===JSON.stringify(current)) return {role,content,...saved};
            if(saved.version===1) return {role,content:'Workout changed. Ask for fresh options.',diagnostic:saved.diagnostic};
          } catch {}
        }
        return {role,content};
      }));
      setReady(true);
    }).catch(()=>{
      if(active) setMessages([{role:'assistant',content:'I couldn’t load your workout and chat. Close Charlie and try again. Your plan is unchanged.'}]);
    });
    return ()=>{active=false;};
  },[sessionId,visible,canUseCoach]);

  useEffect(()=>{
    if(!ready || !visible || !canUseCoach || busy.current) return;
    const store=useWorkoutStore.getState();
    if (turn) {
      onConsumeTurn();
      if (turn.planId===planId && date===localDay()) sendMessage(turn.text,turn.shortcut,true);
    } else if(store.pendingCoachMessage) {
      const message=store.pendingCoachMessage;
      store.clearPendingCoachMessage();
      if (message.kind==='mobility') {
        if (message.dayId===workout?.id) sendMessage('Show recovery workouts for this rest day',{intent:'session',kind:'mobility'});
      } else sendMessage(message);
    }
  },[ready,visible,canUseCoach,turn]);

  const sendMessage = async (text,shortcut,forwarded=false) => {
    if (!text.trim() || !ready || !canUseCoach || busy.current || isLoading) return;
    Keyboard.dismiss();
    const todayStr=localDay();
    const saysToday=/\btoday(?:['’]?s)?\b/i.test(text);
    if (today!==todayStr) {
      if (saysToday && date!==todayStr) return onChangeDay(todayStr,{text,shortcut});
      onChangeDay(todayStr);
      Alert.alert('It’s a new day','Check today’s workout and send your request again. Nothing changed.');
      return;
    }
    if (date!==todayStr && saysToday) {
      onChangeDay(todayStr,{text,shortcut});
      return;
    }

    // A request forwarded from a different date cannot confirm unseen options.
    const pending=forwarded ? null : messages[messages.length-1];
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
        const diagnostic=decisionRecord('choice','clarify',{reply:pending});
        await saveCoachMessage(sessionId,'assistant',content,{version:1,context:pending.context,options:pending.options,signal:pending.signal,diagnostic});
        setMessages(prev=>[...prev,{...pending,content,diagnostic}]);
        return;
      }

      const state=useWorkoutStore.getState();
      if (state.currentPlanId!==planId || state.isGenerating) throw Error('Schedule changed');
      // The selected date in the Workout tab is only a view. Resolve this
      // conversation's actual day again for every request, including follow-ups.
      const workout=await readCoachDay(planId,date);
      if (!mountedRef.current) return;
      setWorkout(workout);
      if (asksForWorkout(text) || !workout) {
        const content=workout ? workoutBrief(workout,todayStr) : missingCoachDay(state,date,todayStr);
        const diagnostic=decisionRecord('shortcut','reply',{intent:'answer',workout});
        await saveCoachMessage(sessionId,'assistant',content,{version:1,diagnostic});
        setMessages(prev=>[...prev,{role:'assistant',content,diagnostic}]);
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

      const alternatives = {};
      if (workout && !workout.is_completed && workout.focus!=='mobility') {
        const pool=replacementPool(parsedProfile);
        const used=workout.blocks.flatMap(b=>b.exercises.map(e=>e.exercise_id));
        for (const block of workout.blocks) {
          if (block.is_amrap || block.has_gps) continue;
          for (const ex of block.exercises) {
            if (recordedExercise(ex)) continue;
            const matches=replacements(ex.exercise_id,pool,used);
            if (matches.length) alternatives[ex.id]=matches.map(({id,name})=>({id,name}));
          }
        }
      }

      // Load plan rationales for coach awareness
      let rationales = null;
      try { rationales=await getPlanRationales(planId); } catch {}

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
      let weekSchedule = [];
      let tomorrowWorkout = null;
      try {
        const { getDatabase: getDb } = require('../data/database');
        const db = await getDb();
        // Get 7 days starting from today
        weekSchedule = await db.getAllAsync(
          `SELECT date, title, is_rest_day FROM plan_days WHERE plan_id = ? AND date >= ? ORDER BY date LIMIT 7`,
          [planId,todayStr]
        );
        // Tomorrow's full workout for detailed context
        const next=weekSchedule.find(d=>d.date===addDays(todayStr,1));
        if (next) tomorrowWorkout = await getWorkoutForDate(next.date,planId);
      } catch {}

      let recentActualWeights = [];
      try { recentActualWeights = await getRecentActualWeights(); } catch {}

      let fullPlanContext = [];
      try {
        fullPlanContext = await getFullPlanContext(planId);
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

      const local=shortcut?.intent==='swap_days' ? {...shortcut,source:workout.date} : shortcut || directSessionRequest(text);
      const reply=await prepareChatTurn(context,text.trim(),messages,onFallback=>requestCoachIntent(
        newMessages.slice(-8).map(m=>({role:m.role,content:historyText(m)})),context,tier,onFallback
      ),local);
      if (!mountedRef.current) return;
      const {content,options,context:compact,signal,fallback,diagnostic,limits}=reply;
      await saveCoachMessage(sessionId,'assistant',content,{version:1,options,context:compact,signal,fallback,diagnostic,limits});
      setMessages(prev=>[...prev,{role:'assistant',content,options,context:compact,signal,fallback,diagnostic,limits}]);
    } catch (e) {
      if (!mountedRef.current) return;
      const msg = e.message || '';
      const content = msg==='Schedule changed' ? 'Your plan is changing. Please try again when it finishes.'
        : msg.includes('401') || msg.includes('authenticated')
        ? 'I couldn’t verify your coach session. Check your sign-in and try again.'
        : msg.includes('403') || msg.includes('Pro subscription')
        ? 'AI Coach requires a Pro subscription. Upgrade in Settings to unlock.'
        : msg.includes('429') || msg.includes('limit')
        ? 'AI allowance used for the last 7 days. Try again later as older requests roll off.'
        : 'Having trouble connecting. Try again in a moment.';
      const diagnostic=decisionRecord(shortcut?'shortcut':'request','failed',{reason:failureCode(e)});
      await saveCoachMessage(sessionId,'assistant',content,{version:1,diagnostic}).catch(()=>{});
      setMessages(prev=>[...prev,{role:'assistant',content,diagnostic}]);
    } finally {
      busy.current=false;
      if (mountedRef.current) setIsLoading(false);
    }
  };

  const handleChoice = async (option, index, reply) => {
    if (busy.current || !ready) return;
    Keyboard.dismiss();
    if (today!==localDay()) {
      onChangeDay(localDay());
      Alert.alert('It’s a new day','Ask for fresh options. Nothing changed.');
      return;
    }
    busy.current=true;
    setIsLoading(true);
    try {
      let content,diagnostic;
      if (reply) {
        await saveCoachMessage(sessionId,'user',reply,null);
        setMessages(prev=>[...prev,{role:'user',content:reply}]);
      }
      if (!option) {
        const receipt=undoStack[undoStack.length-1];
        diagnostic=await undoChoice(receipt,sessionId);
        setUndoStack(prev=>prev.slice(0,-1));
        content=receipt.undoContent;
      } else if (!option.actions.length) {
        content=workout?.is_rest_day ? 'Kept your rest day. Nothing scheduled.' : 'Kept this workout unchanged.';
        diagnostic=decisionRecord('choice','kept');
        await saveCoachMessage(sessionId,'assistant',content,{version:1,diagnostic});
      } else {
        const ctx=messages[index].context;
        if (ctx.today!==localDay() || ctx.workout.date!==date || ctx.workout.plan_id!==planId ||
            planId!==useWorkoutStore.getState().currentPlanId)
          throw new Error('Schedule changed');
        const receipt=await commitChoice(option.actions,messages[index].context,sessionId);
        setUndoStack(prev=>[...prev.slice(-4),receipt]);
        content=receipt.content;
        diagnostic=receipt.diagnostic;
      }
      setMessages(prev=>[...prev,{role:'assistant',content,diagnostic}]);
      const store=useWorkoutStore.getState();
      await store.loadTodayWorkout();
      await store.loadPlanOverview();
      setWorkout(await readCoachDay(planId,date).catch(()=>null));
    } catch (error) {
      const failedSession=option?.actions?.some(action=>action.type==='replaceSession');
      const failedSwap=option?.actions?.some(action=>['swapDay','moveAndRest','restToday'].includes(action.type));
      const content=failedSession ? 'I couldn’t confirm this session. Tap “New workout” for options based on your latest plan.' : failedSwap
        ? 'I couldn’t confirm this swap. A workout, its neighbors, or your logged sets may have changed. Tap “Swap days” to check again.'
        : 'I couldn’t confirm this change. Check the workout and ask for fresh options.';
      const diagnostic=decisionRecord('choice',option?'save_failed':'undo_failed',{selected:option?.actions,reason:failureCode(error)});
      await saveCoachMessage(sessionId,'assistant',content,{version:1,diagnostic}).catch(()=>{});
      setMessages(prev=>[...prev,{role:'assistant',content,diagnostic}]);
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

  const preview=report && coachReport(messages,report.index,report.includeText,report.note);
  const shareReport=async upload=>{
    if (!report || reporting.current) return;
    reporting.current=true;
    setReport({...report,sending:true});
    try {
      if (upload) {
        const reference=await sendCoachReport(preview,report.includeText);
        setReport({...report,reference,sending:false});
      } else {
        await Share.share({message:preview});
        setReport({...report,sending:false});
      }
    } catch {
      setReport({...report,sending:false});
      Alert.alert(upload?'Couldn’t confirm delivery':'Couldn’t share the report',
        'Your workout is unchanged. You can copy the preview or try again later.');
    } finally { reporting.current=false; }
  };
  const close=()=>{
    if (reporting.current) return;
    Keyboard.dismiss();
    if (report) setReport(null);
    else onClose();
  };

  const latest=messages[messages.length-1];
  const alternate=date===today ? other : today;
  const targetName=workout?.is_rest_day ? 'Rest day' : workout?.title;
  const dayTitle=date===today ? 'Today' : dayLabel(date);
  const firstAction=latest?.options?.[0]?.actions?.[0];
  const oneRestChoice=latest?.options?.length===3 && (firstAction?.type==='restToday' ||
    (firstAction?.type==='swapDay' && latest.context?.swapTargets?.[firstAction.date2]?.is_rest_day));
  const showFromStart=latest?.role==='assistant' && (latest.options?.length || latest.content.includes('\n\n'));

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={close}>
      <SafeAreaProvider style={styles.backdrop}>
        <KeyboardAvoidingView
          style={styles.overlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
        <SafeAreaView
          edges={keyboardOpen ? ['top','left','right'] : ['bottom','left','right']}
          style={[styles.container,keyboardOpen && styles.expanded]}
        >
          {/* Header */}
          <View style={styles.header}>
            <View style={{flex:1,marginRight:8}}>
              <Text style={styles.headerTitle}>{report?'REPORT ISSUE':'COACH CHARLIE'}</Text>
              <Text numberOfLines={1} style={styles.headerSub}>{report?'Coach Charlie':!canUseCoach?'Powered by Claude':
                [dayTitle,ready && targetName].filter(Boolean).join(' · ')}</Text>
            </View>
            {!report && canUseCoach && ready && workout && onOpenWorkout ? (
              <TouchableOpacity accessibilityRole="button" accessibilityLabel={'Open workout for '+dayTitle}
                disabled={isLoading} onPress={onOpenWorkout} style={{padding:10,marginRight:8}}>
                <Text style={styles.quickText}>Open</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity onPress={close} accessibilityLabel={report?'Close report':'Close coach'} style={styles.closeBtn}>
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
          {canUseCoach && report ? (
            <ScrollView style={styles.messageList} contentContainerStyle={{paddingVertical:16,gap:14}} keyboardShouldPersistTaps="handled">
              {report.reference ? (<>
                <Text style={styles.reportTitle}>Report received</Text>
                <Text style={styles.reportHint}>Give this reference to GritOS support to find your report.</Text>
                <Text selectable style={styles.reportPreview}>{report.reference}</Text>
                <TouchableOpacity style={styles.reportSubmit} onPress={close}><Text style={styles.reportTitle}>Back to Charlie</Text></TouchableOpacity>
              </>) : (<>
                <Text style={styles.reportHint}>Review exactly what you’ll share. Sending to GritOS attaches this report to your account for support. It may include soreness or injury information.</Text>
                <TextInput style={styles.reportNote} value={report.note} editable={!report.sending}
                  placeholder="What did you expect? (optional)" placeholderTextColor="#ABABAB"
                  multiline maxLength={500} onChangeText={note=>setReport({...report,note})}/>
                <View style={styles.reportToggle}>
                  <Text style={styles.reportTitle}>Include this chat exchange</Text>
                  <Switch accessibilityLabel="Include this chat exchange" disabled={report.sending} value={report.includeText}
                    onValueChange={includeText=>setReport({...report,includeText})} />
                </View>
                <Text style={styles.reportHint}>Preview</Text>
                <Text selectable style={styles.reportPreview}>{preview}</Text>
                <TouchableOpacity disabled={report.sending} style={styles.reportSubmit} onPress={()=>shareReport(true)}>
                  {report.sending?<ActivityIndicator color="#FFF"/>:<Text style={styles.reportTitle}>Send to GritOS</Text>}
                </TouchableOpacity>
                <TouchableOpacity disabled={report.sending} style={styles.optionButton} onPress={()=>shareReport(false)}>
                  <Text style={styles.reportTitle}>Copy or share…</Text>
                </TouchableOpacity>
              </>)}
            </ScrollView>
          ) : canUseCoach ? (<><ScrollView
            ref={scrollRef}
            style={styles.messageList}
            keyboardDismissMode={Platform.OS==='ios'?'interactive':'on-drag'}
            keyboardShouldPersistTaps="handled"
            onLayout={()=>{if (keyboardOpen && !showFromStart) scrollRef.current?.scrollToEnd({animated:false});}}
            onContentSizeChange={() => { if (!showFromStart) scrollRef.current?.scrollToEnd({ animated: true }); }}
          >
            {!ready && !messages.length ? <ActivityIndicator color="#FF4136" style={{marginTop:24}}/> : null}
            {ready && messages.length === 0 ? (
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
                {ready && i === messages.length-1 && msg.options?.length > 0 ? (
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
                {msg.role==='assistant' && !isLoading ? (
                  <TouchableOpacity accessibilityRole="button" style={styles.reportLink}
                    onPress={()=>setReport({index:i,includeText:false,note:''})}>
                    <Text style={styles.reportLinkText}>Report issue</Text>
                  </TouchableOpacity>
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
          {!keyboardOpen && <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} style={styles.quickRow} contentContainerStyle={styles.quickContent}>
            {alternate ? <TouchableOpacity style={styles.quickChip} disabled={!ready || isLoading}
              onPress={()=>onChangeDay(alternate)}>
              <Text style={styles.quickText}>{alternate===today?'Back to today':'Use '+dayLabel(alternate)}</Text>
            </TouchableOpacity> : null}
            {QUICK_ACTIONS.map((qa, i) => (
              <TouchableOpacity key={i} style={styles.quickChip} disabled={!ready || isLoading}
                onPress={qa.review ? reviewFlags : () => sendMessage(
                  qa.shortcut && date!==today ? qa.prompt.replace('for today','for this day') : qa.prompt,qa.shortcut)}>
                <Text style={styles.quickText}>{qa.label}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>}

          {/* Input */}
          <View style={styles.inputRow}>
            <TextInput
              style={styles.input}
              placeholder="Ask your coach..."
              placeholderTextColor="rgba(255,255,255,0.2)"
              value={inputText}
              onChangeText={setInputText}
              onSubmitEditing={event => sendMessage(event.nativeEvent.text)}
              returnKeyType="send"
              multiline={true}
              submitBehavior="blurAndSubmit"
            />
            <TouchableOpacity
              style={[styles.sendBtn, (!ready || !inputText.trim() || isLoading) && styles.sendBtnDisabled]}
              accessibilityRole="button"
              accessibilityLabel="Send message"
              onPress={() => sendMessage(inputText)}
              disabled={!ready || !inputText.trim() || isLoading}
            >
              <Text style={styles.sendBtnText}>SEND</Text>
            </TouchableOpacity>
          </View>
          </>) : null}

        </SafeAreaView>
        </KeyboardAvoidingView>
      </SafeAreaProvider>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)' },
  overlay: { flex: 1, justifyContent: 'flex-end' },
  container: { backgroundColor: '#0A0A0A', borderTopLeftRadius: 20, borderTopRightRadius: 20, height: '85%', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  expanded: { height:'auto', flex:1 },

  // Header
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.06)' },
  headerTitle: { color: '#FF4136', fontSize: 16, fontWeight: '900', letterSpacing: 1.5 },
  headerSub: { color: '#C6C6C6', fontSize: 13, marginTop: 4 },
  closeBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' },
  closeBtnText: { color: 'rgba(255,255,255,0.5)', fontSize: 14, fontWeight: '700' },

  // Messages
  messageList: { flex: 1, paddingHorizontal: 14 },
  reportLink: {alignSelf:'flex-start',paddingHorizontal:10,paddingVertical:9},
  reportLinkText: {color:'#ADADAD',fontSize:12},
  reportTitle: {color:'#FFF',fontSize:15,fontWeight:'700',flexShrink:1},
  reportHint: {color:'#CACACA',fontSize:14,lineHeight:20},
  reportNote: {color:'#FFF',fontSize:15,minHeight:68,padding:12,backgroundColor:'#212121',borderRadius:10},
  reportToggle: {flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8},
  reportPreview: {color:'#E6E6E6',fontSize:14,lineHeight:21,backgroundColor:'#1B1B1B',padding:14,borderRadius:10},
  reportSubmit: {alignItems:'center',backgroundColor:'#BE291F',borderRadius:10,padding:15},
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
  input: { flex: 1, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', borderRadius: 18, paddingVertical: 12, paddingHorizontal: 14, color: '#fff', fontSize: 16, marginRight: 8, minHeight: 48, maxHeight: 96, textAlignVertical: 'top' },
  sendBtn: { backgroundColor: '#CC3027', borderRadius: 24, minHeight: 48, minWidth: 80, paddingHorizontal: 14, paddingVertical: 10, alignItems: 'center', justifyContent: 'center' },
  sendBtnDisabled: { opacity: 0.4 },
  sendBtnText: { color: '#fff', fontSize: 15, fontWeight: '800', letterSpacing: 0.5 },

  noKeyBanner: { padding: 10, backgroundColor: 'rgba(255,133,27,0.1)', alignItems: 'center' },
  noKeyText: { color: '#FF851B', fontSize: 10, fontFamily: 'monospace' },
});
