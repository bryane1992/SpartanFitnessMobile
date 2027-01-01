import {getDatabase} from '../data/database';

export function started(day) {
  return !day || day.is_completed || day.blocks.some(b=>b.amrap_rounds != null || b.wod_elapsed != null ||
    b.exercises.some(e=>e.is_completed || e.actual_reps != null || e.actual_weight != null || e.logged_sets != null || e.has_user_note || e.has_effort));
}

// Affirmation is only consent to one complete, displayed schedule exchange.
// A bare yes must never approve a batch, an inferred edit, or an old prose reply.
export const affirmative = input => /^(?:yes|yep|yup|yeah|sure|ok(?:ay)?|sounds good|go ahead|do it|let['’]?s do it|yes[, ]+do it)(?:[ ,]+(?:please|coach|charlie))?[.!]*$/i.test(input.trim());

export function singleVerifiedSwap(message) {
  const choices=message?.options?.slice(0,-2);
  if (message?.context?.requireSelection || choices?.length!==1 || choices[0].actions?.length!==1) return null;
  const action=choices[0].actions[0];
  const targets=message.context?.swapTargets;
  return action.type==='swapDay' && targets?.[action.date1]?.date===action.date1 &&
    targets?.[action.date2]?.date===action.date2 ? choices[0] : null;
}

// Only resolve an unambiguous reply to the currently displayed buttons.
// A qualifier like "but my chest is sore" needs a new recommendation.
export function resolveChoice(message, input) {
  const options=message?.options;
  if (!options?.length || !message.context) return null;
  if (affirmative(input)) return singleVerifiedSwap(message);
  if (input.includes('?')) return null;
  const text=input.toLowerCase().trim().replace(/[.,!?]+$/,'').replace(/^(?:ok(?:ay)?[ ,]+|please |charlie[ ,]+|coach[ ,]+|i don['’]?t know[ ,]+)+/,'')
    .replace(/(?:[ ,]+(?:please|coach|charlie))+$/,'').replace(/\s+/g,' ');
  const choices=options.slice(0,-2);
  if (/^(?:no|nope|keep my workout|keep full rest|keep it|no change|cancel|never mind)$/.test(text)) return options[options.length-1];
  if (/^(?:rest|rest today|full rest|full rest today|take today off|make today a rest day)$/.test(text))
    return choices.find(o=>o.actions.length===1 && o.actions[0].type==='restToday') || null;
  if (/^(?:do|choose|pick|start|go with|let['’]?s do) (?:the )?(?:active recovery|recovery workout|mobility workout)$/.test(text)) {
    const sessions=choices.filter(o=>o.actions.length===1 && o.actions[0].type==='replaceSession' &&
      message.context.program?.candidates?.some(c=>c.id===o.actions[0].candidateId && c.kind==='mobility'));
    return sessions.length===1 ? sessions[0] : null;
  }
  const number=text.match(/^(?:(?:go with|let['’]?s do|i choose|i['’]?ll take|choose|pick) )?(?:option ?|#)?([1-9]|one|two|three)$/);
  if (number) return choices[(Number(number[1]) || ['','one','two','three'].indexOf(number[1]))-1] || null;
  if (/^(?:let charlie decide|(?:you )?(?:decide|choose|pick)(?: (?:the )?best(?: option)?| (?:which|what)(?: is|['’]s) (?:the )?best(?: option)?| for me)?|your call|do (?:what|whatever) you (?:think|feel) is best|do what['’]s best|go with your recommendation|i trust you)$/.test(text)) {
    const best=choices.find(o=>o.recommended);
    // Broad resets, removals and health records always need an explicit tap.
    if (best?.actions.every(a=>['swap','swapDay','restToday','replaceSession','swapWod','swapWodOnDate','nextLoad','adjustReps'].includes(a.type))) return best;
  }
  return null;
}

export function historyText(message) {
  const labels=message.options?.slice(0,-2).map((o,i)=>(i+1)+'. '+o.label+(o.recommended?' (recommended)':''));
  // Local history answers can contain logged sets. Send only the preview and
  // labels on the next cloud turn, never the locally reconstructed log.
  // The comparison can mention a private assessment. Keep it on the phone.
  const content=message.role==='assistant' && message.diagnostic?.intent==='compare' ?
    'Compared locally. No change selected.' :
    message.role==='assistant' && message.content.startsWith('Personal records · ') ? 'Reviewed personal records locally.' :
    message.content.startsWith('Last workout · ') ? message.content.split('\n\n').slice(1).join('\n\n') || 'Reviewed workout locally.' : message.content;
  const preview=message.context?.program?.candidates?.[0];
  const moves=preview?.blocks.slice(1,-1).flatMap(b=>b.moves.map(m=>m.id.replace(/_/g,' '))).slice(0,8);
  return [content,...(labels || []),...(moves?.length?['Preview only: '+moves.join(', ')]:[])].join('\n');
}

export const injuryLanguage = input => /\b(?:pain\w*|hurt\w*|injur\w*|strain\w*|swollen|swelling|sharp|severe|tweak\w*|numb(?:ness)?|pins and needles|tingl(?:e|es|ing)|dizz(?:y|iness)|light[ -]?headed|faint(?:ed|ing)?|passed out|chest (?:pressure|tightness)|(?:chest|throat) feels tight|shortness of breath|stabbing|throbbing|torn|tore|tearing|popped|(?:giv(?:e|es|ing)|gave) way|(?:knee|ankle|hip|shoulder|elbow|back|legs?) (?:just |keeps? )?(?:gave out|giv(?:e|es|ing) out|locked up|feels? unstable)|buckl(?:ed|ing)|(?:felt|heard) (?:a |something )?pop|went pop|just popped|woozy|about to pass out|me duelen?|(?:can['’]?t|cannot|can barely) (?:breathe|walk|bear weight|put weight))\b/i.test(input);

// Bypass both the provider and pending workout options on acute symptoms.
// These are stop signals, not diagnoses. Never auto-log a medical condition.
export function urgentSymptoms(input) {
  return /\b(?:chest (?:pain|pressure|tightness|discomfort|heaviness)|(?:chest|throat) (?:just |suddenly )?(?:is|got|gets|feels?|felt|became) (?:really |very |so )?(?:tight|heavy|crushed)|(?:pressure|tightness|pain) in (?:my |the )?chest|(?:can['’]?t|cannot|can barely|struggling to) breathe|shortness of breath|passed out|about to pass out)\b/i.test(input);
}

export function soreness(input) {
  if (injuryLanguage(input) || /\b(?:not|no longer|aren['’]?t|isn['’]?t)\s+(?:sore|tired|toast(?:ed)?|cooked)\b|\btired of\b/i.test(input)) return false;
  const fatigue=/\b(?:legs?|wheels|quads?|hamstrings?|hammies|thighs?|glutes?|calves|arms?|chest|shoulders?|delts?|lats?|back|upper body|lower body|i|i['’]m)\s+(?:(?:are|am|is|were|was|feel|feels|feeling|totally|absolutely|really|still|utterly|completely|pretty|so)\s+)*(?:toast(?:ed)?|cooked|fried|shot|wrecked|exhausted|gassed|smoked|spent|wiped|dead|like (?:jelly|noodles|lead|concrete)|heavy from training)\b/i;
  return fatigue.test(input.replace(/[’']re\b/gi,' are').replace(/[\s,.-]+/g,' ')) || /\b(?:sore(?:ness)?|doms|fatigued|exhausted|spent from|(?:squats?|deadlifts?|leg day|presses|bench|pull[ -]?ups?) (?:absolutely |totally )?(?:destroyed|wrecked|cooked|wiped out) me|still feeling (?:those|the|yesterday['’]?s) (?:deadlifts?|presses|squats?|pull[ -]?ups?)|(?:don['’]?t think i['’]?ve got|i['’]?ve (?:not|barely) got|i don['’]?t have) (?:another|a) (?:leg|pull|push) day (?:left )?in me|piernas (?:están |estan )?(?:agotadas|cansadas)|running on fumes|out of gas|nothing left in the tank|aching|tired|hammered)\b/i.test(input);
}

// Bind the scope to concrete, untouched strength rows. Never use a model-supplied row ID.
export async function upcomingLoads(day,exerciseId) {
  const db=await getDatabase();
  return db.getAllAsync(
    'SELECT e.id,d.date,e.weight FROM plan_days d JOIN plan_blocks b ON b.plan_day_id=d.id '+
    'JOIN plan_exercises e ON e.plan_block_id=b.id WHERE d.plan_id=? AND d.date>? AND d.is_completed=0 AND d.is_rest_day=0 '+
    'AND e.exercise_id=? AND e.is_completed=0 AND e.actual_reps IS NULL AND e.actual_weight IS NULL '+
    "AND b.is_amrap=0 AND b.name NOT LIKE '%WARM%' AND b.name NOT LIKE '%COOL%' AND CAST(e.weight AS REAL)>0 ORDER BY d.date,e.id",
    [day.plan_id,day.date,exerciseId]);
}

export async function loadChoices(ctx,input,reply) {
  const day=ctx.workout;
  if (!day || day.date<ctx.today || /sore|pain|injur|hurt|kg\b/i.test(input)) return [];
  const rows=day.blocks.filter(b=>!b.is_amrap).flatMap(b=>b.exercises)
    .filter(e=>['barbell','dumbbell'].includes(e.category) && parseFloat(e.weight)>0);
  const named=text=>rows.filter(e=>text.toLowerCase().includes(e.name.toLowerCase()) ||
    (e.exercise_id==='bench_press' && /\bbench\b/i.test(text) && !/incline|dumbbell|\bdb\b|decline/i.test(text)));
  const names=named(input);
  const targets=names.length ? names : named(reply);
  const row=targets.length===1 ? targets[0] : !targets.length && rows.length===1 ? rows[0] : null;
  if (!row) return [];
  if (/\b(?:today only|just today|don't|don’t|do not|instead of|not|never)\b/i.test(input)) return [];
  const match=input.match(/\b(?:to|at|use|try|with)\s+(\d+(?:\.\d+)?)\b(?!\s*(?:reps?|sets?|x|minutes?))/i) ||
    input.match(/\b(\d+(?:\.\d+)?)\s*(?:lbs?|pounds?)\b/i);
  const suggestion=reply.match(/\b(?:drop|lower|reduce|adjust|set)\b[^.!?]{0,36}?\bto\s+(\d+(?:\.\d+)?)\b/i);
  const current=parseFloat(row.weight);
  const localStep=current>=50?5:2.5;
  const inferred=/\b(?:next time|upcoming|next session)\b/i.test(reply) && Number(suggestion?.[1])===current-localStep;
  const weight=Number(match?.[1] || (inferred && current-localStep));
  if (!(weight>=parseFloat(row.weight)*0.5 && weight<=parseFloat(row.weight) && weight<=(ctx.weightCaps[row.exercise_id] || 1000))) return [];
  const loads=await upcomingLoads(day,row.exercise_id);
  if (!loads.length || parseFloat(loads[0].weight)<=weight) return [];
  ctx.loadTarget={exerciseId:row.exercise_id,name:row.name,weight,loads};
  const options=[{recommended:true,action:{type:'nextLoad'}}];
  if (loads.slice(1).some(r=>parseFloat(r.weight)>weight)) options.push({action:{type:'capLoads'}});
  return options;
}
