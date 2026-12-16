// GritOS AI Coach API Client
// Routes through Supabase Edge Function (API key stays server-side)

import Constants from 'expo-constants';
import { getAuthToken } from './supabase';
import { COACH_MODEL, INTENT_PROMPT, parseIntent } from '../core/coachIntent';

const SUPABASE_URL = Constants.expoConfig?.extra?.supabaseUrl || 'https://nyvanilszqnjdwmxnybd.supabase.co';
const PROXY_URL = `${SUPABASE_URL}/functions/v1/claude-proxy`;
const TIMEOUT = 15000;

// Strip markdown + internal IDs from responses — chat UI renders plain text
function stripMarkdown(text) {
  if (!text) return '';
  return text
    .replace(/\*\*([^*]+)\*\*/g, '$1')  // **bold** → bold
    .replace(/\*([^*]+)\*/g, '$1')      // *italic* → italic
    .replace(/__([^_]+)__/g, '$1')      // __bold__ → bold
    .replace(/_([^_]+)_/g, '$1')        // _italic_ → italic
    .replace(/^#{1,4}\s+/gm, '')        // ## heading → heading
    .replace(/^[-*]\s+/gm, '- ')        // keep list dashes clean
    .replace(/`([^`]+)`/g, '$1')        // `code` → code
    .replace(/\s*\(id:\s*\d+\)/gi, '')  // (id:24943) → removed
    .replace(/\s*\(planExerciseId:\s*\d+\)/gi, '') // (planExerciseId:123) → removed
    .replace(/\bid:\s*\d+\b/gi, '')     // id:24943 → removed
    .replace(/\s*\([a-z_]+\)/g, '')     // (bench_press) exercise IDs → removed
    .replace(/\bm'\b/gi, 'mate')         // m' → mate (contracted Aussie slang)
    .replace(/\s{2,}/g, ' ')            // collapse double spaces
    .trim();
}

// Sanitize user input — cap length, strip weird chars
function sanitizeInput(text, maxLen = 500) {
  if (!text) return '';
  // Remove control chars and excessive whitespace
  let clean = text.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '').trim();
  // Cap length
  if (clean.length > maxLen) clean = clean.substring(0, maxLen) + '...';
  return clean;
}

// One authenticated request per free-form turn. The answer or interpretation
// comes back in the same envelope. Never issue a second call for bad JSON.
export function intentPayload(messages,context,tier='free') {
  const recent=messages.slice(-8).map(m=>({role:m.role,content:sanitizeInput(m.content,m.role==='user'?1500:1600)}));
  const first=recent.find(m=>m.role==='user');
  if (!first || messages.at(-1)?.content?.length>1500) return null;
  first.content=buildContextInner(context)+'\n\nUser says: '+first.content;
  return {
    task:'coach',model:COACH_MODEL,max_tokens:450,
    system:INTENT_PROMPT+(tier==='pro'?'\nKeep the answer message under 500 characters.':''),
    messages:recent
  };
}

export async function requestCoachIntent(messages,context,tier='free',onFallback) {
  const fallback=code=>{onFallback?.(code);return null;};
  const body=intentPayload(messages,context,tier);
  if (!body) return fallback('invalid_request');
  const token=await getAuthToken();
  if (!token) throw new Error('Not authenticated — please sign in');
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),TIMEOUT);
  try {
    const response=await fetch(PROXY_URL,{
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},
      body:JSON.stringify(body),
      signal:controller.signal
    });
    if (!response.ok) {
      // An upstream provider outage is distinct from an expired athlete session.
      const detail=await response.json().catch(()=>null);
      if (/^Claude API error:/.test(detail?.error)) return fallback('provider');
      throw new Error('Coach API '+response.status);
    }
    const result=await response.json().catch(()=>null);
    if (!result) return fallback('invalid_response');
    if (result.stop_reason==='max_tokens') return fallback('truncated');
    const intent=parseIntent(result.content?.[0]?.text);
    if (!intent) return fallback('no_valid_intent');
    if (intent?.intent==='answer') intent.message=stripMarkdown(intent.message);
    return intent;
  } finally {
    clearTimeout(timer);
  }
}

function buildContextInner(context) {
  const parts = [];

  // User's preferred units
  try {
    const { getUnits } = require('../utils/units');
    const units = getUnits();
    parts.push(`UNITS: ${units === 'metric' ? 'metric (kg, km)' : 'imperial (lb, mi)'} — always respond using these units`);
  } catch {}

  if (context.profile) {
    const p = context.profile;
    const goals = [].concat(p.goals || p.fitnessGoals || p.goal || []).join(', ');
    let userLine = `USER: Goals:${goals}, Exp:${p.experience}, Style:${p.workoutStyles || p.workoutStyle || 'unspecified'}, Body:${p.bodyCompGoals || p.bodyCompGoal || 'unspecified'}`;
    if (p.sex) userLine += `, Sex:${p.sex}`;
    if (p.weight) userLine += `, ${p.weight}lb`;
    if (p.height) userLine += `, ${p.height}`;
    if (p.bmi) userLine += `, BMI:${p.bmi}`;
    parts.push(userLine);
    if (p.workingWeights && Object.keys(p.workingWeights).length > 0) {
      const ww = Object.entries(p.workingWeights).map(([k, v]) => `${k}:${v}lb`).join(',');
      parts.push(`Working maxes: ${ww}`);
    }
    if (p.additionalNotes) parts.push(`Notes: ${sanitizeInput(p.additionalNotes, 300)}`);
    if (p.equipment?.length) {
      parts.push(`EQUIPMENT AVAILABLE: ${p.equipment.join(', ')} — always check this before suggesting swaps, never ask the user what equipment they have`);
    }
    if (p.runningLevel) {
      const runDesc = { none: 'non-runner (start very easy, short distances)', beginner: 'beginner runner (under 2 miles comfortable)', intermediate: 'intermediate runner (2-5 miles comfortable)', strong: 'strong runner (5+ miles, solid aerobic base)' }[p.runningLevel] || p.runningLevel;
      parts.push(`Running fitness: ${runDesc}`);
    }
    if (p.hasRaceDate && p.eventDate) {
      const today = context.today || new Date().toISOString().split('T')[0];
      const weeksOut = Math.round((new Date(p.eventDate + 'T12:00:00') - new Date(today + 'T12:00:00')) / (7 * 24 * 3600 * 1000));
      const raceLabel = p.raceType ? `${p.raceType} race` : 'race';
      parts.push(`RACE: ${raceLabel} on ${p.eventDate} (${weeksOut > 0 ? `${weeksOut} weeks away` : 'race week'}). Never ask the athlete when their race is — you already know.`);
    }
    if (p.equipmentDetails) {
      if (p.equipmentDetails.barbell?.maxWeight) parts.push(`Barbell max: ${p.equipmentDetails.barbell.maxWeight} lbs`);
      if (p.equipmentDetails.kettlebell?.weights) parts.push(`Kettlebells: ${p.equipmentDetails.kettlebell.weights} lbs`);
      if (p.equipmentDetails.dumbbells?.maxWeight) parts.push(`Dumbbells: up to ${p.equipmentDetails.dumbbells.maxWeight} lbs per hand`);
      else if (p.equipmentDetails.dumbbells?.weights) parts.push(`Dumbbells: ${p.equipmentDetails.dumbbells.weights} lbs`);
    }
  }

  if (context.today) {
    const d = new Date(context.today + 'T12:00:00');
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    parts.push(`\nTODAY: ${days[d.getDay()]}, ${context.today}`);
  }

  if (context.workout) {
    const w = context.workout;
    parts.push(`\nSELECTED WORKOUT ${w.date}: "${w.title}"`);
    if (w.blocks) {
      for (const block of w.blocks) {
        const isWarmup = /warm.?up|movement.?prep/i.test(block.name || '');
        const isCooldown = /cool.?down|stretch|mobility/i.test(block.name || '');
        const isWodBlock = block.is_amrap || /wod|circuit|amrap|emom/i.test(block.name || '');
        const exercises = block.exercises || [];
        const todoExercises = exercises.filter(ex => !ex.is_completed);
        const doneCount = exercises.length - todoExercises.length;
        // Include warmup/cooldown as a single line with block ID for context
        if (isWarmup || isCooldown) {
          parts.push(`  [BLOCK id:${block.id}] ${block.name}`);
          continue;
        }
        if (doneCount > 0) parts.push(`${block.name}: ${doneCount} done`);
        if (isWodBlock) parts.push(`  [WOD BLOCK id:${block.id}] ${block.name} ${block.time_cap || ''} — can be swapped with swapWod action`);
        // Expose block ID for main lift and accessory blocks for context
        if (!isWodBlock) {
          parts.push(`  [BLOCK id:${block.id}] ${block.name}`);
        }
        for (const ex of todoExercises) {
          const isRunEx = ex.category === 'cardio' || /^(easy_run|interval_run|tempo_run|long_run|sprint_intervals|easy_jog)$/.test(ex.exercise_id || '');
          let line = isRunEx
            ? `  ${ex.name} ${ex.reps || ex.sets || ''} (id:${ex.id})`
            : `  ${ex.name} ${ex.sets} @ ${ex.weight || 'BW'} (id:${ex.id})`;
          if (context.alternatives && context.alternatives[ex.id]) {
            const altNames = context.alternatives[ex.id].map(a => `${a.name}(${a.id})`).join(',');
            line += ` swaps:${altNames}`;
          }
          parts.push(line);
        }
      }
    }
  }

  // Week schedule — coach sees the full week to avoid bad adjacencies when swapping
  if (context.weekSchedule && context.weekSchedule.length > 0) {
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    parts.push('\nWEEK SCHEDULE:');
    for (const d of context.weekSchedule) {
      const dow = days[new Date(d.date + 'T12:00:00').getDay()];
      parts.push(`  ${dow} ${d.date}: ${d.is_rest_day ? 'REST' : d.title}`);
    }
  }

  if (context.tomorrow) {
    const t = context.tomorrow;
    let tomorrowLine = `TOMORROW DETAIL: "${t.title}"`;
    if (t.date) tomorrowLine += ` (${t.date})`;
    if (t.blocks) {
      const exNames = t.blocks.flatMap(b => (b.exercises || []).map(e => e.name)).filter(Boolean);
      if (exNames.length > 0) tomorrowLine += ` — ${exNames.slice(0, 8).join(', ')}`;
    }
    parts.push(tomorrowLine);
  }

  if (context.injuries && context.injuries.length > 0) {
    parts.push(`\nACTIVE INJURIES: ${context.injuries.map(i => `${i.body_part} (${i.severity})`).join(', ')}`);
  }

  if (context.recentPrs && context.recentPrs.length > 0) {
    parts.push(`\nRECENT PRs: ${context.recentPrs.slice(0, 5).map(pr => `${pr.exercise_name}: ${pr.best_weight} lb`).join(', ')}`);
  }

  if (context.recentActualWeights && context.recentActualWeights.length > 0) {
    parts.push('\nRECENT LOGGED WEIGHTS (last 4 weeks — what athlete actually lifted):');
    for (const r of context.recentActualWeights) {
      const name = String(r.name || r.exercise_id).replace(/_/g, ' ');
      const diff = parseFloat(r.actual_weight) - parseFloat(r.prescribed);
      const note = !isNaN(diff) && Math.abs(diff) > 5 ? (diff > 0 ? ` [+${Math.round(diff)} over prescribed]` : ` [${Math.round(diff)} under prescribed]`) : '';
      parts.push(`  ${name}: ${r.actual_weight} lb (${r.date})${note}`);
    }
  }

  // Only send detailed summaries near the selected date.
  if (context.fullPlanContext && context.fullPlanContext.length > 0) {
    // Find which plan week today falls in
    const today = context.today || new Date().toISOString().split('T')[0];
    const todayEntry = context.fullPlanContext.find(d => d.date === today);
    if (todayEntry) {
      parts.push(`\nCURRENT PLAN POSITION: Week ${todayEntry.week_number} (${todayEntry.phase} phase). Use week_number from plan data — never calculate weeks from calendar dates.`);
    }
    parts.push('\nPLAN WINDOW:');
    for (const d of context.fullPlanContext.filter(d=>Math.abs(Date.parse(d.date)-Date.parse(context.workout?.date || today)) <= 7*86400000)) {
      const status = d.is_rest_day ? 'REST' : d.is_completed ? 'DONE' : d.date === today ? 'TODAY' : d.date < today ? 'PAST, INCOMPLETE' : 'UPCOMING';
      const summary = d.summary ? ` — ${sanitizeInput(d.summary, 120)}` : '';
      parts.push(`  W${d.week_number} ${d.date} [${status}] ${d.title || ''}${summary}`);
    }
  }

  // WOD lookup — if athlete asked about a specific WOD
  if (context.mentionedWod) {
    const w = context.mentionedWod;
    parts.push(`\nWOD LOOKUP: ${w.name}`);
    if (w.description) parts.push(`  ${w.description}`);
    if (w.movements) {
      try {
        const mvts = JSON.parse(w.movements);
        parts.push(`  Movements: ${mvts.join(', ')}`);
      } catch { parts.push(`  Movements: ${w.movements}`); }
    }
    if (w.scheme) parts.push(`  Scheme: ${w.scheme}`);
    if (w.rx_weight) parts.push(`  RX Weight: ${w.rx_weight}`);
    if (w.estimated_time) parts.push(`  Est. time: ${w.estimated_time}`);
  }

  // Available WODs for swapping
  if (context.availableWods && context.availableWods.length > 0) {
    parts.push(`\nAVAILABLE WODS (for WOD swaps):`);
    for (const w of context.availableWods.slice(0, 10)) {
      const mvmts = Array.isArray(w.movements) ? w.movements.join(', ') : (w.movements || '');
      parts.push(`  ${w.id}: ${w.name} (${w.type}, ${mvmts})`);
    }
  }

  // Plan rationales — why exercises were chosen
  if (context.rationales) {
    const r = context.rationales;
    if (r.archetype) parts.push(`\nPLAN ARCHETYPE: ${r.archetype}`);
    if (r.excluded_rationale) parts.push(`EXCLUDED: ${sanitizeInput(r.excluded_rationale, 200)}`);
    try {
      const dayRationales = JSON.parse(r.rationales || '[]');
      if (dayRationales.length > 0) {
        parts.push(`EXERCISE RATIONALES: ${dayRationales.filter(Boolean).slice(0, 3).join(' | ')}`);
      }
    } catch {}
  }

  return parts.join('\n');
}
