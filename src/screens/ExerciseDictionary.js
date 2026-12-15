import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { animatedGuides } from '../data/animatedGuides';
import { seedExercises } from '../data/exerciseSeed';
import { getDatabase } from '../data/database';
import ExerciseDetailModal from '../components/ExerciseDetailModal';

const API_BASE = 'https://exercisedb-api.vercel.app/api/v1';

const localVideos=seedExercises().filter(e=>animatedGuides[e.id]).sort((a,b)=>a.name.localeCompare(b.name));
const MUSCLE_FILTERS = [
  { id: 'all', label: 'ALL' },
  { id: 'videos', label: 'FORM VIDEOS' },
  { id: 'chest', label: 'CHEST' },
  { id: 'back', label: 'BACK' },
  { id: 'legs', label: 'LEGS' },
  { id: 'shoulders', label: 'SHOULDERS' },
  { id: 'arms', label: 'ARMS' },
  { id: 'core', label: 'CORE' },
  { id: 'full_body', label: 'FULL BODY' },
  { id: 'cardio', label: 'CARDIO' },
];

const EQUIP_FILTERS = [
  { id: 'all', label: 'ALL EQUIP' },
  { id: 'barbell', label: 'BARBELL' },
  { id: 'dumbbell', label: 'DUMBBELL' },
  { id: 'bodyweight', label: 'BODYWEIGHT' },
  { id: 'cable', label: 'CABLE' },
  { id: 'machine', label: 'MACHINE' },
  { id: 'kettlebell', label: 'KETTLEBELL' },
  { id: 'band', label: 'BAND' },
];

export default function ExerciseDictionary({ navigation }) {
  const [exercises, setExercises] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [muscleFilter, setMuscleFilter] = useState('all');
  const [equipFilter, setEquipFilter] = useState('all');
  const [detailId, setDetailId] = useState(null);
  const [totalCount, setTotalCount] = useState(0);

  const latest=React.useRef(0);
  useEffect(() => {
    loadExercises();
    return ()=>{latest.current++;};
  }, [muscleFilter, equipFilter, searchQuery]);

  const loadExercises = useCallback(async () => {
    const version=++latest.current;
    const queryText=searchQuery.toLowerCase().trim();
    const videos=localVideos.filter(e=>{
      const terms=[e.name,e.id.replace(/_/g,' '),e.name.replace(/^DB /,'Dumbbell ').replace(/^KB /,'Kettlebell '),
        e.id==='bench_press'?'barbell bench press':'', e.id==='wall_balls'?'medicine ball wall balls':''];
      return terms.some(term=>term.toLowerCase().includes(queryText)) &&
        (muscleFilter==='videos' || muscleFilter==='all' || muscleFilter===e.muscle_group) &&
        (equipFilter==='all' || equipFilter===e.category || e.equipment_required.includes(equipFilter)
          || (equipFilter==='bodyweight' && !e.equipment_required.length));
    });
    if (muscleFilter==='videos') {
      setExercises(videos);
      setTotalCount(videos.length);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      // Build API query params
      let apiUrl = `${API_BASE}/exercises?limit=50`;
      let useApi = false;

      if (searchQuery.length >= 2) {
        apiUrl += `&search=${encodeURIComponent(searchQuery)}`;
        useApi = true;
      }

      if (muscleFilter !== 'all') {
        // Map our muscle groups to API body parts
        const MUSCLE_TO_BODYPART = {
          chest: 'chest', back: 'back', arms: 'upper arms', shoulders: 'shoulders',
          legs: 'upper legs', core: 'waist', cardio: 'cardio',
        };
        const bodyPart = MUSCLE_TO_BODYPART[muscleFilter];
        if (bodyPart) {
          apiUrl += `&bodyPart=${encodeURIComponent(bodyPart)}`;
          useApi = true;
        }
      }

      if (equipFilter !== 'all') {
        const EQUIP_TO_API = {
          barbell: 'barbell', dumbbell: 'dumbbell', bodyweight: 'body weight',
          cable: 'cable', machine: 'leverage machine', kettlebell: 'kettlebell', band: 'band',
        };
        const apiEquip = EQUIP_TO_API[equipFilter];
        if (apiEquip) {
          apiUrl += `&equipment=${encodeURIComponent(apiEquip)}`;
          useApi = true;
        }
      }

      let results = [];

      if (useApi) {
        // Search the API for full 1500+ exercise catalog
        try {
          const response = await fetch(apiUrl);
          if (response.ok) {
            const data = await response.json();
            results = (data.data || []).map(ex => ({
              id: ex.exerciseId,
              name: ex.name,
              muscle_group: (ex.bodyParts?.[0] || '').replace('upper arms', 'arms').replace('lower arms', 'arms').replace('upper legs', 'legs').replace('lower legs', 'legs').replace('waist', 'core'),
              category: ex.equipments?.[0] || 'bodyweight',
              gif_url: ex.gifUrl,
              is_compound: (ex.targetMuscles?.length || 0) + (ex.secondaryMuscles?.length || 0) >= 3 ? 1 : 0,
            }));
            if (version!==latest.current) return;
            setTotalCount(data.metadata?.totalExercises || results.length);
          }
        } catch (e) {
          // API failed, fall back to local DB
          console.log('API search failed, using local DB:', e.message);
        }
      }

      // Fall back to local DB if no API results or no filter active
      if (results.length === 0) {
        const database = await getDatabase();
        let query = 'SELECT id, name, muscle_group, category, gif_url, is_compound FROM exercises WHERE 1=1';
        const params = [];

        if (searchQuery.length >= 2) {
          query += ' AND name LIKE ?';
          params.push(`%${searchQuery}%`);
        }
        if (muscleFilter !== 'all') {
          query += ' AND muscle_group = ?';
          params.push(muscleFilter);
        }
        if (equipFilter !== 'all') {
          if (equipFilter === 'bodyweight') {
            query += " AND (category = 'bodyweight' OR equipment_required = '[]')";
          } else {
            query += ' AND category = ?';
            params.push(equipFilter);
          }
        }
        query += ' ORDER BY name ASC LIMIT 200';

        results = await database.getAllAsync(query, params);
        const countResult = await database.getFirstAsync('SELECT COUNT(*) as count FROM exercises');
        if (version!==latest.current) return;
        setTotalCount(countResult.count);
      }

      if (version!==latest.current) return;
      setExercises([...videos,...results.filter(e=>!videos.some(v=>v.id===e.id))]);
    } catch (e) {
      console.error('Error loading exercises:', e);
    }
    if (version===latest.current) setLoading(false);
  }, [muscleFilter, equipFilter, searchQuery]);

  const renderExercise = ({ item }) => (
    <TouchableOpacity style={styles.exerciseCard} onPress={() => setDetailId(item.id)}>
      {animatedGuides[item.id] ? (
        <Image source={animatedGuides[item.id].still} style={styles.thumbnail} resizeMode="cover" />
      ) : item.gif_url ? (
        <Image source={{ uri: item.gif_url }} style={styles.thumbnail} resizeMode="cover" />
      ) : (
        <View style={styles.thumbnailPlaceholder}>
          <Text style={styles.thumbnailText}>{String(item.name || '').charAt(0).toUpperCase()}</Text>
        </View>
      )}
      <View style={styles.exerciseInfo}>
        <Text style={styles.exerciseName} numberOfLines={1}>{String(item.name || '')}</Text>
        <Text style={styles.exerciseMeta}>
          {`${String(item.muscle_group || '').toUpperCase()} \u2022 ${String(item.category || '').toUpperCase()}`}
          {animatedGuides[item.id] ? ' · VIDEO' : ''}
          {item.is_compound ? ' \u2022 COMPOUND' : ''}
        </Text>
      </View>
      <Text style={styles.viewArrow}>{'\u25B6'}</Text>
    </TouchableOpacity>
  );

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        {navigation.canGoBack() ? (
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
            <Text style={styles.backBtnText}>{'< BACK'}</Text>
          </TouchableOpacity>
        ) : null}
        <Text style={styles.headerTitle}>EXERCISE LIBRARY</Text>
        <Text style={styles.headerCount}>{`${totalCount} exercises`}</Text>
      </View>

      {/* Search */}
      <View style={styles.searchContainer}>
        <TextInput
          style={styles.searchInput}
          placeholder="Search exercises..."
          placeholderTextColor="rgba(255,255,255,0.2)"
          value={searchQuery}
          onChangeText={setSearchQuery}
        />
      </View>

      {/* Muscle Group Filter */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterRow} contentContainerStyle={styles.filterRowContent}>
        {MUSCLE_FILTERS.map((item) => (
          <TouchableOpacity
            key={item.id}
            style={[styles.filterChip, muscleFilter === item.id && styles.filterChipActive]}
            onPress={() => setMuscleFilter(item.id)}
          >
            <Text style={[styles.filterChipText, muscleFilter === item.id && styles.filterChipTextActive]}>
              {item.label}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Equipment Filter */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterRow} contentContainerStyle={styles.filterRowContent}>
        {EQUIP_FILTERS.map((item) => (
          <TouchableOpacity
            key={item.id}
            style={[styles.filterChip, styles.filterChipEquip, equipFilter === item.id && styles.filterChipEquipActive]}
            onPress={() => setEquipFilter(item.id)}
          >
            <Text style={[styles.filterChipText, styles.filterChipEquipText, equipFilter === item.id && styles.filterChipEquipTextActive]}>
              {item.label}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Results count */}
      <Text style={styles.resultCount}>{`${exercises.length} results`}</Text>

      {/* Exercise List */}
      {loading ? (
        <ActivityIndicator size="large" color="#FF4136" style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={exercises}
          renderItem={renderExercise}
          keyExtractor={(item) => item.id}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>No exercises found</Text>
              <Text style={styles.emptySub}>Try a different search or filter</Text>
            </View>
          }
        />
      )}

      <ExerciseDetailModal
        visible={!!detailId}
        exerciseId={detailId}
        onClose={() => setDetailId(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0A0A0A',
  },

  // Header
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 4,
  },
  backBtn: {
    paddingVertical: 4,
    paddingRight: 12,
  },
  backBtnText: {
    color: '#FF4136',
    fontSize: 13,
    fontWeight: '700',
    fontFamily: 'monospace',
  },
  headerTitle: {
    color: '#fff',
    fontSize: 22,
    fontWeight: '900',
    letterSpacing: 1.5,
  },
  headerCount: {
    color: 'rgba(255,255,255,0.25)',
    fontSize: 11,
    fontFamily: 'monospace',
  },

  // Search
  searchContainer: {
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  searchInput: {
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    borderRadius: 10,
    paddingVertical: 11,
    paddingHorizontal: 16,
    color: '#fff',
    fontSize: 14,
  },

  // Filters
  filterRow: {
    marginBottom: 8,
    flexGrow: 0,
  },
  filterRowContent: {
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  filterChip: {
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    borderRadius: 20,
    paddingVertical: 7,
    paddingHorizontal: 14,
    marginRight: 8,
    height: 34,
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  },
  filterChipActive: {
    backgroundColor: 'rgba(255,65,54,0.15)',
    borderColor: '#FF4136',
  },
  filterChipText: {
    color: 'rgba(255,255,255,0.4)',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  filterChipTextActive: {
    color: '#FF4136',
  },
  filterChipEquip: {
    borderColor: 'rgba(0,116,217,0.15)',
  },
  filterChipEquipActive: {
    backgroundColor: 'rgba(0,116,217,0.15)',
    borderColor: '#0074D9',
  },
  filterChipEquipText: {
    color: 'rgba(255,255,255,0.3)',
  },
  filterChipEquipTextActive: {
    color: '#0074D9',
  },

  resultCount: {
    color: 'rgba(255,255,255,0.15)',
    fontSize: 10,
    fontFamily: 'monospace',
    paddingHorizontal: 16,
    marginBottom: 4,
  },

  // Exercise List
  listContent: {
    paddingHorizontal: 12,
    paddingBottom: 30,
  },
  exerciseCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.02)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.05)',
    borderRadius: 10,
    padding: 10,
    marginBottom: 6,
  },
  thumbnail: {
    width: 50,
    height: 50,
    borderRadius: 8,
    backgroundColor: '#111',
  },
  thumbnailPlaceholder: {
    width: 50,
    height: 50,
    borderRadius: 8,
    backgroundColor: 'rgba(255,65,54,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbnailText: {
    color: '#FF4136',
    fontSize: 20,
    fontWeight: '900',
  },
  exerciseInfo: {
    flex: 1,
    marginLeft: 12,
  },
  exerciseName: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
    textTransform: 'capitalize',
  },
  exerciseMeta: {
    color: 'rgba(255,255,255,0.25)',
    fontSize: 9,
    fontFamily: 'monospace',
    letterSpacing: 0.5,
    marginTop: 3,
  },
  viewArrow: {
    color: 'rgba(255,255,255,0.15)',
    fontSize: 10,
    marginLeft: 8,
  },

  // Empty
  emptyContainer: {
    alignItems: 'center',
    paddingTop: 60,
  },
  emptyText: {
    color: 'rgba(255,255,255,0.4)',
    fontSize: 16,
    fontWeight: '600',
  },
  emptySub: {
    color: 'rgba(255,255,255,0.2)',
    fontSize: 12,
    marginTop: 4,
  },
});
