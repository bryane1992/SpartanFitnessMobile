import {signOut,deleteAccount,DeleteContext} from '../data/accountLifecycle';
import useSubscriptionStore from '../store/useSubscriptionStore';
import {membershipEvent} from '../data/membershipEvents';
import {inPreview} from '../core/planAccess';
import PlanStartPicker from '../components/PlanStartPicker';
import {localDay, prettyDay} from '../core/planDates';
import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  TextInput,
  Platform,
  KeyboardAvoidingView,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '../data/accountStorage';
import { initDatabase, getWorkoutForDate } from '../data/database';
import useWorkoutStore from '../store/useWorkoutStore';
import {assessmentQuestions} from '../core/fitnessAssessment';
import {canScheduleRun} from '../core/runPlan';

const TOTAL_STEPS = 8;

// ═══════════════════════════════════════════════════════════════
// Step Data
// ═══════════════════════════════════════════════════════════════

const GOALS = [
  { id: 'build_muscle', label: 'Build Muscle', icon: '', desc: 'Hypertrophy, size, and strength gains' },
  { id: 'lose_fat', label: 'Lose Fat', icon: '', desc: 'Burn fat while preserving muscle' },
  { id: 'get_stronger', label: 'Get Stronger', icon: '', desc: 'Increase max lifts and power output' },
  { id: 'endurance', label: 'Improve Endurance', icon: '', desc: 'Cardio, stamina, and work capacity' },
  { id: 'athletic', label: 'Athletic Performance', icon: '', desc: 'Speed, agility, sport-specific training' },
  { id: 'general_fitness', label: 'General Fitness', icon: '', desc: 'Well-rounded health and conditioning' },
];

const EQUIPMENT = [
  { id: 'dumbbells', label: 'Dumbbells', icon: '', desc: 'Adjustable or fixed' },
  { id: 'barbell', label: 'Barbell & Plates', icon: '', desc: 'Olympic or standard bar' },
  { id: 'squat_rack', label: 'Squat Rack', icon: '', desc: 'Power rack or squat stand' },
  { id: 'bench', label: 'Bench', icon: '', desc: 'Flat or adjustable bench' },
  { id: 'pull_up_bar', label: 'Pull-Up Bar', icon: '', desc: 'Bar or rings' },
  { id: 'kettlebell', label: 'Kettlebells', icon: '', desc: 'One or more KBs' },
  { id: 'cables', label: 'Cable Machine', icon: '', desc: 'Cable crossover or pulley' },
  { id: 'machines', label: 'Gym Machines', icon: '', desc: 'Leg press, lat pulldown, etc.' },
  { id: 'bands', label: 'Resistance Bands', icon: '', desc: 'Loop or tube bands' },
  { id: 'cardio_machines', label: 'Cardio Machines', icon: '', desc: 'Rower, bike, treadmill' },
  { id: 'outdoor', label: 'Outdoor Space', icon: '', desc: 'Park, yard, trail access' },
  { id: 'rings', label: 'Gymnastics Rings', icon: '', desc: 'Hanging rings for dips, muscle-ups' },
  { id: 'jump_rope', label: 'Jump Rope', icon: '', desc: 'Speed rope or weighted rope' },
  { id: 'medicine_ball', label: 'Slam Ball', desc: 'Medicine ball rated for slams', icon: '' },
  { id: 'wall_ball', label: 'Wall Ball', icon: '', desc: 'Medicine ball for wall ball shots' },
  { id: 'tire', label: 'Tire', icon: '', desc: 'For tire flips' },
  { id: 'sled', label: 'Sled', icon: '', desc: 'Push/pull sled' },
  { id: 'box', label: 'Plyo Box', desc: '', icon: '' },
  { id: 'battle_ropes', label: 'Battle Ropes', desc: '', icon: '' },
  { id: 'sandbag', label: 'Sandbag', desc: '', icon: '' },
  { id: 'bucket', label: 'Weighted Bucket', desc: '', icon: '' },
  { id: 'rope', label: 'Climbing Rope', desc: '', icon: '' },
  { id: 'ab_wheel', label: 'Ab Wheel', desc: '', icon: '' },
  { id: 'dip_bars', label: 'Dip Bars', desc: '', icon: '' },
  { id: 'monkey_bars', label: 'Monkey Bars', desc: '', icon: '' },
];

const EXPERIENCE = [
  { id: 'beginner', label: 'Beginner', desc: 'New to fitness or returning', icon: '' },
  { id: 'intermediate', label: 'Intermediate', desc: '1-3 years consistent training', icon: '' },
  { id: 'advanced', label: 'Advanced', desc: '3+ years, solid technique', icon: '' },
  { id: 'elite', label: 'Elite', desc: 'Competitive athlete level', icon: '' },
];

const WORKOUT_STYLES = [
  { id: 'hybrid', label: 'Hybrid', desc: 'Strength plus conditioning. Beginners start with paced circuits.' },
  { id: 'traditional', label: 'Traditional Gym', desc: 'Strength and progressive overload without WODs.' },
  { id: 'crossfit', label: 'CrossFit only', desc: 'A dedicated WOD every training day, with a warm-up and cooldown.' },
  { id: 'running', label: 'Running only', desc: 'Run every training day, with no lifting or WODs.' },
  { id: 'bodyweight', label: 'Bodyweight', desc: 'Equipment-free workouts without WODs.' },
  { id: 'custom', label: 'Custom', desc: 'Choose how many days include a timed WOD.' },
];

const EQUIPMENT_PRESETS = {
  full_gym: {
    label: 'Full Gym',
    desc: 'Commercial gym with everything',
    equipment: ['dumbbells', 'barbell', 'squat_rack', 'bench', 'pull_up_bar', 'kettlebell', 'cables', 'machines', 'cardio_machines', 'jump_rope'],
  },
  home_gym: {
    label: 'Home Gym',
    desc: 'Barbell, rack, bench, DBs, KBs',
    equipment: ['dumbbells', 'barbell', 'squat_rack', 'bench', 'pull_up_bar', 'kettlebell'],
  },
  bodyweight: {
    label: 'Bodyweight Only',
    desc: 'No equipment or minimal gear',
    equipment: ['outdoor'],
  },
};

const EXCLUSIONS = [
  { id: 'olympic_lift', label: 'Olympic Lifts', icon: '', desc: 'Clean, snatch, jerk — complex barbell movements' },
  { id: 'max_effort', label: 'Max Effort / 1RM', icon: '', desc: 'Singles and heavy triples near your max' },
  { id: 'running', label: 'Running', icon: '', desc: 'All running movements' },
  { id: 'jumping', label: 'Jumping / Plyo', icon: '', desc: 'Box jumps, jump squats, burpees' },
  { id: 'overhead', label: 'Overhead Work', icon: '', desc: 'Overhead presses, jerks, snatches' },
];

const BODY_COMP_GOALS = [
  { id: 'bulk', label: 'Bulk Up', icon: '', desc: 'Heavy weight, low reps, build mass' },
  { id: 'cut', label: 'Cut Fat', icon: '', desc: 'Higher reps, shorter rest, lean out' },
  { id: 'maintain', label: 'Maintain', icon: '', desc: 'Balanced approach, steady progress' },
  { id: 'endurance', label: 'Endurance', icon: '', desc: 'High rep, stamina focused' },
];

const SESSION_DURATIONS = [
  { id: 30, label: '30 min', desc: 'Quick & intense' },
  { id: 45, label: '45 min', desc: 'Focused session' },
  { id: 60, label: '60 min', desc: 'Standard workout' },
  { id: 90, label: '90 min', desc: 'Full training session' },
  { id: 120, label: '2 hours', desc: 'Extended programming' },
];

const DAYS_OF_WEEK = [
  { id: 0, label: 'Mon', icon: '' },
  { id: 1, label: 'Tue', icon: '' },
  { id: 2, label: 'Wed', icon: '' },
  { id: 3, label: 'Thu', icon: '' },
  { id: 4, label: 'Fri', icon: '' },
  { id: 5, label: 'Sat', icon: '' },
  { id: 6, label: 'Sun', icon: '' },
];

// ═══════════════════════════════════════════════════════════════
// Component
// ═══════════════════════════════════════════════════════════════

export default function Onboarding({ navigation,route }) {
  const editing=!!route?.params?.editing;
  const [step, setStep] = useState(1);

  // Step 1: Goals (multi-select)
  const [selectedGoals, setSelectedGoals] = useState([]);
  // Step 2: Body metrics
  const [sex, setSex] = useState(null);
  const [heightFt, setHeightFt] = useState('');
  const [heightIn, setHeightIn] = useState('');
  const [bodyWeight, setBodyWeight] = useState('');
  const [runningLevel, setRunningLevel] = useState(null); // 'none' | 'beginner' | 'intermediate' | 'strong'
  // Step 3: Experience + working weights
  const [selectedExperience, setSelectedExperience] = useState(null);
  const [assessment,setAssessment] = useState({});
  const [workingWeights, setWorkingWeights] = useState({});
  // Step 4: Equipment
  const [selectedEquipment, setSelectedEquipment] = useState([]);
  const [selectedPreset, setSelectedPreset] = useState(null);
  const [showAdvancedEquip, setShowAdvancedEquip] = useState(false);
  // Step 5: Equipment Details (specific weights)
  const [equipmentDetails, setEquipmentDetails] = useState({});
  // Step 6: Schedule (days + duration)
  const [daysPerWeek, setDaysPerWeek] = useState(null);
  const [trainingDays, setTrainingDays] = useState([]);
  const [sessionDuration, setSessionDuration] = useState(null);
  // Step 7: Preferences (style + body comp + exclusions)
  const [workoutStyles, setWorkoutStyles] = useState([]);
  const [wodDays,setWodDays]=useState(1);
  const [wodOnly,setWodOnly]=useState(false);
  const [exclusions, setExclusions] = useState([]);
  const [bodyCompGoals, setBodyCompGoals] = useState([]);
  // Race date
  const [startChoice,setStartChoice] = useState(null);
  const [planWeeks, setPlanWeeks] = useState(16);
  const [hasRaceDate, setHasRaceDate] = useState(false);
  const [raceMonth, setRaceMonth] = useState('');
  const [raceDay, setRaceDay] = useState('');
  const [raceYear, setRaceYear] = useState('');
  const [raceType, setRaceType] = useState(null);
  // Step 8: AI Notes
  const [additionalNotes, setAdditionalNotes] = useState('');
  const runningAvailable=canScheduleRun({assessment,exclusions,additionalNotes});
  const runningConflict=workoutStyles[0]==='running' && !runningAvailable;

  // Loading state for plan generation
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatingStatus, setGeneratingStatus] = useState('');
  const [planSummary, setPlanSummary] = useState(null);
  const [adjustmentNotes, setAdjustmentNotes] = useState('');
  useEffect(()=>{
    if (!editing) return;
    let active=true;
    AsyncStorage.getItem('userProfile').then(raw=>{
      if (!active || !raw) return;
      const p=JSON.parse(raw);
      setSelectedGoals(p.goals || [p.goal].filter(Boolean));
      setSex(p.sex);setRunningLevel(p.runningLevel);setSelectedExperience(p.experience);
      if (p.heightInches) {
        setHeightFt(String(Math.floor(p.heightInches/12)));
        setHeightIn(String(p.heightInches%12));
      }
      setBodyWeight(String(p.weight || ''));
      setAssessment(p.assessment || {});setWorkingWeights(p.workingWeights || {});
      setSelectedEquipment(p.equipment?.length ? p.equipment : ['outdoor']);setEquipmentDetails(p.equipmentDetails || {});
      setDaysPerWeek(p.trainingDaysPerWeek);setTrainingDays(p.trainingDays || []);
      setSessionDuration(p.sessionDuration);
      const previous=p.workoutStyles || [p.workoutStyle];
      setWorkoutStyles(previous.length===1 && WORKOUT_STYLES.some(w=>w.id===previous[0]) ? previous : ['hybrid']);
      setWodDays(p.wodDaysPerWeek ?? 1);setWodOnly(!!p.wodOnly);
      setExclusions(p.exclusions || []);setBodyCompGoals(p.bodyCompGoals || [p.bodyCompGoal].filter(Boolean));
      setPlanWeeks(p.planWeeks ?? 16);setHasRaceDate(!!p.hasRaceDate);
      if (p.hasRaceDate && p.eventDate) {
        const [y,m,d]=p.eventDate.split('-');
        setRaceYear(y);setRaceMonth(m);setRaceDay(d);setRaceType(p.raceType);
      }
      setAdditionalNotes(p.additionalNotes || '');
    }).catch(()=>{if (active) Alert.alert('Unable to load preferences','Cancel to keep your current plan.');});
    return ()=>{active=false;};
  },[editing]);

  const blockAccount=React.useContext(DeleteContext);
  function accountMenu() {
    Alert.alert('Account','You can sign out or delete this account before finishing setup.',[
      {text:'Cancel',style:'cancel'},
      {text:'Sign out',onPress:()=>signOut().catch(()=>Alert.alert('Could not sign out'))},
      {text:'Delete account',style:'destructive',onPress:()=>Alert.alert('Permanently delete account?',
        'This removes your GritOS account, reports and workouts on this device. Cancel any subscription separately in Apple Settings.',[
          {text:'Cancel',style:'cancel'},
          {text:'Delete permanently',style:'destructive',onPress:()=>deleteAccount(blockAccount).catch(()=>Alert.alert('Deletion incomplete','Reopen GritOS and retry.'))}
        ])}
    ]);
  }
  const isPaid=useSubscriptionStore(s=>s.isPro);
  const previewStart=useWorkoutStore(s=>s.previewStart);
  const generateNewPlan = useWorkoutStore(s => s.generateNewPlan);

  const handleRegenWithAdjustments = async () => {
    // Append adjustments to the notes and regenerate
    const updatedNotes = [additionalNotes, `ADJUSTMENTS: ${adjustmentNotes.trim()}`].filter(Boolean).join('\n');
    setAdditionalNotes(updatedNotes);
    setAdjustmentNotes('');
    setPlanSummary(null);
    setIsGenerating(true);
    setVisibleStep(0);

    try {
      const profileStr = await AsyncStorage.getItem('userProfile');
      const profile = profileStr ? JSON.parse(profileStr) : {};
      profile.additionalNotes = updatedNotes;
      profile.planStartDate = startChoice || localDay();

      const result = await generateNewPlan(profile, setGeneratingStatus);

      const weekPreview = [];
      const startDate = result.startDate;
      for (let d = 0; d < 7; d++) {
        const date = new Date(startDate + 'T12:00:00Z');
        date.setUTCDate(date.getUTCDate() + d);
        const dateStr = date.toISOString().split('T')[0];
        try {
          const workout = await getWorkoutForDate(dateStr,result.planId);
          if (workout) weekPreview.push(workout);
        } catch {}
      }

      setIsGenerating(false);
      setPlanSummary({
        planName: result.planName || 'Your Custom Plan',
        totalWeeks: result.totalWeeks,
        notes: result.programNotes || null,
        daysPerWeek: profile.trainingDaysPerWeek,
        phases: result.phases, ongoing: result.ongoing,
        goals: profile.goals || [profile.goal],
        weekPreview,
      });
    } catch (e) {
      console.error('Error regenerating:', e);
      setIsGenerating(false);
      Alert.alert('Plan Generation Failed', e.message || 'Please try again.');
    }
  };

  const toggleGoal = (id) => {
    if (selectedGoals.includes(id)) {
      setSelectedGoals(selectedGoals.filter(g => g !== id));
    } else {
      setSelectedGoals([...selectedGoals, id]);
    }
  };

  const toggleEquipment = (id) => {
    if (selectedEquipment.includes(id)) {
      setSelectedEquipment(selectedEquipment.filter(e => e !== id));
    } else {
      setSelectedEquipment([...selectedEquipment, id]);
    }
  };

  const toggleExclusion = (id) => {
    if (exclusions.includes(id)) {
      setExclusions(exclusions.filter(e => e !== id));
    } else {
      setExclusions([...exclusions, id]);
    }
  };


  const toggleBodyCompGoal = (id) => {
    if (bodyCompGoals.includes(id)) {
      setBodyCompGoals(bodyCompGoals.filter(g => g !== id));
    } else {
      setBodyCompGoals([...bodyCompGoals, id]);
    }
  };

  const toggleTrainingDay = (id) => {
    if (trainingDays.includes(id)) {
      setTrainingDays(trainingDays.filter(d => d !== id));
    } else if (trainingDays.length < daysPerWeek) {
      setTrainingDays([...trainingDays, id].sort());
    }
  };

  const completeOnboarding = async () => {
    if (runningConflict) {
      Alert.alert('Check your running preferences','Your notes or assessment rule out running. Update your answers or go back and choose a different training style.');
      return;
    }
    setIsGenerating(true);

    try {
      let eventDate = null;
      if (hasRaceDate) {
        eventDate = [raceYear, raceMonth.padStart(2,'0'), raceDay.padStart(2,'0')].join('-');
        const timestamp = Date.parse(eventDate + 'T00:00:00Z');
        if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0,10) !== eventDate) {
          throw new Error('Enter a valid race date.');
        }
      }

      // Calculate BMI
      const totalInches = (parseInt(heightFt) || 0) * 12 + (parseInt(heightIn) || 0);
      const weightNum = parseFloat(bodyWeight) || 0;
      const bmi = totalInches > 0 && weightNum > 0
        ? Math.round((weightNum / (totalInches * totalInches)) * 703 * 10) / 10
        : null;

      const profile = {
        goals: selectedGoals,
        goal: selectedGoals[0] || 'general_fitness',
        sex: sex,
        height: totalInches > 0 ? `${heightFt}'${heightIn}"` : null,
        heightInches: totalInches || null,
        weight: weightNum || null,
        bmi: bmi,
        equipment: selectedEquipment,
        equipmentDetails: equipmentDetails,
        experience: selectedExperience,
        assessment,
        workingWeights: Object.fromEntries(
          Object.entries(workingWeights).filter(([, v]) => v && parseFloat(v) > 0)
        ),
        planStartDate: startChoice || localDay(),
        eventDate, planWeeks: hasRaceDate ? null : planWeeks,
        hasRaceDate: hasRaceDate,
        raceType: hasRaceDate ? raceType : null,
        trainingDaysPerWeek: daysPerWeek,
        trainingDays: trainingDays,
        sessionDuration: sessionDuration,
        workoutStyles: workoutStyles,
        preferenceVersion: 1,
        ...(workoutStyles[0]==='custom' ? {wodDaysPerWeek:Math.min(daysPerWeek,wodDays),wodOnly} : {}),
        workoutStyle: workoutStyles.length === 1 ? workoutStyles[0] : 'hybrid',
        exclusions: exclusions,
        bodyCompGoals: bodyCompGoals,
        bodyCompGoal: bodyCompGoals[0] || 'maintain',
        runningLevel: runningLevel,
        additionalNotes: additionalNotes.trim(),
        createdAt: new Date().toISOString(),
        onboardingVersion: 7,
      };

      // Init database and generate plan
      await initDatabase();

      const result = await generateNewPlan(profile, setGeneratingStatus);

      // Load week 1 workouts for preview
      const weekPreview = [];
      const startDate = result.startDate;
      for (let d = 0; d < 7; d++) {
        const date = new Date(startDate + 'T12:00:00Z');
        date.setUTCDate(date.getUTCDate() + d);
        const dateStr = date.toISOString().split('T')[0];
        try {
          const workout = await getWorkoutForDate(dateStr,result.planId);
          if (workout) weekPreview.push(workout);
        } catch {}
      }

      if (!editing) membershipEvent('preview');
      // Show plan summary before navigating
      setIsGenerating(false);
      setPlanSummary({
        planName: result.planName || 'Your Custom Plan',
        totalWeeks: result.totalWeeks,
        notes: result.programNotes || null,
        daysPerWeek: profile.trainingDaysPerWeek,
        phases: result.phases, ongoing: result.ongoing,
        goals: selectedGoals,
        weekPreview,
      });
    } catch (error) {
      console.error('Error completing onboarding:', error);
      setIsGenerating(false);
      Alert.alert('Plan Generation Failed', error.message || 'Please try again.');
    }
  };

  // ═══════════════════════════════════════════════════════════
  // Render Steps
  // ═══════════════════════════════════════════════════════════

  const renderStep1 = () => (
    <View style={styles.stepContainer}>
      <Text style={styles.stepTitle}>What are your goals?</Text>
      <Text style={styles.stepSubtitle}>Select all that apply</Text>

      <ScrollView showsVerticalScrollIndicator={false} style={styles.optionsScroll}>
        {GOALS.map(goal => (
          <TouchableOpacity
            key={goal.id}
            style={[styles.optionCard, selectedGoals.includes(goal.id) && styles.optionCardSelected]}
            onPress={() => toggleGoal(goal.id)}
          >
            <View style={styles.optionContent}>
              <Text style={[styles.optionLabel, selectedGoals.includes(goal.id) && styles.optionLabelSelected]}>{goal.label}</Text>
              <Text style={styles.optionDesc}>{goal.desc}</Text>
            </View>
            {selectedGoals.includes(goal.id) && <View style={styles.checkMark} />}
          </TouchableOpacity>
        ))}
      </ScrollView>

      <TouchableOpacity
        style={[styles.nextButtonSolo, selectedGoals.length === 0 && styles.nextButtonDisabled]}
        disabled={selectedGoals.length === 0}
        onPress={() => setStep(2)}
      >
        <Text style={styles.nextButtonText}>NEXT</Text>
      </TouchableOpacity>
    </View>
  );

  const renderStep2 = () => (
    <View style={styles.stepContainer}>
      <Text style={styles.stepTitle}>About you</Text>
      <Text style={styles.stepSubtitle}>Helps us tailor weights, cardio, and recovery</Text>

      <ScrollView showsVerticalScrollIndicator={false} style={styles.optionsScroll}>
        <Text style={styles.sectionLabel}>Sex</Text>
        <View style={styles.daysCountRow}>
          {[{ id: 'male', label: 'Male' }, { id: 'female', label: 'Female' }].map(s => (
            <TouchableOpacity
              key={s.id}
              style={[styles.dayCountButton, sex === s.id && styles.dayCountSelected, { width: 100 }]}
              onPress={() => setSex(s.id)}
            >
              <Text style={[styles.dayCountText, sex === s.id && styles.dayCountTextSelected, { fontSize: 16 }]}>{s.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={styles.sectionLabel}>Height</Text>
        <View style={{ flexDirection: 'row', gap: 12, marginBottom: 16 }}>
          <View style={{ flex: 1 }}>
            <TextInput
              style={styles.detailInput}
              placeholder="5"
              placeholderTextColor="rgba(255,255,255,0.2)"
              keyboardType="numeric"
              value={heightFt}
              onChangeText={setHeightFt}
              maxLength={1}
            />
            <Text style={styles.detailUnit}>feet</Text>
          </View>
          <View style={{ flex: 1 }}>
            <TextInput
              style={styles.detailInput}
              placeholder="10"
              placeholderTextColor="rgba(255,255,255,0.2)"
              keyboardType="numeric"
              value={heightIn}
              onChangeText={setHeightIn}
              maxLength={2}
            />
            <Text style={styles.detailUnit}>inches</Text>
          </View>
        </View>

        <Text style={styles.sectionLabel}>Weight</Text>
        <TextInput
          style={styles.detailInput}
          placeholder="175"
          placeholderTextColor="rgba(255,255,255,0.2)"
          keyboardType="numeric"
          value={bodyWeight}
          onChangeText={setBodyWeight}
          maxLength={3}
        />
        <Text style={styles.detailUnit}>lbs</Text>

        <Text style={[styles.sectionLabel, { marginTop: 20 }]}>How far can you comfortably run?</Text>
        {[
          { id: 'none', label: 'Non-runner', desc: 'Rarely or never run' },
          { id: 'beginner', label: 'Under 2 miles', desc: 'Just getting started with running' },
          { id: 'intermediate', label: '2–5 miles', desc: 'Regular runner, comfortable pace' },
          { id: 'strong', label: '5+ miles', desc: 'Strong aerobic base, regular training' },
        ].map(opt => (
          <TouchableOpacity
            key={opt.id}
            style={[styles.optionCard, runningLevel === opt.id && styles.optionCardSelected]}
            onPress={() => setRunningLevel(opt.id)}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.optionLabel}>{opt.label}</Text>
              <Text style={styles.optionDesc}>{opt.desc}</Text>
            </View>
            {runningLevel === opt.id && <View style={styles.checkMark} />}
          </TouchableOpacity>
        ))}
      </ScrollView>

      <View style={styles.buttonRow}>
        <TouchableOpacity style={styles.backButton} onPress={() => setStep(1)}>
          <Text style={styles.backButtonText}>BACK</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.nextButton, (!sex || !heightFt || !bodyWeight || !runningLevel) && styles.nextButtonDisabled]}
          disabled={!sex || !heightFt || !bodyWeight || !runningLevel}
          onPress={() => setStep(3)}
        >
          <Text style={styles.nextButtonText}>NEXT</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  const BENCHMARK_LIFTS = [
    { id: 'bench', label: 'Bench Press', placeholder: 'e.g. 95' },
    { id: 'squat', label: 'Squat', placeholder: 'e.g. 135' },
    { id: 'deadlift', label: 'Deadlift', placeholder: 'e.g. 155' },
    { id: 'overhead_press', label: 'Overhead Press', placeholder: 'e.g. 65' },
    { id: 'row', label: 'Barbell/DB Row', placeholder: 'e.g. 75' },
  ];

  const updateWorkingWeight = (id, value) => {
    setWorkingWeights(prev => ({ ...prev, [id]: value }));
  };

  const renderStep3 = () => (
    <View style={styles.stepContainer}>
      <Text style={styles.stepTitle}>Experience level?</Text>
      <Text style={styles.stepSubtitle}>Be honest — we'll scale everything for you</Text>

      <ScrollView showsVerticalScrollIndicator={false} style={styles.optionsScroll}>
        {EXPERIENCE.map(exp => (
          <TouchableOpacity
            key={exp.id}
            style={[styles.optionCard, selectedExperience === exp.id && styles.optionCardSelected]}
            onPress={() => {
              setSelectedExperience(exp.id);
              if (!['advanced','elite'].includes(exp.id))
                setAssessment(prev=>({...prev,handstandPushUps:undefined,pistolSquats:undefined}));
            }}
          >
            <View style={styles.optionContent}>
              <Text style={[styles.optionLabel, selectedExperience === exp.id && styles.optionLabelSelected]}>{exp.label}</Text>
              <Text style={styles.optionDesc}>{exp.desc}</Text>
            </View>
            {selectedExperience === exp.id && <View style={styles.checkMark} />}
          </TouchableOpacity>
        ))}

        {/* Optional working weights */}
        {selectedExperience && (
          <>
            <Text style={[styles.sectionLabel, {marginTop:24}]}>Your starting point</Text>
            <Text style={styles.sectionDesc}>Optional. Choose what feels comfortable today. Tap again to clear an answer. You can exclude specific movements in Preferences.</Text>
            {assessmentQuestions(assessment,selectedExperience).map(([key,question,options])=>(
              <View key={key} style={{marginTop:16}}>
                <Text style={styles.optionLabel}>{question}</Text>
                <View style={{flexDirection:'row',flexWrap:'wrap',gap:8,marginTop:9}}>
                  {options.map(([id,label])=>{
                    const selected=assessment[key]===id;
                    return <TouchableOpacity key={id} accessibilityRole="button" accessibilityState={{selected}}
                      style={[styles.smallCard,{minHeight:44,width:'auto',paddingHorizontal:12},selected && styles.smallCardSelected]}
                      onPress={()=>setAssessment(prev=>{
                        const next={...prev,[key]:prev[key]===id?undefined:id};
                        const shown=assessmentQuestions(next,selectedExperience);
                        for (const skill of ['muscleUps','handstandPushUps','pistolSquats']) {
                          if (!shown.some(([name])=>name===skill)) delete next[skill];
                        }
                        return next;
                      })}>
                      <Text style={[styles.smallLabel,selected && styles.smallLabelSelected]}>{label}</Text>
                    </TouchableOpacity>;
                  })}
                </View>
              </View>
            ))}
            <Text style={[styles.sectionLabel, { marginTop: 25 }]}>Know your numbers?</Text>
            <Text style={styles.sectionDesc}>Optional — helps us pick the right starting weights. Enter what you can comfortably do for 8-10 reps.</Text>

            {BENCHMARK_LIFTS.map(lift => (
              <View key={lift.id} style={styles.benchmarkRow}>
                <Text style={styles.benchmarkLabel}>{lift.label}</Text>
                <View style={styles.benchmarkInputWrap}>
                  <TextInput
                    style={styles.benchmarkInput}
                    placeholder={lift.placeholder}
                    placeholderTextColor="rgba(255,255,255,0.15)"
                    keyboardType="numeric"
                    value={workingWeights[lift.id] || ''}
                    onChangeText={(v) => updateWorkingWeight(lift.id, v)}
                    maxLength={4}
                  />
                  <Text style={styles.benchmarkUnit}>lb</Text>
                </View>
              </View>
            ))}
          </>
        )}
      </ScrollView>

      <View style={styles.buttonRow}>
        <TouchableOpacity style={styles.backButton} onPress={() => setStep(2)}>
          <Text style={styles.backButtonText}>BACK</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.nextButton, !selectedExperience && styles.nextButtonDisabled]}
          disabled={!selectedExperience}
          onPress={() => setStep(4)}
        >
          <Text style={styles.nextButtonText}>NEXT</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  const selectPreset = (presetKey) => {
    const preset = EQUIPMENT_PRESETS[presetKey];
    setSelectedPreset(presetKey);
    setSelectedEquipment(preset.equipment);
    setShowAdvancedEquip(false);
  };

  const renderStep4 = () => (
    <View style={styles.stepContainer}>
      <Text style={styles.stepTitle}>What equipment do you have?</Text>
      <Text style={styles.stepSubtitle}>Pick your setup</Text>

      <ScrollView showsVerticalScrollIndicator={false} style={styles.optionsScroll}>
        {/* Preset buttons */}
        {Object.entries(EQUIPMENT_PRESETS).map(([key, preset]) => (
          <TouchableOpacity
            key={key}
            style={[styles.presetCard, selectedPreset === key && styles.presetCardSelected]}
            onPress={() => selectPreset(key)}
          >
            <Text style={[styles.presetLabel, selectedPreset === key && styles.presetLabelSelected]}>{preset.label}</Text>
            <Text style={styles.presetDesc}>{preset.desc}</Text>
            {selectedPreset === key ? <Text style={styles.presetCheck}>{'\u2713'}</Text> : null}
          </TouchableOpacity>
        ))}

        {/* Advanced toggle */}
        <TouchableOpacity
          style={styles.advancedToggle}
          onPress={() => setShowAdvancedEquip(!showAdvancedEquip)}
        >
          <Text style={styles.advancedToggleText}>
            {showAdvancedEquip ? 'HIDE ADVANCED OPTIONS \u25B2' : 'CUSTOMIZE EQUIPMENT \u25BC'}
          </Text>
        </TouchableOpacity>

        {/* Full equipment checklist (collapsed by default) */}
        {showAdvancedEquip ? (
          <View>
            {EQUIPMENT.map(equip => (
              <TouchableOpacity
                key={equip.id}
                style={[styles.optionCard, selectedEquipment.includes(equip.id) && styles.optionCardSelected]}
                onPress={() => toggleEquipment(equip.id)}
              >
                <View style={styles.optionContent}>
                  <Text style={[styles.optionLabel, selectedEquipment.includes(equip.id) && styles.optionLabelSelected]}>{equip.label}</Text>
                  <Text style={styles.optionDesc}>{equip.desc}</Text>
                </View>
                {selectedEquipment.includes(equip.id) && <View style={styles.checkMark} />}
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
      </ScrollView>

      <View style={styles.buttonRow}>
        <TouchableOpacity style={styles.backButton} onPress={() => setStep(3)}>
          <Text style={styles.backButtonText}>BACK</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.nextButton, selectedEquipment.length === 0 && styles.nextButtonDisabled]}
          disabled={selectedEquipment.length === 0}
          onPress={() => {
            if (selectedEquipment.some(e => ['barbell', 'kettlebell', 'dumbbells'].includes(e))) {
              setStep(5);
            } else {
              setStep(6);
            }
          }}
        >
          <Text style={styles.nextButtonText}>NEXT</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  const renderStep5 = () => {
    const updateDetail = (equipId, field, value) => {
      setEquipmentDetails(prev => ({
        ...prev,
        [equipId]: { ...(prev[equipId] || {}), [field]: value },
      }));
    };

    return (
      <KeyboardAvoidingView style={styles.stepContainer} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={100}>
        <Text style={styles.stepTitle}>Equipment details</Text>
        <Text style={styles.stepSubtitle}>This helps us scale your workouts perfectly</Text>

        <ScrollView showsVerticalScrollIndicator={false} style={styles.optionsScroll} keyboardShouldPersistTaps="handled">
          {selectedEquipment.includes('barbell') && (
            <View style={styles.detailCard}>
              <Text style={styles.detailLabel}>BARBELL</Text>
              <Text style={styles.detailDesc}>Heaviest your barbell can go (bar + all plates you own)</Text>
              <TextInput
                style={styles.detailInput}
                placeholder="e.g. 110"
                placeholderTextColor="rgba(255,255,255,0.2)"
                keyboardType="numeric"
                value={equipmentDetails.barbell?.maxWeight || ''}
                onChangeText={(v) => updateDetail('barbell', 'maxWeight', v)}
              />
              <Text style={styles.detailUnit}>lbs total (bar + plates)</Text>
            </View>
          )}

          {selectedEquipment.includes('kettlebell') && (
            <View style={styles.detailCard}>
              <Text style={styles.detailLabel}>KETTLEBELLS</Text>
              <Text style={styles.detailDesc}>List each kettlebell you own (comma separated)</Text>
              <TextInput
                style={styles.detailInput}
                placeholder="e.g. 53, 35, 25"
                placeholderTextColor="rgba(255,255,255,0.2)"
                value={equipmentDetails.kettlebell?.weights || ''}
                onChangeText={(v) => updateDetail('kettlebell', 'weights', v)}
              />
              <Text style={styles.detailUnit}>lbs per kettlebell</Text>
            </View>
          )}

          {selectedEquipment.includes('dumbbells') && (
            <View style={styles.detailCard}>
              <Text style={styles.detailLabel}>DUMBBELLS</Text>
              <Text style={styles.detailDesc}>Heaviest dumbbell you own (not your max lift — the actual weight of the dumbbell)</Text>
              <TextInput
                style={styles.detailInput}
                placeholder="e.g. 55"
                placeholderTextColor="rgba(255,255,255,0.2)"
                keyboardType="numeric"
                value={equipmentDetails.dumbbells?.maxWeight || ''}
                onChangeText={(v) => updateDetail('dumbbells', 'maxWeight', v)}
              />
              <Text style={styles.detailUnit}>lbs per hand (max)</Text>
            </View>
          )}
        </ScrollView>

        <View style={styles.buttonRow}>
          <TouchableOpacity style={styles.backButton} onPress={() => setStep(4)}>
            <Text style={styles.backButtonText}>BACK</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.nextButton}
            onPress={() => setStep(6)}
          >
            <Text style={styles.nextButtonText}>NEXT</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    );
  };

  const renderStep6 = () => (
    <View style={styles.stepContainer}>
      <Text style={styles.stepTitle}>Training schedule</Text>
      <Text style={styles.stepSubtitle}>How many days per week?</Text>

      <ScrollView showsVerticalScrollIndicator={false} style={styles.optionsScroll} contentContainerStyle={{ paddingBottom: 16 }}>
        {/* Days per week selector */}
        <View style={styles.daysCountRow}>
          {[3, 4, 5, 6].map(num => (
            <TouchableOpacity
              key={num}
              style={[styles.dayCountButton, daysPerWeek === num && styles.dayCountSelected]}
              onPress={() => { setDaysPerWeek(num); setTrainingDays([]); }}
            >
              <Text style={[styles.dayCountText, daysPerWeek === num && styles.dayCountTextSelected]}>{num}</Text>
              <Text style={[styles.dayCountLabel, daysPerWeek === num && styles.dayCountLabelSelected]}>days</Text>
            </TouchableOpacity>
          ))}
        </View>

        {daysPerWeek && (
          <>
            <Text style={styles.sectionLabel}>
              Pick your {daysPerWeek} training days ({trainingDays.length}/{daysPerWeek})
            </Text>
            <View style={styles.weekDayRow}>
              {DAYS_OF_WEEK.map(day => {
                const selected = trainingDays.includes(day.id);
                const canSelect = selected || trainingDays.length < daysPerWeek;
                return (
                  <TouchableOpacity
                    key={day.id}
                    style={[
                      styles.weekDayButton,
                      selected && styles.weekDaySelected,
                      !canSelect && !selected && styles.weekDayDisabled,
                    ]}
                    disabled={!canSelect && !selected}
                    onPress={() => toggleTrainingDay(day.id)}
                  >
                    <Text style={[styles.weekDayText, selected && styles.weekDayTextSelected]}>
                      {day.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </>
        )}

        {/* Session duration */}
        {daysPerWeek && trainingDays.length === daysPerWeek && (
          <>
            <Text style={[styles.sectionLabel, { marginTop: 20 }]}>How long per session?</Text>
            <View style={[styles.daysCountRow, { flexWrap: 'wrap' }]}>
              {SESSION_DURATIONS.map(dur => (
                <TouchableOpacity
                  key={dur.id}
                  style={[styles.dayCountButton, sessionDuration === dur.id && styles.dayCountSelected, { width: 'auto', paddingHorizontal: 14 }]}
                  onPress={() => setSessionDuration(dur.id)}
                >
                  <Text style={[styles.dayCountText, sessionDuration === dur.id && styles.dayCountTextSelected, { fontSize: 16 }]}>{dur.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </>
        )}
      </ScrollView>

      <View style={styles.buttonRow}>
        <TouchableOpacity style={styles.backButton} onPress={() => {
          if (selectedEquipment.some(e => ['barbell', 'kettlebell', 'dumbbells'].includes(e))) {
            setStep(5);
          } else {
            setStep(4);
          }
        }}>
          <Text style={styles.backButtonText}>BACK</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.nextButton, (trainingDays.length !== daysPerWeek || !sessionDuration) && styles.nextButtonDisabled]}
          disabled={trainingDays.length !== daysPerWeek || !sessionDuration}
          onPress={() => setStep(7)}
        >
          <Text style={styles.nextButtonText}>NEXT</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  const renderStep7 = () => (
    <View style={styles.stepContainer}>
      <Text style={styles.stepTitle}>Training preferences</Text>
      <Text style={styles.stepSubtitle}>How do you like to train?</Text>

      <ScrollView showsVerticalScrollIndicator={false} style={styles.optionsScroll}>
        {runningConflict && <Text style={styles.raceDateWarning}>Running is excluded by your current answers. Choose a different training style or update your answers.</Text>}
        {WORKOUT_STYLES.filter(ws=>ws.id!=='running' || runningAvailable).map(ws => (
          <TouchableOpacity
            key={ws.id}
            style={[styles.optionCard, workoutStyles.includes(ws.id) && styles.optionCardSelected]}
            onPress={() => setWorkoutStyles([ws.id])}
          >
            <View style={styles.optionContent}>
              <Text style={[styles.optionLabel, workoutStyles.includes(ws.id) && styles.optionLabelSelected]}>{ws.label}</Text>
              <Text style={styles.optionDesc}>{ws.desc}</Text>
            </View>
            {workoutStyles.includes(ws.id) && <View style={styles.checkMark} />}
          </TouchableOpacity>
        ))}

        {workoutStyles[0]==='custom' && <>
          <Text style={styles.sectionLabel}>WOD days per week</Text>
          <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>
            {Array.from({length:daysPerWeek+1},(_,i)=>i).map(n=>
              <TouchableOpacity key={n} accessibilityRole="button" accessibilityState={{selected:Math.min(daysPerWeek,wodDays)===n}}
                onPress={()=>setWodDays(n)} style={[styles.dayCountButton,Math.min(daysPerWeek,wodDays)===n && styles.dayCountSelected]}>
                <Text style={styles.dayCountText}>{n}</Text>
              </TouchableOpacity>)}
          </View>
          {wodDays>0 && <TouchableOpacity accessibilityRole="switch" accessibilityState={{checked:wodOnly}}
            onPress={()=>setWodOnly(!wodOnly)} style={[styles.smallCard,wodOnly && styles.smallCardSelected]}>
            <Text style={styles.smallLabel}>{wodOnly?'✓ ':''}Keep WOD days separate from lifting</Text>
          </TouchableOpacity>}
          {wodDays>0 && <Text style={styles.optionDesc}>{wodOnly?'Dedicated sessions with a warm-up and cooldown.':'WODs follow your strength work.'}</Text>}
        </>}
        {/* Body Comp */}
        <Text style={[styles.sectionLabel, { marginTop: 25 }]}>Body composition focus?</Text>
        {BODY_COMP_GOALS.map(bcg => (
          <TouchableOpacity
            key={bcg.id}
            style={[styles.smallCard, bodyCompGoals.includes(bcg.id) && styles.smallCardSelected]}
            onPress={() => toggleBodyCompGoal(bcg.id)}
          >
            <View style={styles.optionContent}>
              <Text style={[styles.smallLabel, bodyCompGoals.includes(bcg.id) && styles.smallLabelSelected]}>{bcg.label}</Text>
              <Text style={styles.optionDesc}>{bcg.desc}</Text>
            </View>
            {bodyCompGoals.includes(bcg.id) && <View style={styles.checkMark} />}
          </TouchableOpacity>
        ))}

        {/* Exclusions */}
        <Text style={[styles.sectionLabel, { marginTop: 25 }]}>Anything to avoid?</Text>
        <Text style={styles.sectionDesc}>Optional — skip movements that don't work for you</Text>
        {EXCLUSIONS.map(ex => (
          <TouchableOpacity
            key={ex.id}
            style={[styles.smallCard, exclusions.includes(ex.id) && styles.smallCardSelected]}
            onPress={() => toggleExclusion(ex.id)}
          >
            <View style={styles.optionContent}>
              <Text style={[styles.smallLabel, exclusions.includes(ex.id) && styles.smallLabelSelected]}>{ex.label}</Text>
              <Text style={styles.optionDesc}>{ex.desc}</Text>
            </View>
            {exclusions.includes(ex.id) && <View style={styles.excludeMark} />}
          </TouchableOpacity>
        ))}

        <PlanStartPicker value={startChoice} onChange={setStartChoice} trainingDays={trainingDays} />

        {/* Race Date */}
        <Text style={[styles.sectionLabel, { marginTop: 25 }]}>Training for a race or event?</Text>
        <Text style={styles.sectionDesc}>Your plan will peak at the right time</Text>

        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
          <TouchableOpacity
            style={[styles.smallCard, { flex: 1 }, !hasRaceDate && styles.smallCardSelected]}
            onPress={() => setHasRaceDate(false)}
          >
            <Text style={[styles.smallLabel, !hasRaceDate && styles.smallLabelSelected]}>No specific date</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.smallCard, { flex: 1 }, hasRaceDate && styles.smallCardSelected]}
            onPress={() => { setHasRaceDate(true); setRaceYear(String(new Date().getFullYear())); }}
          >
            <Text style={[styles.smallLabel, hasRaceDate && styles.smallLabelSelected]}>I have a race date</Text>
          </TouchableOpacity>
        </View>

        {!hasRaceDate && (
          <View style={{marginVertical:16}}>
            <Text style={styles.smallLabel}>Training duration</Text>
            <View style={{flexDirection:'row', flexWrap:'wrap', gap:8, marginVertical:12}}>
              {[3,4,8,12,16,0].map(n => (
                <TouchableOpacity key={n} accessibilityRole="button" accessibilityState={{selected:planWeeks === n}}
                  style={[styles.smallCard, {flexBasis:'30%'}, planWeeks === n && styles.smallCardSelected]} onPress={() => setPlanWeeks(n)}>
                  <Text style={[styles.smallLabel, planWeeks === n && styles.smallLabelSelected]}>{n ? n + ' weeks' : 'Ongoing'}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={{color:'#bbb'}}>Ongoing adds a fresh 12-week block as you approach the end. Your history stays in place.</Text>
          </View>
        )}
        {hasRaceDate ? (
          <View>
            {/* Race Type */}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
              {[
                { id: 'spartan_sprint', label: 'Spartan Sprint' },
                { id: 'spartan_super', label: 'Spartan Super' },
                { id: 'spartan_beast', label: 'Spartan Beast' },
                { id: '5k', label: '5K' },
                { id: '10k', label: '10K' },
                { id: 'half_marathon', label: 'Half Marathon' },
                { id: 'marathon', label: 'Marathon' },
                { id: 'other', label: 'Other' },
              ].map(r => (
                <TouchableOpacity key={r.id}
                  style={[styles.raceChip, raceType === r.id && styles.raceChipSelected]}
                  onPress={() => setRaceType(r.id)}
                >
                  <Text style={[styles.raceChipText, raceType === r.id && styles.raceChipTextSelected]}>{r.label}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Date Input */}
            {raceType && <Text style={styles.sectionDesc}>
              Your schedule and session length limit race training. Review the weekly runs and longest session before relying on this plan for your event.
            </Text>}
            <Text style={styles.sectionDesc}>Race date</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
              <TextInput style={[styles.dateInput, { flex: 1 }]} placeholder="MM" placeholderTextColor="rgba(255,255,255,0.15)"
                value={raceMonth} onChangeText={t => setRaceMonth(t.replace(/[^0-9]/g, '').substring(0, 2))} keyboardType="numeric" maxLength={2} />
              <TextInput style={[styles.dateInput, { flex: 1 }]} placeholder="DD" placeholderTextColor="rgba(255,255,255,0.15)"
                value={raceDay} onChangeText={t => setRaceDay(t.replace(/[^0-9]/g, '').substring(0, 2))} keyboardType="numeric" maxLength={2} />
              <TextInput style={[styles.dateInput, { flex: 1.5 }]} placeholder="YYYY" placeholderTextColor="rgba(255,255,255,0.15)"
                value={raceYear} onChangeText={t => setRaceYear(t.replace(/[^0-9]/g, '').substring(0, 4))} keyboardType="numeric" maxLength={4} />
            </View>

            {raceMonth && raceDay && raceYear?.length === 4 ? (() => {
              const rd = Date.UTC(Number(raceYear), Number(raceMonth) - 1, Number(raceDay));
              const weeksOut = Math.floor((rd - Date.parse(startChoice || localDay())) / (1000 * 60 * 60 * 24 * 7));
              if (weeksOut < 4) return <Text style={styles.raceDateWarning}>Choose a race at least 4 weeks after your plan starts</Text>;
              return <Text style={styles.raceDateInfo}>{weeksOut} weeks until race day — plan will peak at the right time</Text>;
            })() : null}
          </View>
        ) : null}
      </ScrollView>

      <View style={styles.buttonRow}>
        <TouchableOpacity style={styles.backButton} onPress={() => setStep(6)}>
          <Text style={styles.backButtonText}>BACK</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.nextButton, (workoutStyles.length === 0 || runningConflict) && styles.nextButtonDisabled]}
          disabled={workoutStyles.length === 0 || runningConflict}
          onPress={() => setStep(8)}
        >
          <Text style={styles.nextButtonText}>NEXT</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  const renderStep8 = () => (
    <View style={styles.stepContainer}>
      <Text style={styles.stepTitle}>Anything else?</Text>
      <Text style={styles.stepSubtitle}>Add your training notes</Text>

      <ScrollView showsVerticalScrollIndicator={false} style={styles.optionsScroll}>
        <Text style={styles.sectionDesc}>
          These notes stay out of Charlie’s chat. Set equipment, exclusions and training days in your profile to control your plan.
        </Text>
        <TextInput
          style={styles.notesInput}
          placeholder="e.g. Training for a Spartan race in June, bad left knee, hate burpees, want to focus on pull-ups..."
          placeholderTextColor="rgba(255,255,255,0.2)"
          value={additionalNotes}
          onChangeText={setAdditionalNotes}
          multiline
          numberOfLines={5}
          textAlignVertical="top"
        />
      </ScrollView>

      <View style={styles.buttonRow}>
        <TouchableOpacity style={styles.backButton} onPress={() => setStep(7)}>
          <Text style={styles.backButtonText}>BACK</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.buildButton}
          onPress={completeOnboarding}
        >
          <Text style={styles.buildButtonText}>BUILD MY PLAN</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  const GENERATING_STEPS = [
    'Analyzing your goals',
    'Reviewing your equipment',
    'Designing weekly structure',
    'Selecting exercises',
    'Calculating weights & progression',
    'Building multi-week plan',
  ];

  const FLAVOR_TEXTS = [
    'Consulting the swole elves at the round table...',
    'Arguing with the gains goblin about leg day...',
    'Downloading ancient Greek training secrets...',
    'Teaching your dumbbells to respect you...',
    'Politely asking gravity to take it easy on you...',
    'Calculating the exact number of burpees to ruin your day...',
    'Debating whether pizza counts as a recovery meal...',
    'Convincing the squat rack you deserve one more set...',
    'Reviewing your excuse library... denied.',
    'Scheduling rest days you probably won\'t take...',
    'Negotiating with your muscles for one more week...',
    'Cross-referencing gains with the council of bro science...',
    'Warming up the playlist for your PR attempts...',
    'Hiding the foam roller — you won\'t be needing it...',
    'Whispering sweet nothings to your barbell...',
  ];

  const [flavorIndex, setFlavorIndex] = useState(-1); // -1 = show title first

  useEffect(() => {
    if (!isGenerating) { setFlavorIndex(-1); return; }
    // Show title for 3 seconds, then start cycling flavor texts
    const startTimer = setTimeout(() => {
      setFlavorIndex(0);
    }, 3000);
    const interval = setInterval(() => {
      setFlavorIndex(prev => prev < 0 ? 0 : (prev + 1) % FLAVOR_TEXTS.length);
    }, 4500);
    return () => { clearTimeout(startTimer); clearInterval(interval); };
  }, [isGenerating]);

  // Stagger step completions on a timer so it feels alive
  // Last step only completes when plan is actually done (isGenerating goes false)
  const [visibleStep, setVisibleStep] = useState(0);
  const [planReady, setPlanReady] = useState(false);
  const timerRef = useRef(null);

  useEffect(() => {
    if (!isGenerating) {
      if (visibleStep > 0) {
        // Plan finished — check off the last step
        setPlanReady(true);
        setVisibleStep(GENERATING_STEPS.length);
      } else {
        setPlanReady(false);
      }
      return;
    }

    setPlanReady(false);
    // Step delays in ms — only advance to step 5 (index 4), hold there until done
    const delays = [2500, 3500, 5000, 8000, 7000];
    let current = 0;
    const maxTimerStep = GENERATING_STEPS.length - 1; // stop one before last

    const advance = () => {
      current++;
      setVisibleStep(current);
      if (current < maxTimerStep) {
        timerRef.current = setTimeout(advance, delays[current] || 5000);
      }
    };

    timerRef.current = setTimeout(advance, delays[0]);
    return () => clearTimeout(timerRef.current);
  }, [isGenerating]);

  const renderGenerating = () => {
    const completedCount = visibleStep;

    return (
      <View style={styles.generatingContainer}>
        {flavorIndex < 0 ? (
          <>
            <Text style={styles.generatingTitle}>WE ARE BUILDING</Text>
            <Text style={styles.generatingTitle}>YOUR PLAN</Text>
          </>
        ) : (
          <Text style={styles.generatingFlavor}>{FLAVOR_TEXTS[flavorIndex]}</Text>
        )}

        <View style={styles.genProgressBar}>
          <View style={[styles.genProgressFill, { width: `${Math.min(100, (completedCount / 6) * 100)}%` }]} />
        </View>

        <View style={styles.generatingDetails}>
          {GENERATING_STEPS.map((label, i) => {
            const isDone = i < completedCount;
            const isActive = i === completedCount && completedCount < GENERATING_STEPS.length;
            return (
              <View key={i} style={styles.genStepRow}>
                <View style={[styles.genDot, isDone && styles.genDotDone, isActive && styles.genDotActive]}>
                  {isDone ? (
                    <Text style={styles.genCheckText}>{'✓'}</Text>
                  ) : isActive ? (
                    <ActivityIndicator size="small" color="#FF4136" />
                  ) : null}
                </View>
                <Text style={[
                  styles.genStepText,
                  isDone && styles.genStepDone,
                  isActive && styles.genStepActive,
                ]}>{label}</Text>
              </View>
            );
          })}
        </View>
        <Text style={{ color: '#FF4136', fontSize: 12, marginTop: 20, textAlign: 'center' }}>Please don't leave this screen or close the app</Text>
      </View>
    );
  };

  // ═══════════════════════════════════════════════════════════
  // Main Render
  // ═══════════════════════════════════════════════════════════

  if (isGenerating) {
    return (
      <SafeAreaView style={styles.container}>
        {renderGenerating()}
      </SafeAreaView>
    );
  }

  if (planSummary) {
    const visibleDays=planSummary.weekPreview.filter(d=>isPaid||inPreview(d.date,previewStart));
    const goalLabels = {
      build_muscle: 'Build Muscle', lose_fat: 'Lose Fat', get_stronger: 'Get Stronger',
      endurance: 'Endurance', athletic: 'Athletic Performance', general_fitness: 'General Fitness',
    };
    const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

    return (
      <SafeAreaView style={styles.container}>
        <ScrollView contentContainerStyle={styles.summaryContainer}>
          <Text style={styles.summaryTitle}>YOUR PLAN IS READY</Text>
          <Text style={styles.summaryName}>{planSummary.planName}</Text>

          <View style={styles.summaryStats}>
            <View style={styles.summaryStat}>
              <Text style={styles.summaryStatNum}>{planSummary.totalWeeks}</Text>
              <Text style={styles.summaryStatLabel}>WEEKS</Text>
            </View>
            <View style={styles.summaryStat}>
              <Text style={styles.summaryStatNum}>{planSummary.daysPerWeek}</Text>
              <Text style={styles.summaryStatLabel}>DAYS/WK</Text>
            </View>
            <View style={styles.summaryStat}>
              <Text style={styles.summaryStatNum}>{sessionDuration || 60}</Text>
              <Text style={styles.summaryStatLabel}>MIN/DAY</Text>
            </View>
          </View>

          <View style={styles.summaryGoals}>
            {planSummary.goals.map(g => (
              <View key={g} style={styles.summaryGoalChip}>
                <Text style={styles.summaryGoalText}>{goalLabels[g] || g}</Text>
              </View>
            ))}
          </View>

          {/* Week 1 Preview */}
          {visibleDays.length > 0 ? (
            <View style={styles.summaryNotesCard}>
              <Text style={styles.summaryNotesTitle}>WEEK 1 · {prettyDay(visibleDays[0].date)}</Text>
              {visibleDays.map((day, i) => (
                <View key={i} style={styles.previewDay}>
                  <View style={styles.previewDayHeader}>
                    <Text style={styles.previewDayName}>{dayNames[day.day_of_week] || ''}</Text>
                    <Text style={[styles.previewDayTitle, day.is_rest_day && { color: '#444' }]}>
                      {day.title}
                    </Text>
                  </View>
                  {!day.is_rest_day && day.blocks ? (
                    day.blocks.filter(b => !b.name?.toUpperCase().includes('WARM')).map((block, bi) => (
                      <View key={bi} style={styles.previewBlock}>
                        <Text style={styles.previewBlockName}>{block.name}</Text>
                        {(block.exercises || []).map((ex, ei) => (
                          <Text key={ei} style={styles.previewExercise}>
                            {ex.name} — {String(ex.sets)} @ {String(ex.weight || 'BW')}
                          </Text>
                        ))}
                      </View>
                    ))
                  ) : null}
                </View>
              ))}
            </View>
          ) : null}

          {planSummary.notes ? (
            <View style={styles.summaryNotesCard}>
              <Text style={styles.summaryNotesTitle}>COACH NOTES</Text>
              <Text style={styles.summaryNotesText}>
                {typeof planSummary.notes === 'string' ? planSummary.notes : JSON.stringify(planSummary.notes, null, 2)}
              </Text>
            </View>
          ) : null}

          <View style={styles.summaryProgression}>
            <Text style={styles.summaryNotesTitle}>PROGRESSION</Text>
            <Text style={styles.summaryNotesText}>
              {planSummary.ongoing ? 'Ongoing training · current block\n\n' : ''}
              {(planSummary.phases || []).map(p=>
                (p.startWeek===p.endWeek?'Week '+p.startWeek:'Weeks '+p.startWeek+'–'+p.endWeek)+' · '+p.name
              ).join('\n\n')}
              {planSummary.totalWeeks>=6 ? '\n\nEvery fourth week is a recovery week.' : ''}
            </Text>
          </View>

          {/* Adjustment notes */}
          <View style={styles.summaryNotesCard}>
            <Text style={styles.summaryNotesTitle}>WANT CHANGES?</Text>
            <TextInput
              style={styles.notesInput}
              placeholder="e.g. More chest work, swap deadlifts for trap bar, add a second run day..."
              placeholderTextColor="rgba(255,255,255,0.2)"
              value={adjustmentNotes}
              onChangeText={setAdjustmentNotes}
              multiline
              numberOfLines={3}
              textAlignVertical="top"
            />
            {adjustmentNotes.trim().length > 0 ? (
              <TouchableOpacity
                style={[styles.buildButton, { marginTop: 12 }]}
                onPress={handleRegenWithAdjustments}
              >
                <Text style={styles.buildButtonText}>REBUILD WITH CHANGES</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          {!isPaid && <View style={{gap:12,marginVertical:12}}>
            <Text style={{fontSize:20,fontWeight:'800',color:'#fff'}}>Want the full plan?</Text>
            <Text style={{color:'#ccc',lineHeight:21}}>Free includes the first seven plan days, manual logs, GPS runs and exercise demos. Pro and Elite add the rest of your plan, progression and Coach Charlie.</Text>
            <TouchableOpacity style={styles.buildButton}
              onPress={()=>navigation.reset({index:1,routes:[{name:'Main'},{name:'Paywall'}]})}>
              <Text style={styles.buildButtonText}>SEE MEMBERSHIP OPTIONS</Text>
            </TouchableOpacity>
          </View>}
          <TouchableOpacity style={isPaid?styles.buildButton:{alignItems:'center',paddingVertical:16}}
            onPress={()=>editing ? navigation.reset({index:0,routes:[{name:'Main'}]}) : navigation.replace('Main')}>
            <Text style={styles.buildButtonText}>{isPaid?'OPEN MY PLAN':'CONTINUE WITH FREE'}</Text>
          </TouchableOpacity>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <View style={styles.progressBar}>
          <View style={[styles.progressFill, { width: `${(step / TOTAL_STEPS) * 100}%` }]} />
        </View>
        <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}>
          <Text style={styles.stepIndicator}>Step {step} of {TOTAL_STEPS}</Text>
          {editing && <TouchableOpacity onPress={()=>navigation.goBack()} accessibilityRole="button" hitSlop={10}><Text style={{color:'#fff'}}>Cancel</Text></TouchableOpacity>}
          <TouchableOpacity accessibilityRole="button" hitSlop={10} onPress={accountMenu}><Text style={{color:'#ddd'}}>Account</Text></TouchableOpacity>
        </View>
      </View>

      {step === 1 && renderStep1()}
      {step === 2 && renderStep2()}
      {step === 3 && renderStep3()}
      {step === 4 && renderStep4()}
      {step === 5 && renderStep5()}
      {step === 6 && renderStep6()}
      {step === 7 && renderStep7()}
      {step === 8 && renderStep8()}
    </SafeAreaView>
  );
}

// ═══════════════════════════════════════════════════════════════
// Styles
// ═══════════════════════════════════════════════════════════════

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0A0A0A',
  },
  header: {
    padding: 20,
    paddingTop: 40,
  },
  progressBar: {
    height: 6,
    backgroundColor: '#222',
    borderRadius: 3,
    marginBottom: 10,
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#FF4136',
    borderRadius: 3,
  },
  stepIndicator: {
    color: '#666',
    fontSize: 12,
    textAlign: 'center',
    letterSpacing: 1,
  },
  stepContainer: {
    flex: 1,
    padding: 20,
  },
  stepTitle: {
    color: '#fff',
    fontSize: 28,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 8,
  },
  stepSubtitle: {
    color: '#666',
    fontSize: 15,
    textAlign: 'center',
    marginBottom: 20,
  },
  optionsScroll: {
    flex: 1,
  },
  // Equipment presets
  presetCard: {
    backgroundColor: 'rgba(255,255,255,0.03)',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.08)',
    borderRadius: 12,
    padding: 18,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
  },
  presetCardSelected: {
    borderColor: '#FF4136',
    backgroundColor: 'rgba(255,65,54,0.06)',
  },
  presetLabel: {
    color: '#fff',
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: 0.5,
    flex: 1,
  },
  presetLabelSelected: {
    color: '#FF4136',
  },
  presetDesc: {
    color: 'rgba(255,255,255,0.3)',
    fontSize: 11,
    position: 'absolute',
    bottom: 6,
    left: 18,
  },
  presetCheck: {
    color: '#FF4136',
    fontSize: 18,
    fontWeight: '900',
  },
  advancedToggle: {
    paddingVertical: 12,
    alignItems: 'center',
    marginBottom: 8,
  },
  advancedToggleText: {
    color: 'rgba(255,255,255,0.3)',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.5,
    fontFamily: 'monospace',
  },

  optionCard: {
    backgroundColor: '#1A1A1A',
    borderRadius: 14,
    padding: 18,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#222',
  },
  optionCardSelected: {
    borderColor: '#FF4136',
    backgroundColor: '#1F0A0A',
  },
  optionContent: {
    flex: 1,
  },
  optionLabel: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
  optionLabelSelected: {
    color: '#FF4136',
  },
  optionDesc: {
    color: '#666',
    fontSize: 12,
    marginTop: 2,
  },
  checkMark: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#FF4136',
    marginLeft: 8,
  },
  excludeMark: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#FF4136',
    marginLeft: 8,
  },
  smallCard: {
    backgroundColor: '#1A1A1A',
    borderRadius: 12,
    padding: 14,
    marginBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#222',
  },
  smallCardSelected: {
    borderColor: '#FF4136',
    backgroundColor: '#1F0A0A',
  },
  smallLabel: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  smallLabelSelected: {
    color: '#FF4136',
  },
  sectionLabel: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 5,
    marginTop: 5,
  },
  sectionDesc: {
    color: '#666',
    fontSize: 13,
    marginBottom: 12,
  },
  // Equipment details
  detailCard: {
    backgroundColor: '#1A1A1A',
    borderRadius: 14,
    padding: 18,
    marginBottom: 12,
    borderWidth: 2,
    borderColor: '#222',
  },
  detailLabel: {
    color: '#FF4136',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.5,
    marginBottom: 4,
  },
  detailDesc: {
    color: '#666',
    fontSize: 12,
    marginBottom: 12,
  },
  detailInput: {
    backgroundColor: '#111',
    borderWidth: 1,
    borderColor: '#333',
    borderRadius: 10,
    paddingVertical: 14,
    paddingHorizontal: 16,
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
    fontFamily: 'monospace',
  },
  detailUnit: {
    color: '#666',
    fontSize: 11,
    marginTop: 6,
    fontFamily: 'monospace',
  },
  // Benchmark lift inputs
  benchmarkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#1A1A1A',
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 16,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#222',
  },
  benchmarkLabel: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 14,
    fontWeight: '600',
    flex: 1,
  },
  benchmarkInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  benchmarkInput: {
    backgroundColor: '#111',
    borderWidth: 1,
    borderColor: '#333',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
    fontFamily: 'monospace',
    width: 70,
    textAlign: 'center',
  },
  benchmarkUnit: {
    color: '#666',
    fontSize: 12,
    fontFamily: 'monospace',
  },
  notesInput: {
    backgroundColor: '#1A1A1A',
    borderWidth: 2,
    borderColor: '#222',
    borderRadius: 14,
    padding: 16,
    color: '#fff',
    fontSize: 14,
    minHeight: 100,
    lineHeight: 22,
  },
  // Date picker styles
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 15,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#333',
  },
  dividerText: {
    color: '#666',
    fontSize: 11,
    fontWeight: '600',
    marginHorizontal: 10,
    letterSpacing: 1,
  },
  yearRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 12,
    marginBottom: 15,
  },
  yearButton: {
    backgroundColor: '#1A1A1A',
    paddingVertical: 12,
    paddingHorizontal: 30,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#222',
  },
  yearButtonSelected: {
    borderColor: '#FF4136',
    backgroundColor: '#1F0A0A',
  },
  yearText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
  },
  yearTextSelected: {
    color: '#FF4136',
  },
  monthGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'center',
  },
  monthButton: {
    width: '30%',
    backgroundColor: '#1A1A1A',
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#222',
  },
  monthButtonSelected: {
    borderColor: '#FF4136',
    backgroundColor: '#1F0A0A',
  },
  monthButtonDisabled: {
    opacity: 0.3,
  },
  monthText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '600',
  },
  monthTextSelected: {
    color: '#FF4136',
  },
  monthTextDisabled: {
    color: '#444',
  },
  // Training days styles
  daysCountRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 12,
    marginBottom: 25,
    marginTop: 10,
  },
  dayCountButton: {
    width: 70,
    height: 70,
    backgroundColor: '#1A1A1A',
    borderRadius: 35,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#222',
  },
  dayCountSelected: {
    borderColor: '#FF4136',
    backgroundColor: '#1F0A0A',
  },
  dayCountText: {
    color: '#fff',
    fontSize: 24,
    fontWeight: '800',
  },
  dayCountTextSelected: {
    color: '#FF4136',
  },
  dayCountLabel: {
    color: '#666',
    fontSize: 11,
    fontWeight: '600',
  },
  dayCountLabelSelected: {
    color: '#FF4136',
  },
  weekDayRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
    marginTop: 10,
  },
  weekDayButton: {
    width: 44,
    height: 60,
    backgroundColor: '#1A1A1A',
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#222',
  },
  weekDaySelected: {
    borderColor: '#FF4136',
    backgroundColor: '#1F0A0A',
  },
  weekDayDisabled: {
    opacity: 0.3,
  },
  weekDayText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
  weekDayTextSelected: {
    color: '#FF4136',
  },
  // Buttons
  buttonRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 20,
  },
  backButton: {
    flex: 1,
    backgroundColor: '#222',
    paddingVertical: 18,
    borderRadius: 25,
    alignItems: 'center',
  },
  backButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 1,
  },
  nextButton: {
    flex: 2,
    backgroundColor: '#FF4136',
    paddingVertical: 16,
    borderRadius: 25,
    alignItems: 'center',
  },
  nextButtonSolo: {
    backgroundColor: '#FF4136',
    paddingVertical: 16,
    borderRadius: 25,
    alignItems: 'center',
    marginTop: 15,
  },
  nextButtonDisabled: {
    backgroundColor: '#333',
    opacity: 0.5,
  },
  nextButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 1,
  },
  buildButton: {
    flex: 2,
    backgroundColor: '#FF4136',
    paddingVertical: 18,
    borderRadius: 25,
    alignItems: 'center',
  },
  buildButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 1,
  },
  // Generating screen
  generatingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 30,
  },
  generatingTitle: {
    color: '#fff',
    fontSize: 28,
    fontWeight: '900',
    letterSpacing: 2,
    textAlign: 'center',
  },
  genProgressBar: {
    width: '80%',
    height: 4,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 2,
    marginTop: 24,
    marginBottom: 30,
    overflow: 'hidden',
  },
  genProgressFill: {
    height: '100%',
    backgroundColor: '#FF4136',
    borderRadius: 2,
  },
  generatingDetails: {
    width: '100%',
    gap: 16,
    paddingHorizontal: 20,
  },
  genStepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  genDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  genDotDone: {
    borderColor: '#01FF70',
    backgroundColor: 'rgba(1,255,112,0.1)',
  },
  genDotActive: {
    borderColor: '#FF4136',
    backgroundColor: 'rgba(255,65,54,0.1)',
  },
  genCheckText: {
    color: '#01FF70',
    fontSize: 14,
    fontWeight: '800',
  },
  genStepText: {
    color: 'rgba(255,255,255,0.25)',
    fontSize: 15,
    fontWeight: '600',
  },
  genStepDone: {
    color: 'rgba(255,255,255,0.6)',
  },
  genStepActive: {
    color: '#fff',
    fontWeight: '700',
  },
  genLiveStatus: {
    color: '#FF4136',
    fontSize: 12,
    fontFamily: 'monospace',
    marginTop: 24,
    textAlign: 'center',
    letterSpacing: 0.5,
  },
  generatingSubtitle: {
    color: 'rgba(255,255,255,0.3)',
    fontSize: 14,
    marginTop: 20,
    textAlign: 'center',
    lineHeight: 22,
  },
  generatingFlavor: {
    color: '#FF4136',
    fontSize: 16,
    fontWeight: '600',
    fontStyle: 'italic',
    textAlign: 'center',
    marginBottom: 8,
    paddingHorizontal: 16,
    minHeight: 44,
  },
  // Plan summary
  summaryContainer: {
    padding: 24,
    alignItems: 'center',
    paddingBottom: 40,
  },
  summaryTitle: {
    color: '#01FF70',
    fontSize: 14,
    fontWeight: '900',
    letterSpacing: 3,
    marginTop: 40,
    marginBottom: 8,
  },
  summaryName: {
    color: '#fff',
    fontSize: 28,
    fontWeight: '900',
    textAlign: 'center',
    marginBottom: 24,
  },
  summaryStats: {
    flexDirection: 'row',
    gap: 20,
    marginBottom: 20,
  },
  summaryStat: {
    backgroundColor: '#1A1A1A',
    borderRadius: 14,
    padding: 16,
    alignItems: 'center',
    minWidth: 90,
    borderWidth: 1,
    borderColor: '#222',
  },
  summaryStatNum: {
    color: '#FF4136',
    fontSize: 28,
    fontWeight: '900',
  },
  summaryStatLabel: {
    color: '#666',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.5,
    marginTop: 4,
  },
  summaryGoals: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 24,
  },
  summaryGoalChip: {
    backgroundColor: 'rgba(255,65,54,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,65,54,0.3)',
    borderRadius: 20,
    paddingVertical: 6,
    paddingHorizontal: 14,
  },
  summaryGoalText: {
    color: '#FF4136',
    fontSize: 12,
    fontWeight: '700',
  },
  summaryNotesCard: {
    backgroundColor: '#1A1A1A',
    borderRadius: 14,
    padding: 18,
    width: '100%',
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#222',
  },
  summaryNotesTitle: {
    color: '#FF4136',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 1.5,
    marginBottom: 8,
  },
  summaryNotesText: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 14,
    lineHeight: 22,
  },
  summaryProgression: {
    backgroundColor: '#1A1A1A',
    borderRadius: 14,
    padding: 18,
    width: '100%',
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#222',
  },
  // Week preview
  previewDay: {
    marginBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.04)',
    paddingBottom: 12,
  },
  previewDayHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  previewDayName: {
    color: '#FF4136',
    fontSize: 12,
    fontWeight: '900',
    width: 36,
    fontFamily: 'monospace',
  },
  previewDayTitle: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
  previewBlock: {
    marginLeft: 36,
    marginBottom: 6,
  },
  previewBlockName: {
    color: 'rgba(255,255,255,0.3)',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
    marginBottom: 3,
  },
  previewExercise: {
    color: 'rgba(255,255,255,0.5)',
    fontSize: 12,
    lineHeight: 18,
  },
  // Race date
  raceChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  raceChipSelected: {
    backgroundColor: 'rgba(255,65,54,0.1)',
    borderColor: '#FF4136',
  },
  raceChipText: {
    color: 'rgba(255,255,255,0.4)',
    fontSize: 12,
    fontWeight: '600',
  },
  raceChipTextSelected: {
    color: '#FF4136',
  },
  dateInput: {
    backgroundColor: '#1A1A1A',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
    fontFamily: 'monospace',
    textAlign: 'center',
  },
  raceDateInfo: {
    color: '#01FF70',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 4,
  },
  raceDateWarning: {
    color: '#FF851B',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 4,
  },
});
