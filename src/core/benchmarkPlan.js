import { mixedCircuit } from './conditioning';

// Exact ordered prescriptions. Fail closed if a catalog entry or movement mapping changes.
const standards={
  cindy:{minutes:20,scheme:'AMRAP 20',moves:'pull_ups:5,push_ups:10,air_squats:15'},
  helen:{minutes:20,scheme:'3 rounds',moves:'easy_run:400m,kb_swings:21,pull_ups:12'},
  annie:{minutes:15,scheme:'50-40-30-20-10',moves:'double_unders:50-40-30-20-10,sit_ups:50-40-30-20-10'},
  karen:{minutes:20,scheme:'150 reps',moves:'wall_balls:150'},
};
export function getBenchmarks({profile,catalog,menu,allowed,runs,build,minutes}) {
  if (!['intermediate','advanced','elite'].includes(profile.experience)) return [];
  const equipment=new Set(profile.equipment || []);
  const result=[];
  for (const [id,standard] of Object.entries(standards)) {
    const w=catalog[id];
    if (!w || !menu.some(m=>m.id===id) || w.scheme!==standard.scheme || standard.minutes>minutes-10 ||
        w.type!==(id==='cindy'?'AMRAP':'FOR TIME') || w.equipment.some(e=>!equipment.has(e))) continue;
    if (id==='helen' && (!runs || !equipment.has('outdoor'))) continue;
    if (id==='karen' && profile.experience==='intermediate') continue;
    const moves=build(w,profile.equipmentDetails,profile.workingWeights,profile.experience);
    if (moves.map(e=>e.id+':'+e.reps).join(',')!==standard.moves ||
        moves.some(e=>!allowed.has(e.id) || /substitute|lighter/i.test(e.weight))) continue;
    const name=w.name.toUpperCase();
    const scaled=id==='helen'||id==='karen';
    const guide=id==='cindy' ? 'Repeat in order for 20 minutes. Record full rounds and extra reps.' :
      id==='helen' ? 'Three rounds for time. Use the same kettlebell and swing height on the retest.' :
      id==='annie' ? 'Complete both movements at each step of the ladder. Record total time.' :
      'Complete 150 wall balls for time. Match the ball weight and target height on the retest.';
    result.push({id,name,scaled,guide,moves,minutes:standard.minutes,type:w.type,
      cap:id==='cindy'?'20 min':standard.scheme+' · '+standard.minutes+' min cap'});
  }
  return result;
}

export function standaloneWod({week,totalWeeks,minutes,experience,allowed,benchmarks,offset}) {
  if (minutes<30 || !['intermediate','advanced','elite'].includes(experience)) return null;
  const short=totalWeeks<=8;
  const first=short ? [1,Math.max(3,totalWeeks-1)] : [2,9];
  const second=short ? (totalWeeks>=8?[3,6]:[]) : [5,11];
  const index=first.includes(week)?0:second.includes(week)?1:-1;
  if (index>=0 && benchmarks[index]) {
    const b=benchmarks[index];
    const retest=week===(index?second:first)[1];
    return {...b,title:'BENCHMARK',label:(retest?'RETEST':'BENCHMARK')+' · '+b.name+(b.scaled?' · SCALED':'')};
  }
  if (!(short?[2,5]:[3,7,10,14]).includes(week)) return null;
  // Full training day. Keep five minutes on either side and one recovery minute each cycle.
  const limit={intermediate:30,advanced:45,elite:60}[experience];
  const budget=Math.min(limit,minutes-10);
  const {chosen}=mixedCircuit({allowed,used:new Set(),week:week+offset,index:1,minutes:budget,standalone:true});
  const cycle=chosen.length+1;
  const cap=Math.floor(budget/cycle)*cycle;
  return {title:'WOD ONLY',label:'WOD · ENDURANCE EMOM',type:'EMOM',minutes:cap,cap:cap+' min',moves:chosen,
    guide:'One station per minute. Rest for the rest of each minute and take minute '+cycle+' off. Repeat '+(cap/cycle)+' times at a sustainable pace.'};
}

export function wodMinutes(cap) {
  return Number(String(cap||'').match(/(\d+)\s*min\b/i)?.[1]) || 0;
}

// A date swap moves the whole session. A WOD replacement has to fit around the other blocks.
export function catalogSlot(wod,blocks,replaceId,sessionMinutes) {
  const others=blocks.filter(b=>b.id!==replaceId);
  const available=Number(sessionMinutes||60)-others.reduce((sum,b)=>sum+wodMinutes(b.time_cap),0);
  const times=String(wod.time_cap||wod.estimated_time||'').match(/\d+/g);
  if (!times || !/^(AMRAP|EMOM|FOR TIME)$/i.test(wod.type)) return null;
  const minutes=Math.max(...times.map(Number));
  if (!minutes || minutes>available) return null;
  if (/for time/i.test(wod.type)) return (wod.scheme?wod.scheme+' · ':'')+minutes+' min cap';
  return minutes+' min';
}
