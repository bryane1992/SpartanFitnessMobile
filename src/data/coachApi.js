// GritOS AI Coach API Client
// Routes through Supabase Edge Function (API key stays server-side)

import Constants from 'expo-constants';
import { getAuthToken } from './supabase';
import { COACH_MODEL, COACH_PLANNER, GOAL_PROMPT, CONSENT_VERSION, byteLength, MAX_BYTES } from '../../supabase/functions/_shared/aiPolicy';
import { requestAI } from './aiConsent';
import { parseIntent } from '../core/coachIntent';

const SUPABASE_URL = Constants.expoConfig?.extra?.supabaseUrl || 'https://nyvanilszqnjdwmxnybd.supabase.co';
const PROXY_URL = `${SUPABASE_URL}/functions/v1/claude-proxy-v2`;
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
  if (recent.at(-1)?.role!=='user' || messages.at(-1)?.content?.length>1500) return null;
  // The model sees an incomplete calendar and equipment inventory. Make the
  // boundary between an omitted constraint and an explicit limit unambiguous.
  const header=buildContextInner(context)+
    '\nReply with one JSON object. Omit all unspecified fields. No nulls. Symptoms take precedence.'+
    '\nSession fields ONLY: intent, kind, minutes, gear, easy, focus, noLegs, noUpper, targets, approaches. No date or target. Never invent targets or minutes.'+
    '\nExamples: {"intent":"session","kind":"any","gear":[]} for a new bodyweight routine. {"intent":"session","kind":"strength","gear":["dumbbells"]} for dumbbells only.'+
    '\nExchanges use swap_days. Today counts if included in the next two training days. Resolve relative day names from the calendar. Omit target for open-ended trades.'+
    '\nUse {"intent":"followup","choice":2} for a reference to the second displayed option, never reconstruct the workout. Do not infer a rest preference from fatigue.'+
    '\nPain in any language, numbness, tingling, loss of function or sudden injury use {"intent":"injury"}. Reserve symptoms clarification for genuinely ambiguous descriptions.'+
    '\nFor a clearly named lift, load too high means lighter, not fewer reps. Use both explicit dates in swap questions even if a workout nickname sounds wrong. Do not infer a different date from a nickname.';
  while (recent.length) {
    const first=recent.find(m=>m.role==='user');
    if (!first) return null;
    const body={task:'coach',model:COACH_MODEL,max_tokens:450,temperature:0,system:GOAL_PROMPT,
      messages:recent.map(m=>m===first?{...m,content:header+'\n\nUser says: '+m.content}:m)};
    if (byteLength(body)<=MAX_BYTES) return body;
    recent.shift();
  }
  return null;
}

export async function requestCoachIntent(messages,context,tier='free',onFallback) {
  const fallback=code=>{onFallback?.(code);return null;};
  const body=intentPayload(messages,context,tier);
  if (!body) return fallback('invalid_request');
  if (tier==='free' || !await requestAI()) return fallback('local_only');
  const token=await getAuthToken();
  if (!token) throw new Error('Not authenticated — please sign in');
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),TIMEOUT);
  try {
    const response=await fetch(PROXY_URL,{
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+token,'x-gritos-coach':COACH_PLANNER},
      body:JSON.stringify({task:body.task,messages:body.messages,consentVersion:CONSENT_VERSION}),
      signal:controller.signal
    });
    if (!response.ok) {
      // An upstream provider outage is distinct from an expired athlete session.
      const detail=await response.json().catch(()=>null);
      if (response.status>=500 || /^Claude API error:/.test(detail?.error)) return fallback('provider');
      throw new Error('Coach API '+response.status);
    }
    const result=await response.json().catch(()=>null);
    if (!result) return fallback('invalid_response');
    if (result.stop_reason==='max_tokens') return fallback('truncated');
    const intent=parseIntent(result.content?.[0]?.text,context.workout?.date);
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

  const gear=context.profile?.equipment;
  if (Array.isArray(gear)) parts.push('Equipment: '+gear.slice(0,30).join(', ').slice(0,350));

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
        const todoExercises = exercises.filter(ex => !ex.is_completed && ex.actual_reps!=='SKIP');
        const doneCount = exercises.filter(ex=>ex.is_completed && ex.actual_reps!=='SKIP').length;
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
          if (ex.logged_sets || ex.actual_reps!=null || ex.actual_weight!=null || ex.has_user_note || ex.has_effort)
            line+=' [started, preserve logged work]';
          else {
            const ids=context.alternatives?.[ex.id]?.map(e=>e.id).filter(id=>/^[a-z0-9_]{1,50}$/.test(id)).slice(0,8);
            if (ids?.length) line+=' alternatives: '+ids.join(',');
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

  for (const w of context.availableWods?.slice(0,10) || []) parts.push('WOD '+w.id+' '+w.name);
  return parts.join('\n').slice(0,3600);
}
