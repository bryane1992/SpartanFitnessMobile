import {trainingCatalog as catalog} from './trainingCatalog';
import {getAthleteProfile} from './sessionEngine';

// The same pool feeds manual swaps, Charlie's previews, and the final write.
// Do not substitute timed stations or unrelated exercises sharing a muscle tag.
export function replacementPool(profile,request={}) {
  const {allowed}=getAthleteProfile(profile || {},request);
  return [...allowed].map(id=>catalog[id]).filter(e=>e && e.eligibleBlocks.includes('accessory') &&
    !['cardio','carry','core','unknown','mobility'].includes(e.pattern) &&
    !/^(monkey_bars|sled_|rope_climb)/.test(e.id));
}

export function replacements(id,pool,used=[]) {
  const from=catalog[id];
  if (!from?.eligibleBlocks.includes('accessory')) return [];
  const priority=e=>Number(e.category===from.category)*2+Number(e.progressionModel===from.progressionModel);
  return pool.filter(e=>e.id!==id && e.pattern===from.pattern && !used.includes(e.id) &&
      (!from.eligibleBlocks.includes('strength') || e.eligibleBlocks.includes('strength')))
    .sort((a,b)=>priority(b)-priority(a) || a.equipment_required.length-b.equipment_required.length ||
      a.id.localeCompare(b.id));
}
