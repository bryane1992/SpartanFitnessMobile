import { offlineGuides, demoPages } from '../data/offlineGuides';
import { animatedGuides } from '../data/animatedGuides';
import React, { useEffect, useState, useRef } from 'react';
import {useEvent} from 'expo';
import {VideoView, useVideoPlayer} from 'expo-video';
import {setupGuide, controlGuide} from '../core/guidePlayback';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  Image,
  AccessibilityInfo,
  ActivityIndicator,
  Linking, Alert,
} from 'react-native';
import { getExerciseFullById } from '../data/database';

function AnimatedGuide({demo}) {
  const player=useVideoPlayer(demo.video,setupGuide);
  const {isPlaying}=useEvent(player,'playingChange',{isPlaying:player.playing});
  const {status}=useEvent(player,'statusChange',{status:player.status});
  const manual=useRef(false);
  const [rate,setRate]=useState(1);
  const [showPoster,setShowPoster]=useState(true);
  useEffect(()=>{
    let active=true;
    AccessibilityInfo.isReduceMotionEnabled().then(reduced=>{
      if (active && !manual.current && !reduced) player.play();
    }).catch(()=>{});
    const listener=AccessibilityInfo.addEventListener('reduceMotionChanged',reduced=>{
      manual.current=true;
      if (reduced) player.pause();
    });
    return ()=>{active=false;listener.remove();};
  },[player]);
  const failed=status==='error';
  const press=action=>{
    manual.current=true;
    setRate(controlGuide(player,action));
  };
  const button=(action,label,selected=false)=>(
    <TouchableOpacity accessibilityRole="button" accessibilityLabel={label} onPress={()=>press(action)}
      style={{paddingHorizontal:15,minHeight:44,justifyContent:'center',backgroundColor:selected?'#394656':'#202b39',borderRadius:10}}>
      <Text style={{color:'white',fontWeight:'700'}}>{label}</Text>
    </TouchableOpacity>
  );
  return (
    <View style={{backgroundColor:'#101722'}}>
      <View accessible accessibilityLabel={demo.description} style={{width:'100%',aspectRatio:840/870}}>
        {!failed && <VideoView player={player} style={StyleSheet.absoluteFill}
          contentFit="contain" nativeControls={false} onFirstFrameRender={()=>setShowPoster(false)} />}
        {(failed || showPoster) && <Image source={demo.still} style={{width:'100%',height:'100%'}} resizeMode="contain"/>}
      </View>
      {failed ? <Text style={{color:'white',padding:12}}>Video unavailable. Follow the steps below.</Text> :
        <View style={{flexDirection:'row',flexWrap:'wrap',justifyContent:'center',gap:8,padding:10}}>
          {button('toggle',isPlaying?'Pause':'Play')}
          {button('replay','Replay')}
          {button('speed',rate===1?'0.5× speed':'1× speed',rate!==1)}
        </View>}
    </View>
  );
}

function list(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return [];
  try { const items=JSON.parse(value); return Array.isArray(items) ? items.filter(item=>typeof item==='string') : []; }
  catch { return value.startsWith('[') ? [] : [value]; }
}

export default function ExerciseDetailModal({ visible, exerciseId, onClose }) {
  const [exercise, setExercise] = useState(null);
  const [frameMode, setFrameMode] = useState(false);
  useEffect(() => {
    setFrameMode(false);
    setExercise(null);
    if (!visible || !exerciseId) return;
    let active = true;
    getExerciseFullById(exerciseId).then(ex => {
      if (active) setExercise(ex);
    }).catch(() => {
      if (active) setExercise({name:'Exercise unavailable'});
    });
    return () => { active = false; };
  }, [visible, exerciseId]);

  if (!visible) return null;

  const animation = animatedGuides[exercise?.id];
  const guide = offlineGuides[exercise?.id];
  const demo = demoPages[exercise?.id];
  const showFrames = frameMode && Boolean(guide);
  const instructions = showFrames ? guide.instructions
    : animation?.instructions || guide?.instructions || list(exercise?.instructions);
  const targetMuscles = animation?.targets || list(exercise?.target_muscles);
  const secondaryMuscles = animation?.secondary || list(exercise?.secondary_muscles);
  const equipmentRequired = list(exercise?.equipment_required);

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={styles.overlay}>
        <View style={styles.container}>
          {/* Header */}
          <View style={styles.header}>
            <Text style={styles.headerTitle} numberOfLines={2}>
              {exercise ? String(exercise.name).toUpperCase() : 'LOADING...'}
            </Text>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Text style={styles.closeBtnText}>X</Text>
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            {/* Bundled video and stills from the same movement */}
            {animation && guide ? (
              <View style={styles.guideModes}>
                {['Form video', 'Key frames'].map((label, index) => {
                  const selected = showFrames === (index === 1);
                  return (
                    <TouchableOpacity key={label} accessibilityRole="button" accessibilityState={{selected}}
                      onPress={() => setFrameMode(index === 1)}
                      style={[styles.guideOption, selected && styles.guideSelected]}>
                      <Text style={styles.guideLabel}>{label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : null}
            {animation && !showFrames ? <AnimatedGuide key={exercise.id} demo={animation} /> : guide ? (
              <View style={{flexDirection:'row', backgroundColor:'#101722'}}>
                {guide.frames.map((frame,index)=><Image key={index} source={frame}
                  accessibilityLabel={exercise.name+' position '+(index+1)}
                  style={{width:'50%',height:210}} resizeMode="contain" />)}
              </View>
            ) : exercise ? (
              <View style={styles.placeholderGif}>
                <Text style={styles.placeholderText}>{String(exercise.name).toUpperCase()}</Text>
                <Text style={styles.placeholderSub}>{exercise.category || ''}</Text>
                <Text style={styles.placeholderHint}>{demo ? 'Video demonstration below' : 'No demo image available for this exercise'}</Text>
              </View>
            ) : (
              <View style={styles.gifContainer}>
                <ActivityIndicator size="large" color="#FF4136" />
              </View>
            )}

            {exercise ? (
              <>
                {demo ? (
                  <TouchableOpacity accessibilityRole="link" style={{padding:16,backgroundColor:'#242425'}}
                    onPress={()=>Linking.openURL(demo).catch(()=>Alert.alert('Could not open video','Check your connection and try again.'))}>
                    <Text style={{color:'white',fontWeight:'700',textAlign:'center'}}>▶  Watch demo on CrossFit.com  ↗</Text>
                  </TouchableOpacity>
                ) : null}
                {/* Metadata Chips */}
                <View style={styles.chipsRow}>
                  <View style={[styles.chip, styles.chipAccent]}>
                    <Text style={[styles.chipText, styles.chipTextAccent]}>
                      {String(exercise.muscle_group || '').toUpperCase()}
                    </Text>
                  </View>
                  {equipmentRequired.map((eq, i) => (
                    <View key={i} style={styles.chip}>
                      <Text style={styles.chipText}>{String(eq).toUpperCase()}</Text>
                    </View>
                  ))}
                  <View style={styles.chip}>
                    <Text style={styles.chipText}>
                      {exercise.is_compound ? 'COMPOUND' : 'ISOLATION'}
                    </Text>
                  </View>
                  {exercise.difficulty ? (
                    <View style={styles.chip}>
                      <Text style={styles.chipText}>{String(exercise.difficulty).toUpperCase()}</Text>
                    </View>
                  ) : null}
                </View>

                {/* Target Muscles */}
                {targetMuscles.length > 0 ? (
                  <View style={styles.section}>
                    <Text style={styles.sectionTitle}>TARGET MUSCLES</Text>
                    <View style={styles.chipsRow}>
                      {targetMuscles.map((m, i) => (
                        <View key={i} style={styles.muscleChip}>
                          <Text style={styles.muscleChipText}>{String(m).toUpperCase()}</Text>
                        </View>
                      ))}
                    </View>
                  </View>
                ) : null}

                {secondaryMuscles.length > 0 ? (
                  <View style={styles.section}>
                    <Text style={styles.sectionTitle}>SECONDARY MUSCLES</Text>
                    <View style={styles.chipsRow}>
                      {secondaryMuscles.map((m, i) => (
                        <View key={i} style={styles.muscleChip}>
                          <Text style={styles.muscleChipText}>{String(m)}</Text>
                        </View>
                      ))}
                    </View>
                  </View>
                ) : null}

                {/* Description */}
                {exercise.description ? (
                  <View style={styles.section}>
                    <Text style={styles.descriptionText}>{String(exercise.description)}</Text>
                  </View>
                ) : null}

                {/* Instructions */}
                {instructions.length > 0 ? (
                  <View style={styles.section}>
                    <Text style={styles.sectionTitle}>INSTRUCTIONS</Text>
                    {instructions.map((step, i) => {
                      // Strip "Step:N " prefix if present
                      const cleaned = String(step).replace(/^Step:\d+\s*/i, '');
                      return (
                        <View key={i} style={styles.stepRow}>
                          <View style={styles.stepNumber}>
                            <Text style={styles.stepNumberText}>{i + 1}</Text>
                          </View>
                          <Text style={styles.stepText}>{cleaned}</Text>
                        </View>
                      );
                    })}
                  </View>
                ) : null}

                {/* Defaults */}
                <View style={styles.section}>
                  <Text style={styles.sectionTitle}>DEFAULTS</Text>
                  <View style={styles.defaultsRow}>
                    <View style={styles.defaultBox}>
                      <Text style={styles.defaultValue}>{String(exercise.default_sets || '')}</Text>
                      <Text style={styles.defaultLabel}>SETS</Text>
                    </View>
                    <View style={styles.defaultBox}>
                      <Text style={styles.defaultValue}>{String(exercise.default_reps || '')}</Text>
                      <Text style={styles.defaultLabel}>REPS</Text>
                    </View>
                    <View style={styles.defaultBox}>
                      <Text style={styles.defaultValue}>{String(exercise.default_weight || '')}</Text>
                      <Text style={styles.defaultLabel}>LOAD</Text>
                    </View>
                  </View>
                </View>
              </>
            ) : null}

            <View style={{ height: 30 }} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  guideModes: {flexDirection:'row', padding:8, gap:6, backgroundColor:'#101722'},
  guideOption: {flex:1, minHeight:44, alignItems:'center', justifyContent:'center', borderRadius:9},
  guideSelected: {backgroundColor:'#384758'},
  guideLabel: {color:'#fff', fontWeight:'700'},
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.85)',
    justifyContent: 'flex-end',
  },
  container: {
    backgroundColor: '#0A0A0A',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '92%',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.06)',
  },
  headerTitle: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 0.5,
    flex: 1,
    marginRight: 12,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtnText: {
    color: 'rgba(255,255,255,0.5)',
    fontSize: 14,
    fontWeight: '700',
  },

  // GIF
  gifContainer: {
    width: '100%',
    height: 280,
    backgroundColor: '#111',
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholderGif: {
    width: '100%',
    height: 180,
    backgroundColor: 'rgba(255,65,54,0.05)',
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.05)',
  },
  placeholderText: {
    color: 'rgba(255,255,255,0.3)',
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 1,
  },
  placeholderSub: {
    color: 'rgba(255,255,255,0.15)',
    fontSize: 11,
    fontFamily: 'monospace',
    marginTop: 4,
  },
  placeholderHint: {
    color: '#FF4136',
    fontSize: 10,
    fontFamily: 'monospace',
    marginTop: 12,
    letterSpacing: 0.5,
  },

  // Chips
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 14,
    paddingTop: 12,
  },
  chip: {
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 6,
    paddingVertical: 4,
    paddingHorizontal: 10,
    marginRight: 6,
    marginBottom: 6,
  },
  chipAccent: {
    backgroundColor: 'rgba(255,65,54,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,65,54,0.25)',
  },
  chipText: {
    color: 'rgba(255,255,255,0.5)',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
    fontFamily: 'monospace',
  },
  chipTextAccent: {
    color: '#FF4136',
  },

  // Sections
  section: {
    paddingHorizontal: 14,
    marginTop: 16,
  },
  sectionTitle: {
    color: 'rgba(255,255,255,0.3)',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.5,
    marginBottom: 8,
  },

  descriptionText: {
    color: 'rgba(255,255,255,0.55)',
    fontSize: 13,
    lineHeight: 20,
  },

  // Muscles
  muscleChip: {
    backgroundColor: 'rgba(1,255,112,0.06)',
    borderRadius: 5,
    paddingVertical: 3,
    paddingHorizontal: 8,
    marginRight: 6,
    marginBottom: 6,
  },
  muscleChipText: {
    color: 'rgba(1,255,112,0.6)',
    fontSize: 10,
    fontWeight: '600',
    fontFamily: 'monospace',
  },

  // Instructions
  stepRow: {
    flexDirection: 'row',
    marginBottom: 10,
    alignItems: 'flex-start',
  },
  stepNumber: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(255,65,54,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    marginTop: 1,
  },
  stepNumberText: {
    color: '#FF4136',
    fontSize: 11,
    fontWeight: '800',
    fontFamily: 'monospace',
  },
  stepText: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 13,
    lineHeight: 20,
    flex: 1,
  },

  // Defaults
  defaultsRow: {
    flexDirection: 'row',
  },
  defaultBox: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.03)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    borderRadius: 8,
    padding: 12,
    marginRight: 8,
    alignItems: 'center',
  },
  defaultValue: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '800',
    fontFamily: 'monospace',
  },
  defaultLabel: {
    color: 'rgba(255,255,255,0.25)',
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1,
    marginTop: 4,
  },
});
