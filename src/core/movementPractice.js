// These two standing exercises are normally preparation. Keep them out of
// compound and accessory pools even when the strength menu is very small.
const drills=['band_pull_apart','tibialis_raise'];
export const practiceName='MOVEMENT PRACTICE';
export function isPracticeDrill(block,id) {
  return block.name===practiceName && block.type==='PRACTICE' && drills.includes(id);
}

export function movementPractice({menu,allowed,ability,session,week,reduced,minutes}) {
  if (!ability.restricted || minutes<4 || !allowed.has('calf_raise_bodyweight') ||
      menu.some(e=>e.id!=='standing_march' && e.id!=='calf_raise_bodyweight')) return null;
  // The pull-up question measures unassisted pull-ups. A standing band
  // pull-apart uses neither a pull-up bar nor an overhead or pressing action.
  const available=drills.filter(id=>allowed.has(id));
  if (!available.length) return null;
  const ids=session%2===0 ? available : ['calf_raise_bodyweight'];
  const sets=reduced || week<=2 ? 1 : 2;
  return {
    title:ids.includes('band_pull_apart')?'BAND PRACTICE':'STANDING PRACTICE',
    minutes:Math.min(minutes,ids.length*3+1),
    moves:ids.map((id,i)=>({
      id,sets:sets+'x6',reps:'6',weight:id==='band_pull_apart'?'Band':'BW',rest:'45-60s',
      notes:i?null:'Your movement choices and equipment leave a small set of exercises. Keep this practice short, move at a comfortable pace and rest as needed.',
    })),
  };
}
