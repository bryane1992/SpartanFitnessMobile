import { localDay } from '../core/planDates';
import * as SQLite from 'expo-sqlite';
import { seedExercises, seedAlternatives } from './exerciseSeed';
import { getWods } from './wodSeed';
import AsyncStorage from './accountStorage';

import {activeAccount} from './accountStorage';

let connection;
export async function getDatabase() {
  const account=activeAccount();
  if (!connection) {
    connection=SQLite.openDatabaseAsync(account.filename).then(async database=>{
      await database.execAsync('PRAGMA journal_mode = WAL;');
      return database;
    }).catch(error=>{connection=null;throw error;});
  }
  const db=await connection;
  if (account!==activeAccount()) throw Error('Account changed');
  return db;
}

export async function closeDatabase() {
  const pending=connection;
  connection=null;
  if (pending) await (await pending).closeAsync();
}

export async function initDatabase() {
  const database = await getDatabase();

  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS plan_activation (id INTEGER PRIMARY KEY, metadata TEXT, profile TEXT);
    CREATE TABLE IF NOT EXISTS exercises (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      emoji TEXT DEFAULT '',
      muscle_group TEXT NOT NULL,
      secondary_muscles TEXT,
      category TEXT NOT NULL,
      style_tags TEXT NOT NULL,
      exclusion_tags TEXT,
      equipment_required TEXT,
      default_sets INTEGER DEFAULT 3,
      default_reps TEXT DEFAULT '10',
      default_weight TEXT DEFAULT 'BW',
      is_compound INTEGER DEFAULT 0,
      difficulty TEXT DEFAULT 'intermediate'
    );

    CREATE TABLE IF NOT EXISTS exercise_alternatives (
      exercise_id TEXT NOT NULL,
      alternative_id TEXT NOT NULL,
      PRIMARY KEY (exercise_id, alternative_id),
      FOREIGN KEY (exercise_id) REFERENCES exercises(id),
      FOREIGN KEY (alternative_id) REFERENCES exercises(id)
    );

    CREATE TABLE IF NOT EXISTS plan_days (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plan_id TEXT NOT NULL,
      date TEXT NOT NULL,
      day_of_week INTEGER NOT NULL,
      week_number INTEGER NOT NULL,
      phase TEXT NOT NULL,
      title TEXT NOT NULL,
      focus TEXT,
      color TEXT,
      emoji TEXT DEFAULT '',
      is_rest_day INTEGER DEFAULT 0,
      is_completed INTEGER DEFAULT 0,
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS plan_blocks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plan_day_id INTEGER NOT NULL,
      sort_order INTEGER NOT NULL,
      name TEXT NOT NULL,
      type TEXT,
      time_cap TEXT,
      is_amrap INTEGER DEFAULT 0,
      has_gps INTEGER DEFAULT 0,
      amrap_rounds TEXT,
      FOREIGN KEY (plan_day_id) REFERENCES plan_days(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS plan_exercises (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plan_block_id INTEGER NOT NULL,
      exercise_id TEXT NOT NULL,
      sort_order INTEGER NOT NULL,
      sets TEXT,
      reps TEXT,
      weight TEXT,
      rest TEXT,
      notes TEXT,
      is_completed INTEGER DEFAULT 0,
      actual_weight TEXT,
      actual_reps TEXT,
      logged_sets TEXT,
      has_user_note INTEGER DEFAULT 0,
      planned_weight TEXT,
      adaptive_weight TEXT,
      planned_reps TEXT,
      adaptive_reps TEXT,
      swapped_from TEXT,
      FOREIGN KEY (plan_block_id) REFERENCES plan_blocks(id) ON DELETE CASCADE,
      FOREIGN KEY (exercise_id) REFERENCES exercises(id)
    );

    CREATE TABLE IF NOT EXISTS workout_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      plan_day_id INTEGER,
      title TEXT,
      phase TEXT,
      duration_minutes INTEGER,
      exercises_completed INTEGER,
      exercises_total INTEGER,
      notes TEXT,
      snapshot TEXT
    );

    CREATE TABLE IF NOT EXISTS run_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      run_type TEXT NOT NULL,
      total_time INTEGER NOT NULL,
      total_distance REAL NOT NULL,
      avg_pace REAL,
      splits TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS wod_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      wod_id TEXT NOT NULL,
      date TEXT NOT NULL,
      score TEXT,
      score_type TEXT,
      rx INTEGER DEFAULT 0,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS wods (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      type TEXT NOT NULL,
      description TEXT,
      movements TEXT NOT NULL,
      scheme TEXT,
      time_cap TEXT,
      rx_weight TEXT,
      difficulty TEXT DEFAULT 'intermediate',
      estimated_time TEXT,
      equipment TEXT,
      tips TEXT
    );

    CREATE TABLE IF NOT EXISTS user_equipment (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      equipment_type TEXT NOT NULL,
      name TEXT NOT NULL,
      max_weight REAL,
      available_weights TEXT,
      notes TEXT,
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS session_rpe (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plan_exercise_id INTEGER NOT NULL,
      set_number INTEGER NOT NULL,
      rpe INTEGER,
      feedback TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (plan_exercise_id) REFERENCES plan_exercises(id)
    );

    CREATE TABLE IF NOT EXISTS mesocycles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plan_id TEXT NOT NULL,
      cycle_number INTEGER NOT NULL,
      phase TEXT NOT NULL,
      stimulus TEXT NOT NULL,
      start_week INTEGER NOT NULL,
      end_week INTEGER NOT NULL,
      target_intensity REAL,
      target_volume REAL,
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS injuries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      body_part TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'mild',
      reported_at TEXT NOT NULL,
      recovered_at TEXT,
      notes TEXT,
      is_active INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS coach_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      actions TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS plan_rationales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plan_id TEXT NOT NULL,
      generation_number INTEGER DEFAULT 1,
      archetype TEXT,
      exercise_selections TEXT,
      wod_selections TEXT,
      rationales TEXT,
      excluded_rationale TEXT,
      user_feedback TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_session_rpe_exercise ON session_rpe(plan_exercise_id);
    CREATE INDEX IF NOT EXISTS idx_coach_messages_session ON coach_messages(session_id);
    CREATE INDEX IF NOT EXISTS idx_injuries_active ON injuries(is_active);
    CREATE INDEX IF NOT EXISTS idx_wod_history_wod ON wod_history(wod_id);
    CREATE INDEX IF NOT EXISTS idx_plan_days_date ON plan_days(date);
    CREATE INDEX IF NOT EXISTS idx_plan_days_plan_id ON plan_days(plan_id);
    CREATE INDEX IF NOT EXISTS idx_plan_blocks_day ON plan_blocks(plan_day_id);
    CREATE INDEX IF NOT EXISTS idx_plan_exercises_block ON plan_exercises(plan_block_id);
    CREATE INDEX IF NOT EXISTS idx_run_history_date ON run_history(date);
  `);

  // Seed exercises — INSERT OR IGNORE ensures new seed exercises are added
  // without duplicating existing ones
  await seedExerciseData(database);

  await refreshWodCatalog(database);

  // Schema migrations (idempotent — try each, ignore if already exists)
  const migrations = [
    "ALTER TABLE plan_exercises ADD COLUMN logged_sets TEXT",
    "ALTER TABLE plan_exercises ADD COLUMN has_user_note INTEGER DEFAULT 0",
    "ALTER TABLE plan_exercises ADD COLUMN planned_weight TEXT",
    "ALTER TABLE plan_exercises ADD COLUMN adaptive_weight TEXT",
    "ALTER TABLE plan_exercises ADD COLUMN planned_reps TEXT",
    "ALTER TABLE plan_exercises ADD COLUMN adaptive_reps TEXT",
    "ALTER TABLE exercises ADD COLUMN source TEXT DEFAULT 'seed'",
    "ALTER TABLE exercises ADD COLUMN gif_url TEXT",
    "ALTER TABLE exercises ADD COLUMN instructions TEXT",
    "ALTER TABLE exercises ADD COLUMN target_muscles TEXT",
    "ALTER TABLE exercises ADD COLUMN body_parts TEXT",
    "ALTER TABLE exercises ADD COLUMN api_id TEXT",
    "ALTER TABLE exercises ADD COLUMN description TEXT",
    "ALTER TABLE plan_blocks ADD COLUMN amrap_rounds TEXT",
    "ALTER TABLE plan_blocks ADD COLUMN wod_elapsed INTEGER",
    "ALTER TABLE plan_blocks ADD COLUMN has_gps INTEGER DEFAULT 0",
    `CREATE TABLE IF NOT EXISTS activity_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT,
      duration_minutes INTEGER,
      distance_miles REAL,
      pace TEXT,
      exercises TEXT,
      score TEXT,
      score_type TEXT,
      calories_est INTEGER,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS custom_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'manual',
      title TEXT,
      raw_input TEXT,
      duration_minutes INTEGER,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS custom_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL,
      exercise_seed_id TEXT,
      exercise_name TEXT NOT NULL,
      muscle_group TEXT,
      category TEXT NOT NULL DEFAULT 'strength',
      sets INTEGER,
      reps TEXT,
      weight_lbs REAL,
      duration_minutes INTEGER,
      distance_miles REAL,
      intensity TEXT,
      wod_id TEXT,
      wod_score TEXT,
      wod_score_type TEXT,
      sort_order INTEGER DEFAULT 0,
      FOREIGN KEY (session_id) REFERENCES custom_sessions(id) ON DELETE CASCADE
    )`,
    "CREATE INDEX IF NOT EXISTS idx_custom_entries_session ON custom_entries(session_id)",
    "CREATE INDEX IF NOT EXISTS idx_custom_entries_exercise ON custom_entries(exercise_seed_id)",
    "CREATE INDEX IF NOT EXISTS idx_custom_sessions_date ON custom_sessions(date DESC)",
  ];
  for (const sql of migrations) {
    try { await database.runAsync(sql); } catch (e) { /* column already exists or table exists */ }
  }

  // NOTE: v2.exercisedb.io URL wipe removed — free API is down, no replacement source

  // Data migration: rename generic 'Dynamic Stretching' to a useful name
  try {
    await database.runAsync(
      "UPDATE exercises SET name = 'Arm Circles + Leg Swings' WHERE id = 'dynamic_stretching' AND (name = 'Dynamic Stretching' OR name = 'Arm Circles + Leg Swings + Torso Twists')"
    );
  } catch (e) { /* ignore */ }

  // Data migration: remove deprecated 'heavy_barbell' exclusion tag from all exercises
  try {
    const tagged = await database.getAllAsync(
      "SELECT id, exclusion_tags FROM exercises WHERE exclusion_tags LIKE '%heavy_barbell%'"
    );
    for (const ex of tagged) {
      const tags = JSON.parse(ex.exclusion_tags || '[]').filter(t => t !== 'heavy_barbell');
      await database.runAsync(
        'UPDATE exercises SET exclusion_tags = ? WHERE id = ?',
        [JSON.stringify(tags), ex.id]
      );
    }
    if (tagged.length > 0) console.log(`[DB] Cleaned heavy_barbell tag from ${tagged.length} exercises`);
  } catch (e) { /* already clean */ }

  // Clean deprecated exclusion from user profile
  try {
    const profileStr = await AsyncStorage.getItem('userProfile');
    if (profileStr) {
      const profile = JSON.parse(profileStr);
      if (profile.exclusions?.includes('heavy_barbell')) {
        profile.exclusions = profile.exclusions.filter(e => e !== 'heavy_barbell');
        await AsyncStorage.setItem('userProfile', JSON.stringify(profile));
        console.log('[DB] Removed heavy_barbell from user profile exclusions');
      }
    }
  } catch (e) { /* no profile yet */ }

  return database;
}

async function seedExerciseData(database) {
  const exercises = seedExercises();
  const alternatives = seedAlternatives();

  // Insert exercises in batches
  for (const ex of exercises) {
    await database.runAsync(
      `INSERT OR IGNORE INTO exercises (id, name, emoji, muscle_group, secondary_muscles, category, style_tags, exclusion_tags, equipment_required, default_sets, default_reps, default_weight, is_compound, difficulty)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        ex.id, ex.name, ex.emoji || '', ex.muscle_group,
        JSON.stringify(ex.secondary_muscles || []),
        ex.category,
        JSON.stringify(ex.style_tags),
        JSON.stringify(ex.exclusion_tags || []),
        JSON.stringify(ex.equipment_required || []),
        ex.default_sets || 3,
        ex.default_reps || '10',
        ex.default_weight || 'BW',
        ex.is_compound ? 1 : 0,
        ex.difficulty || 'intermediate',
      ]
    );
  }

  // Insert alternatives (bidirectional)
  for (const alt of alternatives) {
    await database.runAsync(
      'INSERT OR IGNORE INTO exercise_alternatives (exercise_id, alternative_id) VALUES (?, ?)',
      [alt[0], alt[1]]
    );
    await database.runAsync(
      'INSERT OR IGNORE INTO exercise_alternatives (exercise_id, alternative_id) VALUES (?, ?)',
      [alt[1], alt[0]]
    );
  }
}

// Keep the library, planning and Charlie on the same local catalog. Previously
// recorded names belong to the score even when an ID leaves the catalog.
async function refreshWodCatalog(database) {
  const wods = getWods();
  if (!wods.length) throw new Error('Missing workout catalog');
  await database.withTransactionAsync(async () => {
    const columns = await database.getAllAsync('PRAGMA table_info(wod_history)');
    if (!columns.some(c => c.name === 'wod_name')) {
      await database.execAsync('ALTER TABLE wod_history ADD COLUMN wod_name TEXT');
    }
    await database.runAsync(
      'UPDATE wod_history SET wod_name = (SELECT name FROM wods WHERE id = wod_history.wod_id) WHERE wod_name IS NULL'
    );
    await database.runAsync('DELETE FROM wods');
    for (const w of wods) {
      await database.runAsync(
        `INSERT INTO wods (id, name, category, type, description, movements, scheme, time_cap, rx_weight, difficulty, estimated_time, equipment, tips)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [w.id, w.name, w.category, w.type, w.description || '',
         JSON.stringify(w.movements), w.scheme || '', w.timeCap || '',
         w.rxWeight || '', w.difficulty || 'intermediate',
         w.estimatedTime || '', JSON.stringify(w.equipment || []), w.tips || '']
      );
    }
  });
  return wods.length;
}

export async function resetWodLibrary() {
  return refreshWodCatalog(await getDatabase());
}

export async function getWodsFromDb(filters = {}) {
  const database = await getDatabase();
  let query = 'SELECT * FROM wods WHERE 1=1';
  const params = [];

  if (filters.difficulty) {
    const levels = { beginner: 1, intermediate: 2, advanced: 3, elite: 4 };
    const maxLevel = levels[filters.difficulty] || 2;
    const allowed = Object.entries(levels).filter(([, v]) => v <= maxLevel).map(([k]) => k);
    query += ` AND difficulty IN (${allowed.map(() => '?').join(',')})`;
    params.push(...allowed);
  }
  if (filters.category) {
    query += ' AND category = ?';
    params.push(filters.category);
  }
  if (filters.type) {
    query += ' AND type = ?';
    params.push(filters.type);
  }
  if (filters.maxTime) {
    // Filter WODs shorter than maxTime minutes
    query += ' AND estimated_time != ""';
  }

  const results = await database.getAllAsync(query, params);
  return results.map(w => ({
    ...w,
    movements: JSON.parse(w.movements || '[]'),
    equipment: JSON.parse(w.equipment || '[]'),
  }));
}

export async function getWodById(wodId) {
  const database = await getDatabase();
  const w = await database.getFirstAsync('SELECT * FROM wods WHERE id = ?', [wodId]);
  if (!w) return null;
  return { ...w, movements: JSON.parse(w.movements || '[]'), equipment: JSON.parse(w.equipment || '[]') };
}

// ─── CRUD Helpers ────────────────────────────────────────────

export async function getExerciseById(id) {
  const database = await getDatabase();
  return database.getFirstAsync('SELECT * FROM exercises WHERE id = ?', [id]);
}

export async function getExercisesByFilter({ muscleGroups, style, exclusions, equipment, difficulty }) {
  const database = await getDatabase();
  let query = 'SELECT * FROM exercises WHERE 1=1';
  const params = [];

  if (muscleGroups && muscleGroups.length > 0) {
    const placeholders = muscleGroups.map(() => '?').join(',');
    query += ` AND muscle_group IN (${placeholders})`;
    params.push(...muscleGroups);
  }

  if (style) {
    query += ` AND style_tags LIKE ?`;
    params.push(`%"${style}"%`);
  }

  if (difficulty) {
    const levels = { beginner: 1, intermediate: 2, advanced: 3, elite: 4 };
    const maxLevel = levels[difficulty] || 2;
    const allowed = Object.entries(levels).filter(([, v]) => v <= maxLevel).map(([k]) => k);
    const placeholders = allowed.map(() => '?').join(',');
    query += ` AND difficulty IN (${placeholders})`;
    params.push(...allowed);
  }

  let filtered = await database.getAllAsync(query, params);

  // Debug: check if bench press exists in DB at all
  const benchCheck = await database.getFirstAsync("SELECT id, style_tags, difficulty, equipment_required FROM exercises WHERE id = 'bench_press'");
  if (benchCheck) {
    console.log(`[DB Filter] bench_press in DB: styles=${benchCheck.style_tags} diff=${benchCheck.difficulty} equip=${benchCheck.equipment_required}`);
    const inFiltered = filtered.some(e => e.id === 'bench_press');
    console.log(`[DB Filter] bench_press passed SQL filter: ${inFiltered}, query style=${style}, difficulty=${difficulty}`);
  } else {
    console.warn('[DB Filter] bench_press NOT IN DATABASE');
  }

  // Filter out exclusions in JS (JSON array matching)
  if (exclusions && exclusions.length > 0) {
    filtered = filtered.filter(ex => {
      const tags = JSON.parse(ex.exclusion_tags || '[]');
      return !tags.some(t => exclusions.includes(t));
    });
  }

  // Filter by equipment in JS
  if (equipment && equipment.length > 0) {
    const equipmentMap = {
      dumbbells: ['dumbbell'],
      barbell: ['barbell', 'bench'],  // barbell implies bench access
      squat_rack: ['rack', 'barbell'], // rack implies barbell
      bench: ['bench'],
      pull_up_bar: ['pull_up_bar'],
      kettlebell: ['kettlebell'],
      cables: ['cable'],
      machines: ['machine'],
      bands: ['band'],
      cardio_machines: ['machine'],
      outdoor: ['outdoor'],
      full_gym: ['barbell', 'dumbbell', 'cable', 'machine', 'bench', 'rack', 'kettlebell'],
      home_gym: ['barbell', 'dumbbell', 'bench', 'kettlebell'],
      minimal: ['band', 'kettlebell'],
      bodyweight: [],
    };
    const userEquip = equipment.flatMap(e => equipmentMap[e] || []);

    // Debug: check bench press specifically
    const benchEx = filtered.find(e => e.id === 'bench_press');
    if (benchEx) {
      const req = JSON.parse(benchEx.equipment_required || '[]');
      console.log(`[DB Filter] Bench press requires: ${req.join(',')}, user has: ${userEquip.join(',')}, pass: ${req.every(r => userEquip.includes(r))}`);
    } else {
      console.log(`[DB Filter] Bench press not in results (excluded or not matching style/difficulty)`);
    }

    filtered = filtered.filter(ex => {
      const required = JSON.parse(ex.equipment_required || '[]');
      if (required.length === 0) return true;
      return required.every(r => userEquip.includes(r));
    });
  }

  return filtered;

  return results;
}

export async function getAlternatives(exerciseId, userProfile, used=[]) {
  const {replacementPool,replacements}=require('../core/exerciseOptions');
  return replacements(exerciseId,replacementPool(userProfile),used);
}

// ─── Plan CRUD ───────────────────────────────────────────────

export async function savePlanDay(day) {
  const database = await getDatabase();
  const result = await database.runAsync(
    `INSERT INTO plan_days (plan_id, date, day_of_week, week_number, phase, title, focus, color, emoji, is_rest_day)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [day.planId, day.date, day.dayOfWeek, day.weekNumber, day.phase, day.title, day.focus, day.color, day.emoji || '', day.isRestDay ? 1 : 0]
  );
  return result.lastInsertRowId;
}

export async function savePlanBlock(block) {
  const database = await getDatabase();
  const result = await database.runAsync(
    `INSERT INTO plan_blocks (plan_day_id, sort_order, name, type, time_cap, is_amrap, has_gps)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [block.planDayId, block.sortOrder, block.name, block.type, block.timeCap, block.isAmrap ? 1 : 0, block.hasGps ? 1 : 0]
  );
  return result.lastInsertRowId;
}

export async function savePlanExercise(exercise) {
  const database = await getDatabase();
  const result = await database.runAsync(
    `INSERT INTO plan_exercises (plan_block_id, exercise_id, sort_order, sets, reps, weight, rest, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [exercise.planBlockId, exercise.exerciseId, exercise.sortOrder, exercise.sets, exercise.reps, exercise.weight, exercise.rest, exercise.notes]
  );
  return result.lastInsertRowId;
}

export async function addExerciseToBlock(planBlockId, exerciseId, sets, reps, weight, notes) {
  const database = await getDatabase();
  // Skip if this exercise is already in the block
  const dupe = await database.getFirstAsync(
    'SELECT id FROM plan_exercises WHERE plan_block_id = ? AND exercise_id = ? LIMIT 1',
    [planBlockId, exerciseId]
  );
  if (dupe) return dupe.id;
  const existing = await database.getAllAsync(
    'SELECT sort_order FROM plan_exercises WHERE plan_block_id = ? ORDER BY sort_order DESC LIMIT 1',
    [planBlockId]
  );
  const nextOrder = existing.length > 0 ? (existing[0].sort_order + 1) : 0;
  const result = await database.runAsync(
    `INSERT INTO plan_exercises (plan_block_id, exercise_id, sort_order, sets, reps, weight, rest, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [planBlockId, exerciseId, nextOrder, sets || '2x15', reps || '15', weight || 'BW', null, notes || null]
  );
  return result.lastInsertRowId;
}

export async function getWorkoutForDate(date, planId, {reviewRestBlocks=false}={}) {
  const database = await getDatabase();
  const day = planId
    ? await database.getFirstAsync('SELECT * FROM plan_days WHERE date = ? AND plan_id = ?', [date, planId])
    : await database.getFirstAsync('SELECT * FROM plan_days WHERE date = ? ORDER BY id DESC', [date]);
  if (!day) return null;
  // A coach recovery day keeps its original rows for undo, hidden from active workouts.
  if (day.is_rest_day && !reviewRestBlocks) return { ...day, blocks: [] };

  const blocks = await database.getAllAsync(
    'SELECT * FROM plan_blocks WHERE plan_day_id = ? ORDER BY sort_order',
    [day.id]
  );

  for (const block of blocks) {
    const exercises = await database.getAllAsync(
      `SELECT pe.*, EXISTS(SELECT 1 FROM session_rpe r WHERE r.plan_exercise_id=pe.id) AS has_effort,
       COALESCE(e.name, REPLACE(REPLACE(REPLACE(pe.exercise_id, '_', ' '), 'db ', 'DB '), 'kb ', 'KB ')) as name, e.emoji, e.muscle_group, e.secondary_muscles, e.category, e.gif_url, e.api_id
       FROM plan_exercises pe
       LEFT JOIN exercises e ON e.id = pe.exercise_id
       WHERE pe.plan_block_id = ? ORDER BY pe.sort_order`,
      [block.id]
    );
    block.exercises = exercises;
  }

  return { ...day, blocks };
}

export async function getPlanDaysForWeek(planId, weekNumber) {
  const database = await getDatabase();
  return database.getAllAsync(
    'SELECT * FROM plan_days WHERE plan_id = ? AND week_number = ? ORDER BY date',
    [planId, weekNumber]
  );
}

export async function exportPlanAsText(planId) {
  const database = await getDatabase();
  const days = await database.getAllAsync(
    'SELECT * FROM plan_days WHERE plan_id = ? ORDER BY date',
    [planId]
  );

  const lines = [];
  lines.push('═══════════════════════════════════════');
  lines.push('         MY WORKOUT PLAN');
  lines.push('═══════════════════════════════════════\n');

  // Include onboarding profile for debugging
  try {
    const AsyncStorage = require('./accountStorage').default;
    const profileStr = await AsyncStorage.getItem('userProfile');
    if (profileStr) {
      const p = JSON.parse(profileStr);
      lines.push('── ATHLETE PROFILE ──');
      if (p.goals) lines.push(`Goals: ${p.goals.join(', ')}`);
      if (p.experience) lines.push(`Experience: ${p.experience}`);
      if (p.sex) lines.push(`Sex: ${p.sex}`);
      if (p.height) lines.push(`Height: ${p.height}`);
      if (p.weight) lines.push(`Weight: ${p.weight} lb`);
      if (p.bmi) lines.push(`BMI: ${p.bmi}`);
      if (p.workingWeights) {
        const ww = p.workingWeights;
        lines.push(`Working Weights (8-10RM): Bench ${ww.bench || '?'}, Squat ${ww.squat || '?'}, DL ${ww.deadlift || '?'}, OHP ${ww.overhead_press || '?'}, Row ${ww.row || '?'}`);
      }
      if (p.equipment) lines.push(`Equipment: ${p.equipment.join(', ')}`);
      if (p.equipmentDetails) {
        const d = p.equipmentDetails;
        if (d.barbell?.maxWeight) lines.push(`  Barbell max: ${d.barbell.maxWeight} lb`);
        if (d.kettlebell?.weights) lines.push(`  Kettlebells: ${d.kettlebell.weights} lb`);
        if (d.dumbbells?.maxWeight) lines.push(`  Dumbbells: up to ${d.dumbbells.maxWeight} lb/hand`);
      }
      if (p.trainingDaysPerWeek) lines.push(`Training: ${p.trainingDaysPerWeek} days/week`);
      if (p.sessionDuration) lines.push(`Session: ${p.sessionDuration} min`);
      if (p.workoutStyles) lines.push(`Styles: ${p.workoutStyles.join(', ')}`);
      if (p.bodyCompGoals) lines.push(`Body Comp: ${p.bodyCompGoals.join(', ')}`);
      if (p.exclusions?.length) lines.push(`Exclusions: ${p.exclusions.join(', ')}`);
      if (p.additionalNotes) lines.push(`Notes: ${p.additionalNotes}`);
      lines.push('');
    }
  } catch (e) {
    lines.push('(Could not load profile)\n');
  }

  const PHASE_LABELS = { foundation: 'FOUNDATION', build: 'BUILD', peak: 'PEAK', race_prep: 'RACE PREP' };
  let currentWeek = 0;
  for (const day of days) {
    if (day.week_number !== currentWeek) {
      currentWeek = day.week_number;
      const phaseLabel = PHASE_LABELS[day.phase] || (day.phase || '').toUpperCase();
      lines.push(`\n━━━ WEEK ${currentWeek} — ${phaseLabel} ━━━━━━━━━━━━`);
    }

    const dayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    const dayName = dayNames[day.day_of_week] || '';
    lines.push(`\n${dayName} — ${day.title}`);

    if (day.is_rest_day) {
      lines.push('  Rest & Recovery');
      continue;
    }

    const blocks = await database.getAllAsync(
      'SELECT * FROM plan_blocks WHERE plan_day_id = ? ORDER BY sort_order',
      [day.id]
    );

    for (const block of blocks) {
      const isAmrap = block.is_amrap ? ' AMRAP' : '';
      const timeCap = block.time_cap ? ` ${block.time_cap}` : '';
      lines.push(`\n  ${block.name}${isAmrap}${timeCap}`);

      const exercises = await database.getAllAsync(
        `SELECT pe.*, e.name FROM plan_exercises pe
         JOIN exercises e ON e.id = pe.exercise_id
         WHERE pe.plan_block_id = ? ORDER BY pe.sort_order`,
        [block.id]
      );

      for (const ex of exercises) {
        const weight = ex.weight && ex.weight !== 'BW' ? ` @ ${ex.weight}` : ex.weight === 'BW' ? ' (BW)' : '';
        const rest = ex.rest ? ` | rest ${ex.rest}` : '';
        let line = `    ${ex.name} — ${ex.sets}${weight}${rest}`;
        // Show actual logged data if completed
        if (ex.is_completed && (ex.actual_weight || ex.actual_reps)) {
          const actual = [];
          if (ex.actual_reps) actual.push(`reps: ${ex.actual_reps}`);
          if (ex.actual_weight) actual.push(`weight: ${ex.actual_weight}`);
          line += ` [LOGGED: ${actual.join(', ')}]`;
        }
        if (ex.notes && !/^RPE/i.test(ex.notes)) line += ` (${ex.notes})`;
        lines.push(line);
      }
    }
  }

  lines.push('\n═══════════════════════════════════════');
  lines.push('Generated by GritOS');
  lines.push('═══════════════════════════════════════');

  return lines.join('\n');
}

export async function getPlanOverview(planId) {
  const database = await getDatabase();
  return database.getAllAsync(
    'SELECT d.id,d.date,d.day_of_week,d.week_number,d.phase,d.title,d.focus,d.emoji,d.is_rest_day,d.is_completed, '+
    "(SELECT b.name FROM plan_blocks b WHERE d.is_rest_day=0 AND b.plan_day_id=d.id AND b.is_amrap=1 AND b.type IN ('AMRAP','EMOM','FOR TIME') ORDER BY b.sort_order LIMIT 1) AS wod_name, "+
    "(SELECT b.time_cap FROM plan_blocks b WHERE d.is_rest_day=0 AND b.plan_day_id=d.id AND b.is_amrap=1 AND b.type IN ('AMRAP','EMOM','FOR TIME') ORDER BY b.sort_order LIMIT 1) AS wod_cap, "+
    "(SELECT b.type FROM plan_blocks b WHERE d.is_rest_day=0 AND b.plan_day_id=d.id AND b.is_amrap=1 AND b.type IN ('AMRAP','EMOM','FOR TIME') ORDER BY b.sort_order LIMIT 1) AS wod_type "+
    ','+loggedDaySQL+' AS has_log '+
    'FROM plan_days d WHERE d.plan_id = ? ORDER BY d.date',
    [planId]
  );
}

export async function completeExercise(planExerciseId, actualWeight, actualReps) {
  const database = await getDatabase();
  await database.runAsync(
    'UPDATE plan_exercises SET is_completed = 1, actual_weight = ?, actual_reps = ? WHERE id = ?',
    [actualWeight, actualReps, planExerciseId]
  );
}

export async function uncompleteExercise(planExerciseId) {
  const database = await getDatabase();
  await database.runAsync(
    'UPDATE plan_exercises SET is_completed = 0 WHERE id = ?',
    [planExerciseId]
  );
}

export async function updateExerciseLog(planExerciseId, actualReps, actualWeight, notes) {
  const database = await getDatabase();
  await database.runAsync(
    'UPDATE plan_exercises SET actual_reps = ?, actual_weight = ?, notes = ? WHERE id = ?',
    [actualReps, actualWeight, notes, planExerciseId]
  );
}

// Scale prescribed weight for an exercise in all future unfinished weeks
// Uses a ratio so progressive overload is maintained (not flat replacement)
// e.g., prescribed 50 lb, actual 125 lb → ratio 2.5x → week 5 at 60 lb becomes 150 lb
export async function adjustFutureWeights(exerciseId, ratio, currentDate, planId = null, cap = null) {
  const database = await getDatabase();
  const today = currentDate || localDay();

  // Get equipment limits from user profile
  const AsyncStorage = require('./accountStorage').default;
  let equipMax = null;
  try {
    const profileStr = await AsyncStorage.getItem('userProfile');
    if (profileStr) {
      const profile = JSON.parse(profileStr);
      const ed = profile.equipmentDetails || {};
      // Determine cap based on exercise's equipment type
      const ex = await database.getFirstAsync('SELECT category FROM exercises WHERE id = ?', [exerciseId]);
      const cat = ex?.category || '';
      if (cat === 'barbell' && ed.barbell?.maxWeight) equipMax = parseFloat(ed.barbell.maxWeight);
      else if (cat === 'dumbbell' && ed.dumbbells?.maxWeight) equipMax = parseFloat(ed.dumbbells.maxWeight);
    }
  } catch { /* no profile */ }

  // Get all current + future unfinished instances with their current weights
  const futureExercises = await database.getAllAsync(
    `SELECT pe.id, pe.weight FROM plan_exercises pe
     JOIN plan_blocks pb ON pb.id = pe.plan_block_id
     JOIN plan_days pd ON pd.id = pb.plan_day_id
     WHERE pe.exercise_id = ?
       AND pe.is_completed = 0 AND pd.is_completed=0 AND pd.is_rest_day=0
       AND pe.actual_weight IS NULL AND pe.actual_reps IS NULL AND pb.is_amrap=0 AND pb.has_gps=0
       AND pd.date >= ? AND (? IS NULL OR pd.plan_id = ?)
     ORDER BY pd.date ASC`,
    [exerciseId, today, planId, planId]
  );

  let updated = 0;
  for (const ex of futureExercises) {
    const currentWeight = parseFloat(ex.weight);
    if (isNaN(currentWeight) || currentWeight <= 0) continue;
    let newWeight = Math.round(currentWeight * ratio / 5) * 5;
    // Hard ceiling: never exceed equipment max
    newWeight = Math.max(1,newWeight);
    if (equipMax) newWeight = Math.min(newWeight,equipMax);
    if (cap) newWeight = Math.min(newWeight,cap);
    await database.runAsync('UPDATE plan_exercises SET weight = ? WHERE id = ?', [`${newWeight} lb`, ex.id]);
    updated++;
  }

  console.log(`[Autoregulate] Scaled ${exerciseId} by ${ratio.toFixed(2)}x for ${updated} future exercises${equipMax ? ` (cap: ${equipMax} lb)` : ''}`);
  return updated;
}

// Reset all future unfinished instances of an exercise to a specific target weight,
// then re-apply the plan's weekly progression from that base.
// Used to recover from autoregulation that was based on a wrong prescription.
export async function resetExerciseWeightsFromBase(exerciseId, baseWeight, today, planId = null) {
  const database = await getDatabase();
  const cutoff = today || localDay();
  const futures = await database.getAllAsync(
    `SELECT pe.id, pe.weight, pd.week_number
     FROM plan_exercises pe
     JOIN plan_blocks pb ON pb.id = pe.plan_block_id
     JOIN plan_days pd ON pd.id = pb.plan_day_id
     WHERE pe.exercise_id = ? AND pe.is_completed = 0 AND pd.date >= ? AND (? IS NULL OR pd.plan_id = ?)
     ORDER BY pd.date ASC`,
    [exerciseId, cutoff, planId, planId]
  );
  if (futures.length === 0) return 0;
  // Use the base weight directly for all future instances (Coach Charlie provides the correct value)
  let updated = 0;
  for (const ex of futures) {
    const rounded = baseWeight;
    await database.runAsync('UPDATE plan_exercises SET weight = ? WHERE id = ?', [`${rounded} lb`, ex.id]);
    updated++;
  }
  console.log(`[WeightReset] Set ${exerciseId} to ${baseWeight} lb for ${updated} future exercises`);
  return updated;
}

// Restore a WOD block to its previous state (for undo)
export async function restoreWodBlock(planBlockId, exercises, blockMeta) {
  const database = await getDatabase();
  // Delete current exercises
  await database.runAsync('DELETE FROM plan_exercises WHERE plan_block_id = ?', [planBlockId]);
  // Restore block metadata
  if (blockMeta) {
    await database.runAsync(
      'UPDATE plan_blocks SET name = ?, type = ?, is_amrap = ?, time_cap = ? WHERE id = ?',
      [blockMeta.name, blockMeta.type, blockMeta.is_amrap, blockMeta.time_cap, planBlockId]
    );
  }
  // Re-insert saved exercises
  for (const ex of exercises) {
    await database.runAsync(
      `INSERT INTO plan_exercises (plan_block_id, exercise_id, sort_order, sets, reps, weight, rest, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [planBlockId, ex.exercise_id, ex.sort_order, ex.sets, ex.reps, ex.weight, ex.rest, ex.notes]
    );
  }
}

// Delete the most recent injury for a body part (for undo)
export async function deleteLatestInjury(bodyPart) {
  const database = await getDatabase();
  await database.runAsync(
    'DELETE FROM injuries WHERE id = (SELECT id FROM injuries WHERE body_part = ? ORDER BY id DESC LIMIT 1)',
    [bodyPart]
  );
}

// Upgrade future exercises to use newly available equipment
// Swaps existing exercises with better alternatives that require the new equipment
// Only touches future unfinished exercises — completed workouts stay unchanged
export async function upgradeExercisesForNewEquipment(addedEquipment, exerciseSwapMap) {
  const database = await getDatabase();
  const today = localDay();
  let totalSwaps = 0;

  for (const [oldExId, newExId] of Object.entries(exerciseSwapMap)) {
    // Only swap where the new exercise doesn't already exist on the same DAY
    // Prevents: bench press as main lift AND bench press as accessory
    const result = await database.runAsync(
      `UPDATE plan_exercises SET exercise_id = ?, notes = 'Upgraded for new equipment'
       WHERE exercise_id = ?
         AND is_completed = 0
         AND plan_block_id IN (
           SELECT pb.id FROM plan_blocks pb
           JOIN plan_days pd ON pd.id = pb.plan_day_id
           WHERE pd.date > ?
           AND pd.id NOT IN (
             SELECT pd2.id FROM plan_days pd2
             JOIN plan_blocks pb2 ON pb2.plan_day_id = pd2.id
             JOIN plan_exercises pe2 ON pe2.plan_block_id = pb2.id
             WHERE pe2.exercise_id = ?
           )
         )`,
      [newExId, oldExId, today, newExId]
    );
    if (result.changes > 0) {
      console.log(`[Equipment Upgrade] ${oldExId} → ${newExId}: ${result.changes} exercises swapped`);
      totalSwaps += result.changes;
    }
  }

  // Cleanup: remove duplicate exercises on the same day
  // After all swaps, some days might have the same exercise in multiple blocks
  const duplicates = await database.getAllAsync(
    `SELECT pe.id, pe.exercise_id, pb.plan_day_id, pe.sort_order
     FROM plan_exercises pe
     JOIN plan_blocks pb ON pb.id = pe.plan_block_id
     JOIN plan_days pd ON pd.id = pb.plan_day_id
     WHERE pd.date > ? AND pe.is_completed = 0
     ORDER BY pb.plan_day_id, pe.exercise_id, pe.sort_order`,
    [today]
  );

  const seenPerDay = {};
  let dupsRemoved = 0;
  for (const row of duplicates) {
    const key = `${row.plan_day_id}_${row.exercise_id}`;
    if (seenPerDay[key]) {
      // Duplicate — delete this one (keep the first occurrence)
      await database.runAsync('DELETE FROM plan_exercises WHERE id = ?', [row.id]);
      dupsRemoved++;
    } else {
      seenPerDay[key] = true;
    }
  }
  if (dupsRemoved > 0) {
    console.log(`[Equipment Upgrade] Removed ${dupsRemoved} same-day duplicates`);
  }

  // Also check for similar exercises (same movement pattern) in the same block
  // e.g., DB Bench + Barbell Bench in the same MAIN LIFTS block
  const blockExercises = await database.getAllAsync(
    `SELECT pe.id, pe.exercise_id, pe.plan_block_id, e.muscle_group, e.is_compound
     FROM plan_exercises pe
     JOIN plan_blocks pb ON pb.id = pe.plan_block_id
     JOIN plan_days pd ON pd.id = pb.plan_day_id
     JOIN exercises e ON e.id = pe.exercise_id
     WHERE pd.date > ? AND pe.is_completed = 0
     ORDER BY pe.plan_block_id, pe.sort_order`,
    [today]
  );

  const seenPerBlock = {};
  let blockDupsRemoved = 0;
  for (const row of blockExercises) {
    // Key by block + muscle group + compound status (catches bench + DB bench in same block)
    const key = `${row.plan_block_id}_${row.muscle_group}_${row.is_compound}`;
    if (seenPerBlock[key]) {
      // Same muscle group compound in same block — remove the duplicate
      await database.runAsync('DELETE FROM plan_exercises WHERE id = ?', [row.id]);
      blockDupsRemoved++;
    } else {
      seenPerBlock[key] = true;
    }
  }
  if (blockDupsRemoved > 0) {
    console.log(`[Equipment Upgrade] Removed ${blockDupsRemoved} same-block muscle group duplicates`);
  }

  return totalSwaps;
}

// Replace a WOD block's exercises with a different WOD
// Swap WOD on a specific date — Charlie uses this for future days where he doesn't have planBlockId
export async function swapWodOnDate(date, newWodId) {
  const database = await getDatabase();
  let block = await database.getFirstAsync(
    `SELECT pb.id FROM plan_blocks pb
     JOIN plan_days pd ON pd.id = pb.plan_day_id
     WHERE pd.date = ? AND pb.is_amrap = 1
     ORDER BY pb.sort_order LIMIT 1`,
    [date]
  );
  if (!block) {
    // No WOD block on this day — create one after the warmup block
    const day = await database.getFirstAsync(
      `SELECT pd.id FROM plan_days pd WHERE pd.date = ? LIMIT 1`, [date]
    );
    if (!day) return false;
    // Pick sort_order after existing blocks
    const maxOrder = await database.getFirstAsync(
      `SELECT MAX(sort_order) as maxOrd FROM plan_blocks WHERE plan_day_id = ?`, [day.id]
    );
    const sortOrder = (maxOrder?.maxOrd ?? 0) + 1;
    const result = await database.runAsync(
      `INSERT INTO plan_blocks (plan_day_id, name, type, sort_order, is_amrap, has_gps)
       VALUES (?, 'WOD', 'CIRCUIT', ?, 1, 0)`,
      [day.id, sortOrder]
    );
    block = { id: result.lastInsertRowId };
  }
  return swapWodBlock(block.id, newWodId);
}

export async function clearWarmupOnDate(date) {
  const database = await getDatabase();
  await database.runAsync(
    `DELETE FROM plan_exercises WHERE plan_block_id IN (
       SELECT pb.id FROM plan_blocks pb
       JOIN plan_days pd ON pd.id = pb.plan_day_id
       WHERE pd.date = ?
         AND (LOWER(pb.name) LIKE '%warm%' OR LOWER(pb.name) LIKE '%movement%'
              OR LOWER(pb.name) LIKE '%activation%' OR LOWER(pb.name) LIKE '%prep%')
     )`,
    [date]
  );
  return true;
}

export async function clearStrengthOnDate(date) {
  const database = await getDatabase();
  // Delete exercises from all non-warmup, non-WOD, non-cooldown blocks on this date
  await database.runAsync(
    `DELETE FROM plan_exercises WHERE plan_block_id IN (
       SELECT pb.id FROM plan_blocks pb
       JOIN plan_days pd ON pd.id = pb.plan_day_id
       WHERE pd.date = ?
         AND pb.is_amrap = 0
         AND LOWER(pb.name) IN ('main lifts','accessories','arm blaster','core')
         AND LOWER(pb.name) NOT LIKE '%warm%'
         AND LOWER(pb.name) NOT LIKE '%cool%'
         AND LOWER(pb.name) NOT LIKE '%stretch%'
         AND LOWER(pb.name) NOT LIKE '%mobility%'
         AND LOWER(pb.name) NOT LIKE '%active recovery%'
     )`,
    [date]
  );
  return true;
}

export async function removeWodOnDate(date, label) {
  const database = await getDatabase();
  const block = await database.getFirstAsync(
    `SELECT pb.id FROM plan_blocks pb
     JOIN plan_days pd ON pd.id = pb.plan_day_id
     WHERE pd.date = ? AND pb.is_amrap = 1
     ORDER BY pb.sort_order LIMIT 1`,
    [date]
  );
  if (!block) return false;
  await database.runAsync('DELETE FROM plan_exercises WHERE plan_block_id = ?', [block.id]);
  await database.runAsync(
    'UPDATE plan_blocks SET name = ?, is_amrap = 0 WHERE id = ?',
    [label || 'Active Recovery', block.id]
  );
  return true;
}

// Add exercise to warmup/cooldown block on a specific date
export async function addExerciseOnDate(date, exerciseId, sets, reps, weight, notes, blockPreference = 'warmup') {
  const database = await getDatabase();
  let block = null;

  if (blockPreference === 'main') {
    // Target accessory block first, then main lift block, then any non-WOD non-warmup block
    block = await database.getFirstAsync(
      `SELECT pb.id FROM plan_blocks pb
       JOIN plan_days pd ON pd.id = pb.plan_day_id
       WHERE pd.date = ? AND (LOWER(pb.name) LIKE '%accessor%' OR LOWER(pb.name) LIKE '%arm%' OR LOWER(pb.name) LIKE '%core%' OR LOWER(pb.name) LIKE '%finish%')
       ORDER BY pb.sort_order LIMIT 1`,
      [date]
    );
    if (!block) {
      block = await database.getFirstAsync(
        `SELECT pb.id FROM plan_blocks pb
         JOIN plan_days pd ON pd.id = pb.plan_day_id
         WHERE pd.date = ? AND LOWER(pb.name) NOT LIKE '%warm%' AND LOWER(pb.name) NOT LIKE '%cool%'
           AND LOWER(pb.name) NOT LIKE '%wod%' AND LOWER(pb.name) NOT LIKE '%amrap%'
           AND LOWER(pb.name) NOT LIKE '%emom%' AND LOWER(pb.name) NOT LIKE '%circuit%'
         ORDER BY pb.sort_order LIMIT 1`,
        [date]
      );
    }
  } else {
    // Default: warmup block
    block = await database.getFirstAsync(
      `SELECT pb.id FROM plan_blocks pb
       JOIN plan_days pd ON pd.id = pb.plan_day_id
       WHERE pd.date = ? AND (LOWER(pb.name) LIKE '%warm%' OR LOWER(pb.name) LIKE '%movement%' OR LOWER(pb.name) LIKE '%activation%' OR LOWER(pb.name) LIKE '%prep%')
       ORDER BY pb.sort_order LIMIT 1`,
      [date]
    );
  }

  if (!block) {
    // Final fallback: first block on that day
    block = await database.getFirstAsync(
      `SELECT pb.id FROM plan_blocks pb
       JOIN plan_days pd ON pd.id = pb.plan_day_id
       WHERE pd.date = ?
       ORDER BY pb.sort_order LIMIT 1`,
      [date]
    );
  }
  if (!block) return null;
  return addExerciseToBlock(block.id, exerciseId, sets, reps, weight, notes);
}

export async function swapWodBlock(planBlockId, newWodId) {
  const database = await getDatabase();

  // Get the new WOD data
  const wod = await database.getFirstAsync('SELECT * FROM wods WHERE id = ?', [newWodId]);
  if (!wod) return false;

  const profile = JSON.parse(await AsyncStorage.getItem('userProfile') || '{}');
  const { buildWodExercises } = require('../core/aiPlanGenerator');
  const movements = JSON.parse(wod.movements || '[]');
  if (!movements.length) return false;
  const {catalogSlot}=require('../core/benchmarkPlan');
  const siblings=await database.getAllAsync(
    'SELECT * FROM plan_blocks WHERE plan_day_id=(SELECT plan_day_id FROM plan_blocks WHERE id=?)',[planBlockId]);
  const slot=catalogSlot(wod,siblings,planBlockId,profile.sessionDuration);
  if (!slot) return false;
  const items=buildWodExercises({...wod, movements, rxWeight:wod.rx_weight},profile.equipmentDetails,profile.workingWeights,profile.experience);
  const {buildExerciseMenu}=require('../core/menuBuilder');
  const {detectArchetype}=require('../core/archetypes');
  const allowed=new Set(buildExerciseMenu(profile,detectArchetype(profile)).map(e=>e.id));
  if (!items.length || items.some(e=>!allowed.has(e.id))) return false;
  await database.runAsync('DELETE FROM plan_exercises WHERE plan_block_id = ?', [planBlockId]);
  for (const [i,item] of items.entries()) {
    await savePlanExercise({planBlockId,exerciseId:item.id,sortOrder:i,sets:item.sets,reps:item.reps,weight:item.weight,notes:item.notes,rest:null});
  }

  // Update block name, type, and time cap to match new WOD
  const wodType = wod.type || 'CIRCUIT';
  const isAmrap = /amrap|emom|for time|for reps/i.test(wodType) ? 1 : 0;
  await database.runAsync(
    'UPDATE plan_blocks SET name = ?, type = ?, is_amrap = ?, time_cap = ? WHERE id = ?',
    [`WOD: ${wod.name}`, wodType, isAmrap, slot, planBlockId]
  );

  console.log(`[WOD Swap] Block ${planBlockId} → ${wod.name} (${movements.length} movements)`);
  return true;
}

export async function saveAmrapRounds(planBlockId, rounds, elapsed = null) {
  const database = await getDatabase();
  if (elapsed != null) {
    await database.runAsync(
      'UPDATE plan_blocks SET amrap_rounds = ?, wod_elapsed = ? WHERE id = ?',
      [rounds, elapsed, planBlockId]
    );
  } else {
    await database.runAsync(
      'UPDATE plan_blocks SET amrap_rounds = ? WHERE id = ?',
      [rounds, planBlockId]
    );
  }
}

export async function completeDay(planDayId) {
  const database = await getDatabase();
  await database.runAsync(
    'UPDATE plan_days SET is_completed = 1, completed_at = ? WHERE id = ?',
    [new Date().toISOString(), planDayId]
  );
}

export async function swapExercise(planExerciseId, newExerciseId, oldExerciseId, day, restrictions={}, previewDose) {
  const database=await getDatabase();
  if (!day?.plan_id || !day.id || !day.date || !oldExerciseId) return null;
  const profile=JSON.parse(await require('./accountStorage').default.getItem('userProfile') || '{}');
  const {replacementPool,replacements,scaledDose}=require('../core/exerciseOptions');
  const exercise=replacements(oldExerciseId,replacementPool(profile,restrictions)).find(e=>e.id===newExerciseId);
  if (!exercise || database!==await getDatabase()) return null;
  const row=day.blocks?.flatMap(b=>b.exercises).find(e=>e.id===planExerciseId && e.exercise_id===oldExerciseId);
  const dose=row && (previewDose || oldExerciseId==='muscle_ups' || newExerciseId==='muscle_ups')
    ? scaledDose(row,newExerciseId,profile) : null;
  if (previewDose && (!dose || dose.sets!==previewDose.sets || dose.reps!==previewDose.reps)) return null;
  // Recheck in the UPDATE itself. A menu may have been open while a set,
  // note, session score or day completion finished saving.
  const result=await database.runAsync(
    `UPDATE plan_exercises SET exercise_id=?,swapped_from=?,weight=?,notes=NULL,
       sets=COALESCE(?,sets),reps=COALESCE(?,reps),
       planned_weight=NULL,adaptive_weight=NULL,planned_reps=NULL,adaptive_reps=NULL
     WHERE id=? AND exercise_id=? AND is_completed=0 AND actual_weight IS NULL
       AND actual_reps IS NULL AND logged_sets IS NULL AND COALESCE(has_user_note,0)=0
       AND NOT EXISTS (SELECT 1 FROM session_rpe r WHERE r.plan_exercise_id=plan_exercises.id)
       AND plan_block_id IN (
         SELECT b.id FROM plan_blocks b JOIN plan_days d ON d.id=b.plan_day_id
         WHERE d.id=? AND d.plan_id=? AND d.date=? AND d.is_rest_day=0 AND d.is_completed=0
           AND COALESCE(d.focus,'')<>'mobility' AND b.is_amrap=0 AND b.has_gps=0
           AND b.amrap_rounds IS NULL AND b.wod_elapsed IS NULL
           AND NOT EXISTS (SELECT 1 FROM plan_blocks p WHERE p.plan_day_id=d.id
             AND (p.name LIKE 'BENCHMARK%' OR p.name LIKE 'RETEST%'))
           AND NOT EXISTS (SELECT 1 FROM plan_exercises e JOIN plan_blocks x ON x.id=e.plan_block_id
             WHERE x.plan_day_id=d.id AND e.exercise_id=?))`,
    [newExerciseId,oldExerciseId,exercise.progressionModel==='load'?'Choose load':'BW',
      dose?.sets ?? null,dose?.reps ?? null,planExerciseId,oldExerciseId,day.id,day.plan_id,day.date,newExerciseId]);
  return result.changes===1 ? exercise : null;
}

// ═══════════════════════════════════════════════════════════════
// Performance Tracker Queries
// ═══════════════════════════════════════════════════════════════

export async function saveRunHistory(run) {
  const database = await getDatabase();
  await database.runAsync(
    `INSERT INTO run_history (date, run_type, total_time, total_distance, avg_pace, splits)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [run.date, run.runType, run.totalTime, run.totalDistance, run.avgPace, run.splits]
  );
}

export async function getRunHistory(limit = 20) {
  const database = await getDatabase();
  return database.getAllAsync(
    'SELECT * FROM run_history ORDER BY date DESC, id DESC LIMIT ?',
    [limit]
  );
}

export async function getRunStats() {
  const database = await getDatabase();
  const row = await database.getFirstAsync(
    `SELECT COUNT(*) as totalRuns,
            COALESCE(SUM(total_distance), 0) as totalDistance,
            COALESCE(SUM(total_time), 0) as totalTime
     FROM run_history`
  );
  return row;
}

export async function getPersonalRecords() {
  const database = await getDatabase();
  return database.getAllAsync(
    `SELECT e.name as exercise_name, e.id as exercise_id,
            MAX(CAST(pe.actual_weight AS REAL)) as best_weight,
            pd.date
     FROM plan_exercises pe
     JOIN plan_blocks pb ON pb.id = pe.plan_block_id
     JOIN plan_days pd ON pd.id = pb.plan_day_id
     JOIN exercises e ON e.id = pe.exercise_id
     WHERE pe.is_completed = 1
       AND pe.actual_weight IS NOT NULL
       AND pe.actual_weight != ''
       AND pe.actual_weight != 'BW'
       AND CAST(pe.actual_weight AS REAL) > 0
       AND e.category != 'cardio'
     GROUP BY pe.exercise_id
     ORDER BY best_weight DESC`
  );
}

export async function getWorkoutStats() {
  const database = await getDatabase();
  // A timed recovery session can be finished without checking off individual moves.
  const workouts = await database.getFirstAsync(
    `SELECT COUNT(DISTINCT pd.id) as completed
     FROM plan_days pd
     JOIN plan_blocks pb ON pb.plan_day_id = pd.id
     JOIN plan_exercises pe ON pe.plan_block_id = pb.id
     WHERE pd.is_rest_day = 0 AND (pe.is_completed = 1 OR (pd.focus = 'mobility' AND pd.is_completed = 1))`
  );
  const total = await database.getFirstAsync(
    `SELECT COUNT(*) as total FROM plan_days WHERE is_rest_day = 0`
  );
  const exercises = await database.getFirstAsync(
    `SELECT COUNT(*) as logged FROM plan_exercises WHERE is_completed = 1`
  );
  return {
    completedWorkouts: workouts.completed,
    totalWorkouts: total.total,
    completionRate: total.total > 0 ? Math.round((workouts.completed / total.total) * 100) : 0,
    exercisesLogged: exercises.logged,
  };
}

export async function getExerciseHistory(exerciseId, limit = 30) {
  const database = await getDatabase();
  return database.getAllAsync(
    `SELECT pe.actual_weight, pe.actual_reps, pe.notes, pe.sets, pe.weight as prescribed_weight,
            pe.reps as prescribed_reps, pd.date, pd.title as workout_title, pd.week_number
     FROM plan_exercises pe
     JOIN plan_blocks pb ON pb.id = pe.plan_block_id
     JOIN plan_days pd ON pd.id = pb.plan_day_id
     WHERE pe.exercise_id = ? AND pe.is_completed = 1
     ORDER BY pd.date DESC
     LIMIT ?`,
    [exerciseId, limit]
  );
}

export async function searchExercises(query) {
  const database = await getDatabase();
  return database.getAllAsync(
    `SELECT DISTINCT e.id, e.name, e.muscle_group, e.category
     FROM exercises e
     WHERE e.name LIKE ?
     ORDER BY e.name
     LIMIT 30`,
    [`%${query}%`]
  );
}

export async function getBiggestStrengthGains() {
  const database = await getDatabase();
  // Get exercises with 2+ logged sessions with numeric weight
  const rows = await database.getAllAsync(
    `SELECT pe.exercise_id, e.name as exercise_name,
            pe.actual_weight, pd.date
     FROM plan_exercises pe
     JOIN plan_blocks pb ON pb.id = pe.plan_block_id
     JOIN plan_days pd ON pd.id = pb.plan_day_id
     JOIN exercises e ON e.id = pe.exercise_id
     WHERE pe.is_completed = 1
       AND pe.actual_weight IS NOT NULL
       AND pe.actual_weight != ''
       AND pe.actual_weight != 'BW'
       AND CAST(pe.actual_weight AS REAL) > 0
     ORDER BY pe.exercise_id, pd.date ASC`
  );

  // Group by exercise, calculate first vs latest weight
  const byExercise = {};
  for (const row of rows) {
    if (!byExercise[row.exercise_id]) {
      byExercise[row.exercise_id] = { name: row.exercise_name, entries: [] };
    }
    byExercise[row.exercise_id].entries.push({
      weight: parseFloat(row.actual_weight),
      date: row.date,
    });
  }

  const gains = [];
  for (const [id, data] of Object.entries(byExercise)) {
    if (data.entries.length < 2) continue;
    const first = data.entries[0].weight;
    const latest = data.entries[data.entries.length - 1].weight;
    const gain = latest - first;
    if (gain > 0) {
      gains.push({ exercise_id: id, exercise_name: data.name, gain, from: first, to: latest });
    }
  }

  return gains.sort((a, b) => b.gain - a.gain).slice(0, 5);
}

// Week-over-week lift comparison for major compounds
// Returns: [{ exercise_name, exercise_id, thisWeek, lastWeek, delta, pctChange }]
export async function getWeekOverWeekLifts() {
  const database = await getDatabase();
  const today = localDay();

  // Use rolling 7-day calendar windows so "this week" always matches
  // what the user considers this week, regardless of plan week boundaries.
  // thisWeek  = last 7 days (including today)
  // lastWeek  = 8–14 days ago
  const thisWeekStart = new Date();
  thisWeekStart.setDate(thisWeekStart.getDate() - 6);
  const lastWeekStart = new Date();
  lastWeekStart.setDate(lastWeekStart.getDate() - 13);
  const lastWeekEnd = new Date();
  lastWeekEnd.setDate(lastWeekEnd.getDate() - 7);

  const thisStart = thisWeekStart.toISOString().split('T')[0];
  const lastStart = lastWeekStart.toISOString().split('T')[0];
  const lastEnd   = lastWeekEnd.toISOString().split('T')[0];

  // Get best actually-logged weight per exercise for both windows
  const thisWeekRows = await database.getAllAsync(
    `SELECT pe.exercise_id, e.name as exercise_name,
            MAX(CAST(pe.actual_weight AS REAL)) as best_weight
     FROM plan_exercises pe
     JOIN plan_blocks pb ON pb.id = pe.plan_block_id
     JOIN plan_days pd ON pd.id = pb.plan_day_id
     JOIN exercises e ON e.id = pe.exercise_id
     WHERE pd.date BETWEEN ? AND ?
       AND pe.is_completed = 1
       AND pe.actual_weight IS NOT NULL
       AND pe.actual_weight != 'BW' AND pe.actual_weight != ''
       AND CAST(pe.actual_weight AS REAL) > 0
       AND e.is_compound = 1
     GROUP BY pe.exercise_id`,
    [thisStart, today]
  );

  const lastWeekRows = await database.getAllAsync(
    `SELECT pe.exercise_id, e.name as exercise_name,
            MAX(CAST(pe.actual_weight AS REAL)) as best_weight
     FROM plan_exercises pe
     JOIN plan_blocks pb ON pb.id = pe.plan_block_id
     JOIN plan_days pd ON pd.id = pb.plan_day_id
     JOIN exercises e ON e.id = pe.exercise_id
     WHERE pd.date BETWEEN ? AND ?
       AND pe.is_completed = 1
       AND pe.actual_weight IS NOT NULL
       AND pe.actual_weight != 'BW' AND pe.actual_weight != ''
       AND CAST(pe.actual_weight AS REAL) > 0
       AND e.is_compound = 1
     GROUP BY pe.exercise_id`,
    [lastStart, lastEnd]
  );

  const byExercise = {};
  for (const row of thisWeekRows) {
    byExercise[row.exercise_id] = { name: row.exercise_name, thisWeek: row.best_weight, lastWeek: null };
  }
  for (const row of lastWeekRows) {
    if (!byExercise[row.exercise_id]) {
      byExercise[row.exercise_id] = { name: row.exercise_name, thisWeek: null, lastWeek: row.best_weight };
    } else {
      byExercise[row.exercise_id].lastWeek = row.best_weight;
    }
  }

  const results = [];
  for (const [id, data] of Object.entries(byExercise)) {
    if (data.thisWeek === null && data.lastWeek === null) continue;
    const tw = data.thisWeek ?? data.lastWeek;
    const lw = data.lastWeek ?? data.thisWeek;
    const delta = tw - lw;
    const pctChange = lw > 0 ? Math.round((delta / lw) * 100) : 0;
    results.push({ exercise_id: id, exercise_name: data.name, thisWeek: tw, lastWeek: lw, delta, pctChange });
  }

  return results.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 8);
}

// Run progression — weekly distance and pace trends
export async function getRunProgression() {
  const database = await getDatabase();
  return database.getAllAsync(
    `SELECT strftime('%W', date) as week_num,
            strftime('%Y', date) as year,
            COUNT(*) as run_count,
            SUM(total_distance) as total_distance,
            AVG(total_distance) as avg_distance,
            AVG(avg_pace) as avg_pace,
            MIN(avg_pace) as best_pace,
            MAX(total_distance) as longest_run
     FROM run_history
     WHERE total_distance > 0
     GROUP BY year, week_num
     ORDER BY year ASC, week_num ASC
     LIMIT 16`
  );
}

export async function getWeeklyProgress() {
  const database = await getDatabase();
  return database.getAllAsync(
    `SELECT week_number,
            COUNT(*) as total_days,
            SUM(CASE WHEN is_completed = 1 THEN 1 ELSE 0 END) as completed_days,
            phase
     FROM plan_days
     WHERE is_rest_day = 0
     GROUP BY week_number
     ORDER BY week_number ASC`
  );
}

// WOD progression — AMRAP rounds from plan_blocks over time
// Compare matching prescriptions within the same plan, including across ongoing blocks.
export async function previousBenchmark(workout,block) {
  if (!block || !/^(BENCHMARK|RETEST) · /.test(block.name)) return null;
  const db=await getDatabase();
  const suffix=block.name.split(' · ').slice(1).join(' · ');
  const rows=await db.getAllAsync(
    'SELECT b.id,d.date,b.amrap_rounds,b.wod_elapsed FROM plan_blocks b JOIN plan_days d ON d.id=b.plan_day_id '+
    'WHERE d.plan_id=? AND d.date<? AND b.name IN (?,?) AND b.type=? AND b.time_cap=? '+
    'AND (b.wod_elapsed>0 OR b.amrap_rounds IS NOT NULL) ORDER BY d.date DESC',
    [workout.plan_id,workout.date,'BENCHMARK · '+suffix,'RETEST · '+suffix,block.type,block.time_cap]);
  const signature=items=>JSON.stringify(items.map(e=>[e.exercise_id,e.reps,e.weight]));
  for(const row of rows) {
    const items=await db.getAllAsync('SELECT * FROM plan_exercises WHERE plan_block_id=? ORDER BY sort_order',[row.id]);
    if (items.some(e=>e.actual_reps==='SKIP') || signature(items)!==signature(block.exercises)) continue;
    if (block.type==='AMRAP' && /^\d+(\+\d+)?$/.test(row.amrap_rounds||'') &&
        (row.wod_elapsed>=1200 || (!row.wod_elapsed && row.amrap_rounds.includes('+'))))
      return row.date+' · '+row.amrap_rounds.replace('+',' rounds + ')+(row.amrap_rounds.includes('+')?' reps':' rounds');
    const cap=Number(block.time_cap.match(/(\d+) min cap/)?.[1])*60;
    if (block.type==='FOR TIME' && row.wod_elapsed>0 && row.wod_elapsed<cap &&
        (!/^3 rounds/.test(block.time_cap) || Number(row.amrap_rounds)===3))
      return row.date+' · '+Math.floor(row.wod_elapsed/60)+':'+String(row.wod_elapsed%60).padStart(2,'0');
  }
  return null;
}

export async function getWodProgression() {
  const database = await getDatabase();
  return database.getAllAsync(
    `SELECT pb.name as wod_name, pb.type as wod_type, pb.amrap_rounds, pb.time_cap, pb.wod_elapsed,
            pd.week_number, pd.date, pd.phase,
            (SELECT GROUP_CONCAT(
               COALESCE(e.name, pe.exercise_id) || ' @ ' || COALESCE(pe.actual_weight, pe.weight),
               ' / ')
             FROM plan_exercises pe
             LEFT JOIN exercises e ON e.id = pe.exercise_id
             WHERE pe.plan_block_id = pb.id
               AND (pe.actual_weight IS NOT NULL OR pe.weight IS NOT NULL)
               AND COALESCE(pe.actual_weight, pe.weight) != 'BW'
               AND (e.category IS NULL OR e.category != 'cardio')
            ) as exercise_weights,
            (SELECT GROUP_CONCAT(COALESCE(e.name, pe.exercise_id) || ' × ' || pe.reps, ', ')
             FROM plan_exercises pe
             LEFT JOIN exercises e ON e.id = pe.exercise_id
             WHERE pe.plan_block_id = pb.id
            ) as movements
     FROM plan_blocks pb
     JOIN plan_days pd ON pd.id = pb.plan_day_id
     WHERE pb.is_amrap = 1
       AND pd.is_completed = 1
       AND (
         (pb.amrap_rounds IS NOT NULL AND pb.amrap_rounds != '')
         OR (pb.wod_elapsed IS NOT NULL AND pb.wod_elapsed > 0)
       )
     ORDER BY pd.date ASC`
  );
}

// WOD stats summary — total WODs completed, best rounds, recent scores
export async function getWodStats() {
  const database = await getDatabase();

  // Count from plan_blocks (in-plan WODs)
  const planWods = await database.getFirstAsync(
    `SELECT COUNT(*) as total
     FROM plan_blocks pb
     JOIN plan_days pd ON pd.id = pb.plan_day_id
     WHERE pb.is_amrap = 1 AND pd.is_completed = 1`
  );

  // Count from wod_history (standalone WOD library)
  const libraryWods = await database.getFirstAsync(
    'SELECT COUNT(*) as total FROM wod_history'
  );

  // Best AMRAP rounds
  const bestAmrap = await database.getFirstAsync(
    `SELECT pb.name as wod_name, MAX(CAST(pb.amrap_rounds AS INTEGER)) as best_rounds, pb.time_cap
     FROM plan_blocks pb
     JOIN plan_days pd ON pd.id = pb.plan_day_id
     WHERE pb.is_amrap = 1
       AND pb.amrap_rounds IS NOT NULL
       AND pb.amrap_rounds != ''
       AND pd.is_completed = 1`
  );

  // Recent wod_history entries
  const recentScores = await database.getAllAsync(
    `SELECT wh.wod_id, COALESCE(wh.wod_name, w.name, wh.wod_id) as wod_name, wh.score, wh.score_type, wh.rx, wh.date
     FROM wod_history wh
     LEFT JOIN wods w ON w.id = wh.wod_id
     ORDER BY wh.date DESC
     LIMIT 10`
  );

  return {
    totalPlanWods: planWods?.total || 0,
    totalLibraryWods: libraryWods?.total || 0,
    bestAmrap,
    recentScores,
  };
}

export async function updateBlockRunType(blockId, runType) {
  const database = await getDatabase();
  await database.runAsync(
    'UPDATE plan_blocks SET type = ? WHERE id = ?',
    [runType, blockId]
  );
}

export async function getCardioExercisesForDate(date) {
  const database = await getDatabase();
  return database.getAllAsync(
    `SELECT pe.id, pe.exercise_id, e.name, e.category
     FROM plan_exercises pe
     JOIN plan_blocks pb ON pb.id = pe.plan_block_id
     JOIN plan_days pd ON pd.id = pb.plan_day_id
     JOIN exercises e ON e.id = pe.exercise_id
     WHERE pd.date = ? AND e.category = 'cardio'`,
    [date]
  );
}

export async function getRunExercisesForDate(date) {
  const database = await getDatabase();
  const block = await database.getFirstAsync(
    `SELECT pb.id FROM plan_blocks pb
     JOIN plan_days pd ON pd.id = pb.plan_day_id
     WHERE pd.date = ? AND pb.has_gps = 1
     LIMIT 1`,
    [date]
  );
  if (!block) return null;
  return database.getAllAsync(
    `SELECT pe.*, e.name FROM plan_exercises pe
     JOIN exercises e ON e.id = pe.exercise_id
     WHERE pe.plan_block_id = ? ORDER BY pe.sort_order`,
    [block.id]
  );
}

export async function getRunTypeForDate(date) {
  const database = await getDatabase();
  const block = await database.getFirstAsync(
    `SELECT pb.type as run_type
     FROM plan_blocks pb
     JOIN plan_days pd ON pd.id = pb.plan_day_id
     WHERE pd.date = ? AND pb.has_gps = 1
     LIMIT 1`,
    [date]
  );
  return block ? block.run_type : null;
}

// ═══════════════════════════════════════════════════════════════
// ExerciseDB Sync
// ═══════════════════════════════════════════════════════════════

export async function getExerciseCount() {
  const database = await getDatabase();
  const row = await database.getFirstAsync('SELECT COUNT(*) as count FROM exercises');
  return row.count;
}

export async function getExerciseFullById(exerciseId) {
  const database = await getDatabase();
  return database.getFirstAsync('SELECT * FROM exercises WHERE id = ?', [exerciseId]);
}

// ═══════════════════════════════════════════════════════════════
// Activity Log (freeform activity tracking)
// ═══════════════════════════════════════════════════════════════

export async function saveActivity(activity) {
  const database = await getDatabase();
  const result = await database.runAsync(
    `INSERT INTO activity_log (date, type, title, description, duration_minutes, distance_miles, pace, exercises, score, score_type, calories_est, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      activity.date || localDay(),
      activity.type || 'workout',
      activity.title || 'Activity',
      activity.description || null,
      activity.duration_minutes || null,
      activity.distance_miles || null,
      activity.pace || null,
      activity.exercises ? JSON.stringify(activity.exercises) : null,
      activity.score || null,
      activity.score_type || null,
      activity.calories_est || null,
      activity.notes || null,
    ]
  );
  return result.lastInsertRowId;
}

export async function getActivityLog(limit = 30) {
  const database = await getDatabase();
  return database.getAllAsync(
    'SELECT * FROM activity_log ORDER BY date DESC, created_at DESC LIMIT ?',
    [limit]
  );
}

export async function getActivityStats() {
  const database = await getDatabase();
  const total = await database.getFirstAsync('SELECT COUNT(*) as count FROM activity_log');
  const thisWeek = await database.getFirstAsync(
    "SELECT COUNT(*) as count FROM activity_log WHERE date >= date('now', '-7 days')"
  );
  const totalDuration = await database.getFirstAsync(
    'SELECT COALESCE(SUM(duration_minutes), 0) as total FROM activity_log'
  );
  const totalDistance = await database.getFirstAsync(
    'SELECT COALESCE(SUM(distance_miles), 0) as total FROM activity_log WHERE distance_miles > 0'
  );
  return {
    totalActivities: total?.count || 0,
    thisWeekActivities: thisWeek?.count || 0,
    totalDurationMinutes: totalDuration?.total || 0,
    totalDistanceMiles: totalDistance?.total || 0,
  };
}

export async function deleteActivity(id) {
  const database = await getDatabase();
  await database.runAsync('DELETE FROM activity_log WHERE id = ?', [id]);
}

// ═══════════════════════════════════════════════════════════════
// Custom Workout Sessions (structured logging with entries)
// ═══════════════════════════════════════════════════════════════

export async function saveCustomSession(session) {
  const database = await getDatabase();
  const result = await database.runAsync(
    `INSERT INTO custom_sessions (date, source, title, raw_input, duration_minutes, notes)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      session.date || localDay(),
      session.source || 'manual',
      session.title || 'Workout',
      session.raw_input || null,
      session.duration_minutes || null,
      session.notes || null,
    ]
  );
  const sessionId = result.lastInsertRowId;

  // Insert entries
  console.log(`[CustomSession] Saved session ${sessionId}: "${session.title}", ${session.entries?.length || 0} entries`);
  if (session.entries?.length > 0) {
    for (let i = 0; i < session.entries.length; i++) {
      const e = session.entries[i];
      await database.runAsync(
        `INSERT INTO custom_entries (session_id, exercise_seed_id, exercise_name, muscle_group, category,
         sets, reps, weight_lbs, duration_minutes, distance_miles, intensity, wod_id, wod_score, wod_score_type, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [sessionId, e.exercise_seed_id || null, e.exercise_name || 'Unknown', e.muscle_group || null,
         e.category || 'strength', e.sets || null, e.reps || null, e.weight_lbs || null,
         e.duration_minutes || null, e.distance_miles || null, e.intensity || null,
         e.wod_id || null, e.wod_score || null, e.wod_score_type || null, i]
      );
    }
  }
  return sessionId;
}

export async function getCustomSessions(limit = 30) {
  const database = await getDatabase();
  const sessions = await database.getAllAsync(
    'SELECT * FROM custom_sessions ORDER BY date DESC, created_at DESC LIMIT ?', [limit]
  );
  for (const s of sessions) {
    s.entries = await database.getAllAsync(
      'SELECT * FROM custom_entries WHERE session_id = ? ORDER BY sort_order', [s.id]
    );
  }
  return sessions;
}

export async function deleteCustomSession(id) {
  const database = await getDatabase();
  await database.runAsync('DELETE FROM custom_entries WHERE session_id = ?', [id]);
  await database.runAsync('DELETE FROM custom_sessions WHERE id = ?', [id]);
}

// Unified exercise history — merges plan logs + custom logs for a given exercise
export async function getUnifiedExerciseHistory(exerciseSeedId, limit = 30) {
  const database = await getDatabase();
  // Plan exercises
  const planRows = await database.getAllAsync(
    `SELECT pe.actual_weight as weight, pe.actual_reps as reps, pe.sets, pd.date, pd.week_number, 'plan' as source
     FROM plan_exercises pe
     JOIN plan_blocks pb ON pb.id = pe.plan_block_id
     JOIN plan_days pd ON pd.id = pb.plan_day_id
     WHERE pe.exercise_id = ? AND pe.is_completed = 1 AND pe.actual_weight IS NOT NULL
     ORDER BY pd.date DESC LIMIT ?`,
    [exerciseSeedId, limit]
  );
  // Custom entries
  const customRows = await database.getAllAsync(
    `SELECT ce.weight_lbs as weight, ce.reps, ce.sets, cs.date, NULL as week_number, 'custom' as source
     FROM custom_entries ce
     JOIN custom_sessions cs ON cs.id = ce.session_id
     WHERE ce.exercise_seed_id = ? AND ce.weight_lbs IS NOT NULL
     ORDER BY cs.date DESC LIMIT ?`,
    [exerciseSeedId, limit]
  );
  // Merge and sort by date
  return [...planRows, ...customRows]
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    .slice(0, limit);
}

// Unified PR board — best weight across plan + custom for each exercise
export async function getUnifiedPersonalRecords() {
  const database = await getDatabase();
  // Plan PRs
  const planPRs = await database.getAllAsync(
    `SELECT pe.exercise_id as exercise_seed_id, e.name as exercise_name,
            MAX(CAST(pe.actual_weight AS REAL)) as best_weight, pd.date
     FROM plan_exercises pe
     JOIN plan_blocks pb ON pb.id = pe.plan_block_id
     JOIN plan_days pd ON pd.id = pb.plan_day_id
     JOIN exercises e ON e.id = pe.exercise_id
     WHERE pe.is_completed = 1 AND pe.actual_weight IS NOT NULL
       AND pe.actual_weight != '' AND pe.actual_weight != 'BW'
       AND CAST(pe.actual_weight AS REAL) > 0
     GROUP BY pe.exercise_id`
  );
  // Custom PRs — include entries with OR without exercise_seed_id
  const customPRs = await database.getAllAsync(
    `SELECT ce.exercise_seed_id, ce.exercise_name,
            MAX(ce.weight_lbs) as best_weight, cs.date
     FROM custom_entries ce
     JOIN custom_sessions cs ON cs.id = ce.session_id
     WHERE ce.weight_lbs > 0
     GROUP BY COALESCE(ce.exercise_seed_id, ce.exercise_name)`
  );
  // Merge — keep best across both sources, key by seed_id or name
  const prMap = {};
  for (const pr of [...planPRs, ...customPRs]) {
    const key = pr.exercise_seed_id || pr.exercise_name;
    if (!prMap[key] || pr.best_weight > prMap[key].best_weight) {
      prMap[key] = pr;
    }
  }
  return Object.values(prMap).sort((a, b) => b.best_weight - a.best_weight);
}

// Muscle group volume distribution — weekly sets by muscle group from plan + custom
export async function getMuscleGroupVolume(weeks = 8) {
  const database = await getDatabase();
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - weeks * 7);
  const cutoffStr = cutoff.toISOString().split('T')[0];

  // Plan volume by muscle group per week
  const planVol = await database.getAllAsync(
    `SELECT pd.week_number, e.muscle_group, COUNT(*) as total_sets
     FROM plan_exercises pe
     JOIN plan_blocks pb ON pb.id = pe.plan_block_id
     JOIN plan_days pd ON pd.id = pb.plan_day_id
     JOIN exercises e ON e.id = pe.exercise_id
     WHERE pe.is_completed = 1 AND pd.date >= ? AND COALESCE(pd.focus, '') != 'mobility'
     GROUP BY pd.week_number, e.muscle_group`,
    [cutoffStr]
  );

  // Custom volume by muscle group per week
  const customVol = await database.getAllAsync(
    `SELECT strftime('%W', cs.date) as week_num, ce.muscle_group,
            SUM(COALESCE(ce.sets, 1)) as total_sets
     FROM custom_entries ce
     JOIN custom_sessions cs ON cs.id = ce.session_id
     WHERE cs.date >= ? AND ce.muscle_group IS NOT NULL
     GROUP BY week_num, ce.muscle_group`,
    [cutoffStr]
  );

  return { plan: planVol, custom: customVol };
}

// Weekly activity summary — plan + custom combined
export async function getWeeklyActivitySummary() {
  const database = await getDatabase();
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 7);
  const cutoffStr = cutoff.toISOString().split('T')[0];

  const planSessions = await database.getFirstAsync(
    `SELECT COUNT(DISTINCT pd.id) as count
     FROM plan_days pd
     JOIN plan_blocks pb ON pb.plan_day_id = pd.id
     JOIN plan_exercises pe ON pe.plan_block_id = pb.id
     WHERE pd.date >= ? AND pd.is_rest_day = 0
       AND (pe.is_completed = 1 OR (pd.focus = 'mobility' AND pd.is_completed = 1))`,
    [cutoffStr]
  );
  const customSessions = await database.getFirstAsync(
    'SELECT COUNT(*) as count FROM custom_sessions WHERE date >= ?', [cutoffStr]
  );
  const customCardioMin = await database.getFirstAsync(
    `SELECT COALESCE(SUM(ce.duration_minutes), 0) as total
     FROM custom_entries ce JOIN custom_sessions cs ON cs.id = ce.session_id
     WHERE cs.date >= ? AND ce.category IN ('cardio', 'sport')`,
    [cutoffStr]
  );

  return {
    planSessions: planSessions?.count || 0,
    customSessions: customSessions?.count || 0,
    customCardioMinutes: customCardioMin?.total || 0,
  };
}

// Search WODs from seed library
export async function searchWods(query) {
  const database = await getDatabase();
  return database.getAllAsync(
    `SELECT id, name, category, type, movements, scheme, difficulty, time_cap
     FROM wods WHERE name LIKE ? ORDER BY name LIMIT 20`,
    [`%${query}%`]
  );
}

// Get all WODs grouped by category
export async function getWodsByCategory() {
  const database = await getDatabase();
  return database.getAllAsync(
    'SELECT id, name, category, type, movements, scheme, difficulty, time_cap FROM wods ORDER BY category, name'
  );
}

// Search seed exercises with muscle group filter
export async function searchSeedExercises(query, muscleGroup) {
  const database = await getDatabase();
  let sql = "SELECT id, name, muscle_group, category, is_compound FROM exercises WHERE source = 'seed'";
  const params = [];
  if (query) {
    sql += ' AND name LIKE ?';
    params.push(`%${query}%`);
  }
  if (muscleGroup) {
    sql += ' AND muscle_group = ?';
    params.push(muscleGroup);
  }
  sql += ' ORDER BY name LIMIT 30';
  return database.getAllAsync(sql, params);
}

// ═══════════════════════════════════════════════════════════════
// WOD History
// ═══════════════════════════════════════════════════════════════

export async function saveWodResult(wodId, score, scoreType, rx, notes) {
  const database = await getDatabase();
  await database.runAsync(
    'INSERT INTO wod_history (wod_id, date, score, score_type, rx, notes, wod_name) VALUES (?, ?, ?, ?, ?, ?, (SELECT name FROM wods WHERE id = ?))',
    [wodId, localDay(), score, scoreType, rx ? 1 : 0, notes, wodId]
  );
}

export async function getWodHistory(wodId) {
  const database = await getDatabase();
  return database.getAllAsync(
    'SELECT * FROM wod_history WHERE wod_id = ? ORDER BY date DESC',
    [wodId]
  );
}

export async function getAllCompletedWodIds() {
  const database = await getDatabase();
  const rows = await database.getAllAsync(
    'SELECT DISTINCT wod_id FROM wod_history'
  );
  return rows.map(r => r.wod_id);
}

export async function getWodBestScore(wodId) {
  const database = await getDatabase();
  return database.getFirstAsync(
    'SELECT * FROM wod_history WHERE wod_id = ? ORDER BY date DESC LIMIT 1',
    [wodId]
  );
}

// ═══════════════════════════════════════════════════════════════
// RPE / Autoregulation
// ═══════════════════════════════════════════════════════════════

export async function saveRpe(planExerciseId, setNumber, rpe, feedback) {
  const database = await getDatabase();
  await database.runAsync(
    'INSERT INTO session_rpe (plan_exercise_id, set_number, rpe, feedback) VALUES (?, ?, ?, ?)',
    [planExerciseId, setNumber, rpe, feedback]
  );
}

export async function getRecentRpeForExercise(exerciseId, limit = 10) {
  const database = await getDatabase();
  return database.getAllAsync(
    `SELECT sr.rpe, sr.feedback, sr.set_number, pd.date
     FROM session_rpe sr
     JOIN plan_exercises pe ON pe.id = sr.plan_exercise_id
     JOIN plan_blocks pb ON pb.id = pe.plan_block_id
     JOIN plan_days pd ON pd.id = pb.plan_day_id
     WHERE pe.exercise_id = ?
     ORDER BY pd.date DESC, sr.set_number ASC
     LIMIT ?`,
    [exerciseId, limit]
  );
}

export async function getAverageRpeForExercise(exerciseId) {
  const database = await getDatabase();
  const row = await database.getFirstAsync(
    `SELECT AVG(sr.rpe) as avg_rpe
     FROM session_rpe sr
     JOIN plan_exercises pe ON pe.id = sr.plan_exercise_id
     WHERE pe.exercise_id = ?`,
    [exerciseId]
  );
  return row?.avg_rpe;
}

// ═══════════════════════════════════════════════════════════════
// Injury Tracking
// ═══════════════════════════════════════════════════════════════

export async function saveInjury(bodyPart, severity, notes) {
  const database = await getDatabase();
  await database.runAsync(
    'INSERT INTO injuries (body_part, severity, reported_at, notes) VALUES (?, ?, ?, ?)',
    [bodyPart, severity, new Date().toISOString(), notes]
  );
}

export async function getActiveInjuries() {
  const database = await getDatabase();
  return database.getAllAsync('SELECT * FROM injuries WHERE is_active = 1 ORDER BY reported_at DESC');
}

export async function recoverInjury(injuryId) {
  const database = await getDatabase();
  await database.runAsync(
    'UPDATE injuries SET is_active = 0, recovered_at = ? WHERE id = ?',
    [new Date().toISOString(), injuryId]
  );
}

export async function clearAllInjuries() {
  const database = await getDatabase();
  const active = await database.getAllAsync('SELECT id FROM injuries WHERE is_active = 1');
  await database.runAsync('UPDATE injuries SET is_active = 0, recovered_at = ? WHERE is_active = 1', [new Date().toISOString()]);
  return active.length;
}

export async function swapWorkoutDays(date1, date2, planId) {
  const database = await getDatabase();
  const day1 = await database.getFirstAsync('SELECT * FROM plan_days WHERE date = ? AND plan_id = ?', [date1,planId]);
  const day2 = await database.getFirstAsync('SELECT * FROM plan_days WHERE date = ? AND plan_id = ?', [date2,planId]);
  if (!day1 || !day2) return false;

  // Swap day-level fields
  await database.runAsync(
    'UPDATE plan_days SET title = ?, focus = ?, phase = ?, color = ?, emoji = ?, is_rest_day = ? WHERE id = ?',
    [day2.title, day2.focus, day2.phase, day2.color, day2.emoji, day2.is_rest_day, day1.id]
  );
  await database.runAsync(
    'UPDATE plan_days SET title = ?, focus = ?, phase = ?, color = ?, emoji = ?, is_rest_day = ? WHERE id = ?',
    [day1.title, day1.focus, day1.phase, day1.color, day1.emoji, day1.is_rest_day, day2.id]
  );

  await database.runAsync(
    'UPDATE plan_blocks SET plan_day_id = CASE WHEN plan_day_id = ? THEN ? ELSE ? END WHERE plan_day_id IN (?, ?)',
    [day1.id,day2.id,day1.id,day1.id,day2.id]
  );

  return true;
}

// ═══════════════════════════════════════════════════════════════
// Coach Messages
// ═══════════════════════════════════════════════════════════════

export async function saveCoachMessage(sessionId, role, content, actions) {
  const database = await getDatabase();
  await database.runAsync(
    'INSERT INTO coach_messages (session_id, role, content, actions) VALUES (?, ?, ?, ?)',
    [sessionId, role, content, actions ? JSON.stringify(actions) : null]
  );
}

export async function getCoachMessages(sessionId, limit = 20) {
  const database = await getDatabase();
  return database.getAllAsync(
    'SELECT * FROM (SELECT * FROM coach_messages WHERE session_id = ? ORDER BY id DESC LIMIT ?) ORDER BY id',
    [sessionId, limit]
  );
}

export async function getCoachMessageCountThisWeek() {
  const database = await getDatabase();
  const monday = new Date();
  monday.setDate(monday.getDate() - monday.getDay() + 1);
  monday.setHours(0, 0, 0, 0);
  const row = await database.getFirstAsync(
    "SELECT COUNT(*) as count FROM coach_messages WHERE role = 'user' AND created_at >= ?",
    [monday.toISOString()]
  );
  return row?.count || 0;
}

// ═══════════════════════════════════════════════════════════════
// Plan Rationales — stores Claude's reasoning for exercise selection
// ═══════════════════════════════════════════════════════════════

export async function savePlanRationales(planId, archetype, selections) {
  const database = await getDatabase();
  await database.runAsync(
    `INSERT INTO plan_rationales (plan_id, archetype, exercise_selections, wod_selections, rationales, excluded_rationale)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      planId,
      archetype || '',
      JSON.stringify((selections.days || []).map(d => ({ title: d.title, compounds: d.compounds, accessories: d.accessories }))),
      JSON.stringify(selections.wodPool || []),
      JSON.stringify((selections.days || []).map(d => d.rationale || '')),
      selections.excludedRationale || '',
    ]
  );
}

// The same definition protects drafts during replacement, travel and gear changes.
export const loggedDaySQL=`(d.is_completed=1 OR EXISTS (
  SELECT 1 FROM plan_blocks b LEFT JOIN plan_exercises e ON e.plan_block_id=b.id
  WHERE b.plan_day_id=d.id AND (b.amrap_rounds IS NOT NULL OR b.wod_elapsed>0 OR
    e.is_completed=1 OR COALESCE(e.actual_weight,'')<>'' OR COALESCE(e.actual_reps,'')<>''
    OR e.has_user_note=1 OR e.logged_sets IS NOT NULL OR EXISTS (SELECT 1 FROM session_rpe r WHERE r.plan_exercise_id=e.id))))`;

function scoreLabel(b) {
  return [b.name,b.amrap_rounds!=null ? Number(b.amrap_rounds)+' rounds' : '',
    b.wod_elapsed>0 ? b.wod_elapsed+' s' : ''].filter(Boolean).join(' · ');
}

export async function getWorkoutLog(limit = 30) {
  const database = await getDatabase();
  // Limit by days before joining, so long sessions never truncate history.
  const rows=await database.getAllAsync(
    `SELECT d.id day_id,d.date,d.title,d.week_number,d.phase,d.focus,d.is_completed done,
      b.id block_id,b.name,b.amrap_rounds,b.wod_elapsed,e.is_completed logged,e.actual_reps,
      e.actual_weight,e.logged_sets,e.sets,e.notes,e.has_user_note,e.weight prescribed,
      COALESCE(x.name,e.exercise_id) exercise_name
    FROM (SELECT d.* FROM plan_days d WHERE d.is_rest_day=0 AND ${loggedDaySQL}
          ORDER BY d.date DESC,d.id DESC LIMIT ?) d
    LEFT JOIN plan_blocks b ON b.plan_day_id=d.id LEFT JOIN plan_exercises e ON e.plan_block_id=b.id
    LEFT JOIN exercises x ON x.id=e.exercise_id ORDER BY d.date DESC,d.id DESC,b.sort_order,e.sort_order`,[limit]);
  const byDay=new Map(),scored=new Set();
  for (const r of rows) {
    if (!byDay.has(r.day_id)) byDay.set(r.day_id,{id:r.day_id,date:r.date,title:r.title,week:r.week_number,
      phase:r.phase,focus:r.focus,partial:!r.done,exercises:[],scores:[]});
    const day=byDay.get(r.day_id);
    if ((r.amrap_rounds!=null || r.wod_elapsed>0) && !scored.has(r.block_id)) {
      day.scores.push(scoreLabel(r));
      scored.add(r.block_id);
    }
    if (r.actual_reps!=='SKIP' && (r.logged || r.actual_reps || r.actual_weight || r.logged_sets || r.has_user_note))
      day.exercises.push(r);
  }
  const snapshots=await database.getAllAsync(
    'SELECT id, snapshot FROM workout_history WHERE snapshot IS NOT NULL ORDER BY date DESC, id DESC LIMIT ?', [limit]);
  const archived=[];
  for (const entry of snapshots) {
    let day;
    try { day=JSON.parse(entry.snapshot); } catch { continue; }
    if (!day?.date || !Array.isArray(day.blocks)) continue;
    const exercises=day.blocks.flatMap(b=>b.exercises || [])
      .filter(e=>e.actual_reps!=='SKIP' && (e.is_completed || e.actual_reps || e.actual_weight || e.logged_sets || e.has_user_note))
      .map(e=>({...e,exercise_name:e.name || e.exercise_id,logged:e.is_completed,prescribed:e.weight}));
    archived.push({id:'archive-'+entry.id,date:day.date,title:day.title,week:day.week_number,
      phase:day.phase,focus:day.focus,archived:true,partial:!day.is_completed,exercises,
      scores:day.blocks.filter(b=>b.amrap_rounds!=null || b.wod_elapsed>0)
        .map(scoreLabel)});
  }
  return [...byDay.values(),...archived].sort((a,b)=>b.date.localeCompare(a.date)).slice(0, limit);
}

export async function getFullPlanContext(planId) {
  const database = await getDatabase();
  // Get all plan days past + future with exercise summaries
  const days = await database.getAllAsync(
    `SELECT pd.date, pd.title, pd.week_number, pd.phase, pd.focus, pd.is_rest_day, pd.is_completed,
            GROUP_CONCAT(
              CASE WHEN pd.focus = 'mobility' THEN COALESCE(e.name, pe.exercise_id) || ' ' || pe.sets
                   WHEN pb.is_amrap = 1 THEN pb.name
                   ELSE COALESCE(e.name, pe.exercise_id) || ' ' || COALESCE(pe.actual_weight, pe.weight, '') || 'lb x' || COALESCE(pe.actual_reps, pe.reps, '')
              END, ' | '
            ) as summary
     FROM plan_days pd
     LEFT JOIN plan_blocks pb ON pb.plan_day_id = pd.id AND pd.is_rest_day = 0
     LEFT JOIN plan_exercises pe ON pe.plan_block_id = pb.id
     LEFT JOIN exercises e ON e.id = pe.exercise_id
     WHERE pd.plan_id = ?
     GROUP BY pd.id
     ORDER BY pd.date`,
    [planId]
  );
  return days;
}

export async function getWodByName(name) {
  const database = await getDatabase();
  return database.getFirstAsync(
    `SELECT * FROM wods WHERE LOWER(name) LIKE LOWER(?) LIMIT 1`,
    [`%${name}%`]
  );
}

export async function getRecentActualWeights(limitDays = 28) {
  const database = await getDatabase();
  const rows = await database.getAllAsync(
    `SELECT COALESCE(e.name, pe.exercise_id) as name, pe.exercise_id, pe.actual_weight, pe.weight as prescribed, pd.date
     FROM plan_exercises pe
     JOIN plan_blocks pb ON pb.id = pe.plan_block_id
     JOIN plan_days pd ON pd.id = pb.plan_day_id
     LEFT JOIN exercises e ON e.id = pe.exercise_id
     WHERE pe.is_completed = 1
       AND pe.actual_weight IS NOT NULL
       AND pe.actual_weight != ''
       AND pe.actual_weight NOT LIKE 'BW%'
       AND CAST(pe.actual_weight AS REAL) > 0
       AND (e.category IS NULL OR e.category != 'cardio')
       AND pd.date >= date('now', '-' || ? || ' days')
     ORDER BY pd.date DESC`,
    [limitDays],
  );
  // Deduplicate — keep most recent per exercise
  const seen = {};
  const result = [];
  for (const row of rows) {
    if (!seen[row.exercise_id]) {
      seen[row.exercise_id] = true;
      result.push(row);
    }
    if (result.length >= 20) break;
  }
  return result;
}

export async function getPlanRationales(planId) {
  const database = await getDatabase();
  return database.getFirstAsync(
    'SELECT * FROM plan_rationales WHERE plan_id = ? ORDER BY created_at DESC LIMIT 1',
    [planId]
  );
}

// User Equipment
// ═══════════════════════════════════════════════════════════════

export async function saveUserEquipment(items) {
  const database = await getDatabase();
  await database.runAsync('DELETE FROM user_equipment');
  for (const item of items) {
    await database.runAsync(
      'INSERT INTO user_equipment (equipment_type, name, max_weight, available_weights, notes) VALUES (?, ?, ?, ?, ?)',
      [item.type, item.name, item.maxWeight || null, JSON.stringify(item.availableWeights || []), item.notes || null]
    );
  }
}

export async function getUserEquipment() {
  const database = await getDatabase();
  return database.getAllAsync('SELECT * FROM user_equipment ORDER BY equipment_type');
}

export async function getMaxWeightForEquipment(equipmentType) {
  const database = await getDatabase();
  const row = await database.getFirstAsync(
    'SELECT max_weight, available_weights FROM user_equipment WHERE equipment_type = ? LIMIT 1',
    [equipmentType]
  );
  return row;
}

export async function deleteAllPlanData() {
  const database = await getDatabase();
  await database.withTransactionAsync(async()=>{
    for (const row of await database.getAllAsync('SELECT DISTINCT plan_id FROM plan_days'))
      await deletePlan(row.plan_id);
    await database.runAsync('DELETE FROM plan_activation');
  });
}

export async function deletePlan(planId) {
  const database = await getDatabase();
  // Get all day IDs for this plan
  const days = await database.getAllAsync('SELECT id FROM plan_days WHERE plan_id = ?', [planId]);
  const dayIds = days.map(d => d.id);

  if (dayIds.length > 0) {
    // Snapshot completed days and in-progress work inside the replacement transaction.
    const loggedDays = await database.getAllAsync(
      'SELECT d.* FROM plan_days d WHERE d.plan_id=? AND '+loggedDaySQL,[planId]);
    for (const day of loggedDays) {
      const workout = await getWorkoutForDate(day.date, planId);
      workout.effort=await database.getAllAsync('SELECT r.* FROM session_rpe r JOIN plan_exercises e ON r.plan_exercise_id=e.id '+
        'JOIN plan_blocks b ON b.id=e.plan_block_id WHERE b.plan_day_id=?',[day.id]);
      await database.runAsync(
        `INSERT INTO workout_history (date, plan_day_id, title, phase, exercises_completed, exercises_total, snapshot)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          day.date, day.id, day.title, day.phase,
          workout.blocks.reduce((sum, b) => sum + b.exercises.filter(e => e.is_completed).length, 0),
          workout.blocks.reduce((sum, b) => sum + b.exercises.length, 0),
          JSON.stringify(workout),
        ]
      );
    }

    await database.runAsync('DELETE FROM session_rpe WHERE plan_exercise_id IN ('+
      'SELECT e.id FROM plan_exercises e JOIN plan_blocks b ON b.id=e.plan_block_id JOIN plan_days d ON d.id=b.plan_day_id WHERE d.plan_id=?)',[planId]);
    // Delete plan data (cascading)
    for (const dayId of dayIds) {
      const blocks = await database.getAllAsync('SELECT id FROM plan_blocks WHERE plan_day_id = ?', [dayId]);
      for (const block of blocks) {
        await database.runAsync('DELETE FROM plan_exercises WHERE plan_block_id = ?', [block.id]);
      }
      await database.runAsync('DELETE FROM plan_blocks WHERE plan_day_id = ?', [dayId]);
    }
    await database.runAsync('DELETE FROM plan_days WHERE plan_id = ?', [planId]);
  }
}
