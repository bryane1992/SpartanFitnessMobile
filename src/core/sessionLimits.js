// Only the user's words and validated, date-scoped constraints enter here.
// A temporary equipment list can narrow the saved profile, never add gear.
const equipment=[
  ['dumbbells',/\b(?:dumbbells?|dbs?)\b/i],
  ['bench',/\bbench(?:es)?\b/i],
  ['squat_rack',/\b(?:squat |power )?racks?\b/i],
  ['barbell',/\bbarbells?\b/i],
  ['kettlebell',/\b(?:kettlebells?|kbs?)\b/i],
  ['machines',/\bmachines?\b/i],
  ['cables',/\bcables?\b/i],
  ['bands',/\b(?:resistance )?bands?\b/i],
  ['pull_up_bar',/\bpull[ -]?up bars?\b/i],
  ['rings',/\brings\b/i]
];

export function sessionLimits(text,profile,prior={}) {
  let gear=prior.bodyweight ? [] : prior.gear;
  const denied=new Set(prior.omit || []);
  const full=/\b(?:full gym|all (?:my |the )?(?:equipment|gear)) (?:again|available)|\bback (?:in|at) (?:my |the )?gym\b/i.test(text);
  if (full) gear=undefined;
  const blocked=new Set(),only=new Set();
  let bodyweight=false;
  for (const clause of text.split(/[.!?;]|\bbut\b|,(?=\s*(?:just|only|no|without)\b)/i)) {
    if (/\b(?:body[ -]?weight[ -]only|(?:just|only) (?:my )?(?:own )?body[ -]?weight|no (?:equipment|gear)|without (?:any )?(?:equipment|weights))\b/i.test(clause)) bodyweight=true;
    for (const [,move] of clause.matchAll(/\b(?:avoid|skip|no|without|exclude|leave out|don['’]?t want|do not want)\s+(?:any |the )?(squats?|jump(?:s|ing)?|lunges?)\b/gi))
      denied.add(move.toLowerCase().replace(/(?:s|ing)$/,''));
    for (const [id,pattern] of equipment) {
      const match=pattern.exec(clause);
      if (!match) continue;
      const before=clause.slice(0,match.index),after=clause.slice(match.index+match[0].length);
      if (/\b(?:no|without|avoid|skip|lost|took|can['’]?t use|no access to) (?:any |the |my |a )?$/i.test(before) ||
          /^\s*(?:is |are |was |were |got )?(?:packed|busy|taken|gone|occupied|unavailable|broken|in use|not available)\b/i.test(after)) blocked.add(id);
      else if (/\b(?:only|just)(?: use| have| got| using| with)? (?!\d)|\b(?:limited|stick) to\b|\bonly\b(?:\s+today)?\s*$/i.test(
        clause.replace(/\b(?:only|just)(?: have| got)? \d+ ?(?:m|mins?|minutes?)\b/gi,'')) &&
        !/\b(?:swap|replace|switch)\b/i.test(clause)) only.add(id);
    }
  }
  if (only.size) gear=[...only];
  if (blocked.size) gear=(gear || profile?.equipment || []).filter(id=>!blocked.has(id));
  if (bodyweight) gear=[];
  return {changed:full || !!(blocked.size || only.size || bodyweight || denied.size!==(prior.omit?.length || 0)),
    blocked,limits:{...(gear?.length?{gear}:gear?{bodyweight:true}:{}),...(denied.size?{omit:[...denied]}:{})}};
}

// A local path for plain-language focus requests when the interpreter is offline.
// Avoid treating a story about a lift or "I'm back" as a new session.
export function strengthTargets(text) {
  if (/\b(?:without|avoid|exclude|skip|no|not|swap|replace|yesterday|injury|pain|sore|wod|mobility|recover\w*|stretch\w*|conditioning|run|hybrid|finisher|why|how)\b/i.test(text)) return;
  const clean=text.toLowerCase().replace(/\babs?\b/g,'core');
  const pair=/\b(chest|arms|back|shoulders|legs|glutes|core)(?:\s*(?:and|&|\+|,)\s*(?:my )?(?:chest|arms|back|shoulders|legs|glutes|core)\b){1,2}/.exec(clean);
  if (!pair || !/\b(?:today|focus|workout|session|train|do|want|give|build|hit|minutes?|mins?|please|instead)\b/i.test(clean)) return;
  const targets=[...new Set(pair[0].match(/\b(?:chest|arms|back|shoulders|legs|glutes|core)\b/g))];
  if (targets.length>1) return targets;
}

export function trainingFocus(text) {
  if (/\b(?:no|without|skip|avoid|exclude|not|don['’]?t|do not) (?:my |the )?(?:chest|arms?|legs?|back)\b/i.test(text)) return;
  const words=text.toLowerCase().replace(/\s*(?:&|\+|,|\band\b)\s*/g,' and ');
  if (/\b(?:legs? and (?:my )?back|back and (?:my )?legs?)\b/.test(words)) return 'legs-back';
  if (/\b(?:chest and (?:my )?arms?|arms? and (?:my )?chest)\b/.test(words)) return 'chest-arms';
}

export function previewEdit(text,program) {
  if (!/\b(?:change|swap|replace|another|something else|different|switch)\b/i.test(text)) return;
  const which=/\b(first|second|third|last|1st|2nd|3rd) (?:one|exercise|move(?:ment)?|lift)\b/i.exec(text)?.[1]?.toLowerCase();
  if (!which) return;
  const candidate=program?.candidates[0];
  const moves=candidate?.blocks.find(b=>b.name==='STRENGTH')?.moves;
  const index={first:0,'1st':0,second:1,'2nd':1,third:2,'3rd':2,last:moves?.length-1}[which];
  if (!moves?.[index]) return {unavailable:true};
  return {template:candidate.id,index,ids:moves.map(m=>m.id)};
}
