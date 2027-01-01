// Resolve explicit settings before looking for positive keywords in free text.
export function conditioningMode(profile,archetype={}) {
  const styles=profile.workoutStyles || [profile.workoutStyle];
  const notes=(profile.additionalNotes||'').toLowerCase().replace(/[’‘]/g,"'");
  const optOut=/\b(?:no|avoid|skip|without|hate|dislike|exclude|remove|never|not|don'?t (?:want|like|include|give me|schedule|do)|do not (?:want|like|include|schedule|do))\s+(?:(?:any|more|timed|extra|the)\s+)*(?:cross[ -]?fit|wods?|conditioning)\b|\b(?:strength|traditional)(?: training)? only\b|\b(?:zero|0) wods?\b/;
  if (optOut.test(notes)) return 'off';
  if (styles.includes('custom')) return profile.wodDaysPerWeek===0 ? 'off':'custom';
  if (profile.preferenceVersion && styles.length===1 && ['traditional','bodyweight'].includes(styles[0])) return 'off';
  if (styles.length===1 && styles[0]==='crossfit' ||
      /\b(?:only (?:cross[ -]?fit|wods?)|(?:cross[ -]?fit|wods?)(?:[ -]style)?(?: workouts?)? only|wods? (?:every|each) (?:training |workout )?day)\b/.test(notes)) return 'only';
  if (archetype.archetype==='overweight_beginner') return 'off';
  if (/\b(?:no|avoid|hate|dislike|don'?t like)\s+traditional|mix of everything/.test(notes)) return 'mixed';
  if (styles.includes('hybrid') || styles.includes('crossfit')) return 'mixed';
  if (styles.includes('traditional') || styles.includes('bodyweight')) return 'off';
  return /cross[ -]?fit|hybrid|\bwods?\b/.test(notes) ? 'mixed':'default';
}

export function scheduleConditioning(days,mode,beginner,profile={}) {
  if (mode==='default') return;
  for (const day of days) day.wod=null;
  if (mode==='off') return;
  const count=mode==='only' ? days.length : mode==='custom' ? profile.wodDaysPerWeek :
    !beginner && days.length>=4 ? 2:1;
  if (!Number.isInteger(count) || count<1 || count>days.length)
    throw Error('Choose a WOD count within your weekly training days.');
  const candidates=days.filter(d=>!d.run);
  if (candidates.length<count && (mode==='custom'||mode==='only'||!candidates.length)) {
    const runs=days.filter(d=>d.run).sort((a,b)=>Number(a.run.type==='long_run')-Number(b.run.type==='long_run'));
    while (candidates.length<count && runs.length) {
      const day=runs.shift();
      day.run=null;
      candidates.push(day);
    }
  }
  const n=Math.min(count,candidates.length);
  // Spread the requested sessions across available days, preserving dedicated runs where possible.
  for(let i=0;i<n;i++){
    const day=candidates[mode==='mixed' && i===1 ? candidates.length-1 : Math.floor(i*candidates.length/n)];
    day.wod={type:i%2?'EMOM':'AMRAP',mixed:true,index:i,standalone:mode==='only'||mode==='custom'&&profile.wodOnly===true,
      exact:mode==='custom'||mode==='only'};
    day.arm_finisher=false;
    if (!day.primary_patterns?.length) day.primary_patterns=['horizontal_push','horizontal_pull'];
  }
}
// WodTimer inserts a full recovery minute after each cycle of stations.
export const bellyBurner='WOD · BELLY BURNER';
// Each movement gets a work minute and a separate recovery minute.
// Store the format on the block so it survives reloads and schedule swaps.
export const pacedWod='WOD · EASY EMOM';
// Endurance blocks share a display name. Only the benchmark rotation
// explicitly reserves a full off-minute after the last station.
export function wodRecoveryMinute(name,exercises) {
  if (name==='WOD · ENDURANCE EMOM') return exercises.some(e=>/take minute \d+ off/i.test(e.notes));
  return name!=='WOD · EMOM' && name!=='WOD · SIMPLE EMOM' && name!==pacedWod;
}
export function wodStations(name,exercises) {
  const move=e=>e.name+' · '+e.reps;
  if (name===pacedWod) return exercises.flatMap(e=>[move(e),'RECOVERY MINUTE']);
  if (name===bellyBurner || name==='WOD · EMOM' || name==='WOD · SIMPLE EMOM') return exercises.map(move);
  if (name==='WOD · ENDURANCE EMOM') return exercises.map(e=>e.name);
  return null;
}
export function coreFinisher(allowed,minutes,easy,untimed=false,upper=[]) {
  if (minutes<6) return null;
  const stations=[['dead_bug',easy?'4 total':'8 total'],['plank',easy?'10s':'20s'],['sit_ups',easy?'4':'6']]
    .filter(([id])=>allowed.has(id)).slice(0,2);
  if (stations.length!==2) return null;
  if (untimed) return {name:'CORE',type:'STRENGTH',minutes:6,moves:stations.map(([id,reps])=>({
    id,reps,sets:'2x'+reps,weight:'BW',rest:'45s',notes:null
  }))};
  const moves=upper.map(({id,reps,weight})=>{
    const target=String(Math.min(easy?3:4,Number(reps)));
    return {id,reps:target,sets:target,weight,rest:null,notes:null};
  });
  for (const [id,reps] of stations) moves.push({id,reps,sets:reps,weight:'BW',rest:null,notes:null});
  const cycle=moves.length+1;
  const rounds=Math.min(upper.length && easy?4:5,Math.floor(minutes/cycle));
  if (rounds<2) return null;
  moves[0].notes='Repeat '+rounds+' times. Start one exercise each minute in the order shown. Rest after the target. Minute '+cycle+', rest.';
  return {name:bellyBurner,type:'EMOM',timed:true,minutes:rounds*cycle,moves};
}

// Group the stations by movement. Gear must have survived the profile's menu filter.
const stations=[
  [['wall_balls',6,'Available ball'],['ball_slams',5,'Available ball'],['battle_ropes','15s'],
    ['box_step_ups',8],['jump_rope',20],['kb_swings',6,'Choose load'],['sandbag_carry','20s','Choose load']],
  [['air_squats',8],['glute_bridge',8],['box_step_ups',6],['jump_squats',5]],
  [['push_ups',5],['mountain_climbers',10],['bear_crawl','15s'],['burpees',3]],
  [['dead_bug',8],['sit_ups',6],['plank','20s'],['bird_dog',8],['russian_twists',8]],
];

export function mixedCircuit({allowed, used, week, index, minutes, reduced, beginner, standalone=false, exact=false, ability={}}) {
  const rotation=week-1+index;
  const type=beginner && !exact ? 'CIRCUIT' : beginner || reduced || rotation%2 ? 'EMOM' : 'AMRAP';
  const chosen=[];
  const order=index%2 ? [0,2,3,1] : [0,1,2,3];
  for (const group of order) {
    const options=beginner ? [
      [['standing_march','15s'],['calf_raise_bodyweight',6]],
      [['supported_squat',5],['air_squats',6],['glute_bridge',6]],
      [['wall_push_ups',5],['incline_push_ups',5],['knee_push_ups',4],['push_ups',ability.push==='few'?1:4]],
      [['dead_bug',6],['bird_dog',6],['calf_raise_bodyweight',6],['standing_march','15s']],
    ] : stations;
    const candidates=options[group].filter(([id])=>allowed.has(id) && !chosen.some(e=>e.id===id)
      && !(beginner && /jump_squats|burpees|kb_swings|ball_slams|wall_balls/.test(id)));
    const fresh=candidates.filter(([id])=>!used.has(id));
    const pool=fresh.length ? fresh : candidates;
    if (!pool.length) continue;
    const [id,reps,weight='BW']=pool[rotation%pool.length];
    chosen.push({id,weight,reps:String((reduced||beginner) && typeof reps==='number' ? Math.ceil(reps*0.6) : reps)});
    if (!standalone && chosen.length===3) break;
  }
  if (chosen.length<2) throw new Error('Not enough compatible movements for a mixed workout. Check equipment and exclusions.');
  const budget=Math.min(minutes, standalone ? (beginner ? 10 : reduced ? 15 : 30) : reduced || beginner ? 6 : 10);
  const cap=type==='EMOM' ? Math.floor(budget/chosen.length)*chosen.length : budget;
  if (!cap) throw new Error('Not enough time for the selected WOD.');
  const guide=beginner && exact ? 'One easy movement per minute in order. Rest for the remaining time. Skip a minute whenever needed.'
    : beginner ? 'Move at a comfortable pace. Rest between movements as needed.' : type==='EMOM'
    ? 'One movement each minute, in order. Rest for the remainder of the minute and repeat the sequence.'
    : 'Repeat these movements in order. Count full rounds before the timer ends.';
  return {type,cap,guide,chosen};
}

// A dedicated session has its own budget. Never pad a short session with extra lifts.
export function focusedWod(options) {
  const circuit=mixedCircuit({...options,used:new Set(),standalone:true,exact:true,minutes:options.minutes-10});
  const {type,cap,guide,chosen}=circuit;
  return {title:options.beginner ? 'PACED EMOM' : 'ENDURANCE '+type,label:'WOD · ENDURANCE '+type,
    minutes:cap,cap:cap+' min',type,guide,moves:chosen};
}
