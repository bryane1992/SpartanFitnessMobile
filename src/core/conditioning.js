// An explicit style is a scheduling constraint, even if the AI returns no WOD IDs.
export function conditioningMode(profile, archetype) {
  const styles = (profile.workoutStyles || [profile.workoutStyle]).join(' ').toLowerCase();
  const notes = (profile.additionalNotes || '').toLowerCase();
  if (/\b(no|avoid|skip|without|hate|dislike|don['’]?t like)\s+(?:any )?(cross[ -]?fit|wods?|conditioning)\b/.test(notes)) return 'off';
  if (archetype.archetype === 'overweight_beginner') return 'off';
  if (/cross[ -]?fit|hybrid|\bwods?\b/.test(styles+' '+notes) ||
      /(?:no|avoid|hate|dislike|don['’]?t like)\s+traditional|mix of everything/.test(notes)) return 'mixed';
  return /traditional/.test(styles) ? 'off' : 'default';
}

export function scheduleConditioning(days, mode, beginner) {
  if (mode === 'default') return;
  for (const day of days) day.wod = null;
  if (mode === 'off') return;

  let available=days.filter(d=>!d.run);
  if (!available.length) {
    const day=days.find(d=>d.run.type!=='long_run') || days[0];
    day.run=null;
    available=[day];
  }
  const targets=[available[0]];
  if (!beginner && days.length>=4 && available.length>=2) targets.push(available[available.length-1]);
  for (const [index,day] of targets.entries()) {
    day.wod={type:index===0?'AMRAP':'EMOM',mixed:true,index};
    day.arm_finisher=false;
    if (!day.primary_patterns?.length) day.primary_patterns=['horizontal_push','horizontal_pull'];
  }
}

// Group the stations by movement. Gear must have survived the profile's menu filter.
const stations=[
  [['wall_balls',6,'Available ball'],['ball_slams',5,'Available ball'],['battle_ropes','15s'],
    ['box_step_ups',8],['jump_rope',20],['kb_swings',6,'Choose load'],['sandbag_carry','20s','Choose load']],
  [['air_squats',8],['glute_bridge',8],['box_step_ups',6],['jump_squats',5]],
  [['push_ups',5],['mountain_climbers',10],['bear_crawl','15s'],['burpees',3]],
  [['dead_bug',8],['sit_ups',6],['plank','20s'],['bird_dog',8],['russian_twists',8]],
];

export function mixedCircuit({allowed, used, week, index, minutes, reduced, beginner, standalone=false}) {
  const rotation=week-1+index;
  const type=beginner ? 'CIRCUIT' : rotation%2 ? 'EMOM' : 'AMRAP';
  const chosen=[];
  const order=index%2 ? [0,2,3,1] : [0,1,2,3];
  for (const group of order) {
    const candidates=stations[group].filter(([id])=>allowed.has(id) && !chosen.some(e=>e.id===id)
      && !(beginner && /jump_squats|burpees|kb_swings|ball_slams|wall_balls/.test(id)));
    const fresh=candidates.filter(([id])=>!used.has(id));
    const pool=fresh.length ? fresh : candidates;
    if (!pool.length) continue;
    const [id,reps,weight='BW']=pool[rotation%pool.length];
    chosen.push({id,weight,reps:String((reduced||beginner) && typeof reps==='number' ? Math.ceil(reps*0.6) : reps)});
    if (!standalone && chosen.length===3) break;
  }
  if (chosen.length<2) throw new Error('Not enough compatible movements for a mixed workout. Check equipment and exclusions.');
  const budget=Math.min(minutes, reduced || beginner ? 6 : 10);
  const cap=type==='EMOM' ? Math.floor(budget/chosen.length)*chosen.length : budget;
  const guide=beginner ? 'Move at a comfortable pace. Rest between movements as needed.' : type==='EMOM'
    ? 'One movement each minute, in order. Rest for the remainder of the minute and repeat the sequence.'
    : 'Repeat these movements in order. Count full rounds before the timer ends.';
  return {type,cap,guide,chosen};
}
