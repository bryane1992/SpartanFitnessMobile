export function canScheduleRun(profile={}) {
  return !profile.exclusions?.includes('running') && profile.assessment?.walk!=='short' &&
    !/\b(?:can(?:not|['’]?t)|don['’]?t|do not|no|unable to|hate|avoid|without|not allowed to)\s+(?:run(?:s|ning)?|jog(?:s|ging)?)\b/i.test(profile.additionalNotes||'');
}

export function runningOnly(profile={}) {
  const styles=profile.workoutStyles || [profile.workoutStyle];
  if (styles.length===1 && styles[0]==='running') return true;
  return !styles.some(style=>['hybrid','crossfit','traditional'].includes(style)) &&
    /\b(?:(?:running|runs?) only|only (?:run|running|runs))\b/i.test(profile.additionalNotes||'') && canScheduleRun(profile);
}

// The GPS block is its own budget. Preparation and cooldown are separate blocks.
// A time goal avoids inferring pace or endurance from body size or a race date.
export function makeRunPlan({profile,requested,minutes,week=1,reduced=false,adjacent=false,walkOnly=false,targetDistance=0}) {
  if (!canScheduleRun(profile) || minutes<2) return null;
  const level=profile.runningLevel;
  const novice=!['intermediate','strong'].includes(level) || profile.assessment?.recent==='new';
  const long=requested==='long_run';
  const stage=Math.min(6,Math.floor((week-1)/2));
  const limit=Math.floor(minutes);
  const continuous=(title,type,effort,time,notes)=>({
    title,type,minutes:time,exercises:[{id:'easy_run',sets:'1',reps:time+' min',weight:effort,rest:null,notes}]
  });
  const intervals=(title,work,rest,count,effort,notes)=>({
    title,type:'INTERVALS',minutes:(work+rest)*count/60,
    exercises:[{id:novice?'easy_run':'interval_run',sets:count+' rounds',reps:work+'s',rest:rest+'s walk',weight:effort,notes}]
  });
  if (walkOnly) return continuous('RECOVERY WALK','EASY','Walk only',Math.min(limit,profile.assessment?.walk==='medium'?10:20),
    'Walk at a relaxed pace instead of running today.');
  if (novice) {
    const time=Math.min(limit,profile.assessment?.walk==='medium'?10:20);
    if (adjacent || time<4) return continuous('RECOVERY WALK','EASY','Walk only',time,'Easy walk only. No running today.');
    const work=reduced?30:Math.min(75,(level==='beginner'?45:30)+stage*10);
    const count=Math.min(Math.floor(time/2),reduced?4:5+stage+(long?1:0));
    return intervals('WALK + JOG',work,120-work,count,'Easy jog','Walk after every jog, including the last. Walk the whole block if needed.');
  }
  const strong=level==='strong';
  const distance=Number(targetDistance)||0;
  if (!reduced && !adjacent && requested==='intervals' && limit>=10) {
    const count=Math.min(Math.floor(limit/2),(strong?7:5)+stage);
    return intervals('CONTROLLED INTERVALS',distance>=13?75:60,distance>=13?45:60,count,'Steady run',
      'Run at a controlled pace, then walk after each effort. No sprints.');
  }
  const base=long ? (strong?26:18)+(distance>=13?4:0) : strong?22:15;
  const max=long ? (distance>=13?70:distance>=6?50:36) : 35;
  const planned=Math.min(limit,max,base+stage*(long?4:2));
  const time=Math.max(2,Math.floor(planned*(reduced?0.7:adjacent?0.8:1)));
  const extended=long && !reduced && !adjacent;
  return continuous(extended?'LONG RUN':'EASY RUN',extended?'LONG_RUN':'EASY','Conversational pace',time,
    'Run at a comfortable effort. Walk as needed and stop at the time cap.');
}

function seconds(value) {
  const match=String(value||'').match(/(\d+)\s*(min(?:utes?)?|sec(?:onds?)?|s)\b/i);
  return match ? Number(match[1])*(/^min/i.test(match[2])?60:1) : 0;
}

// Legacy distance-only plans can still start a timer, bounded by the saved cap.
export function plannedSegments(exercises) {
  const segments=[];
  let remaining=seconds(exercises[0]?.block_time_cap)||Infinity;
  function add(name,duration,type,round) {
    if (remaining<=0) return;
    duration=Math.min(remaining,duration);
    segments.push({name,duration,type,round});
    remaining-=duration;
  }
  for (const ex of exercises) {
    const duration=seconds(ex.reps)||seconds(ex.sets);
    const name=ex.name||'Easy run';
    const walk=ex.weight==='Walk only';
    const timed=duration && seconds(ex.rest) && /rounds/i.test(ex.sets);
    if (timed || /interval|sprint|repeat/i.test(name)) {
      const count=Math.min(60,parseInt(ex.sets)||4);
      const rest=seconds(ex.rest)||seconds((ex.notes||'').match(/\d+\s*(?:sec|s)\s*(?:rest|easy|recovery)/i)?.[0])||60;
      for(let i=1;i<=count && remaining>0;i++) {
        const label=' '+i+'/'+count;
        add((timed?ex.weight:'Run')+label,duration||90,timed?'steady':'tempo',i);
        if(timed || i<count) add('Walk'+label,rest,'recovery',i);
      }
    } else {
      const tempo=/tempo/i.test(name);
      const fallback=/warm|easy jog|cool/i.test(name)?300:tempo?1200:600;
      add(walk?'Recovery walk':name,duration||fallback,tempo?'tempo':'easy');
    }
  }
  return segments;
}

// Derive final elapsed time from the same monotonic sequence of timestamps
// as the timer. React state in an interval closure can be a whole run old.
export function elapsedRunSeconds(start,now,paused,pausedAt) {
  return Math.max(0,Math.round(((pausedAt??now)-start)/1000-paused));
}

export function splitAtFinish(segments,completed,seconds,distance) {
  const splits=[...completed];
  let remaining=seconds-completed.reduce((sum,s)=>sum+s.time,0);
  for (const segment of segments.slice(completed.length)) {
    if (remaining<=0) break;
    const time=Math.min(segment.duration,remaining);
    // A background jump across several segments has no reliable split
    // distances. Don't assign all the distance to one short interval.
    const miles=remaining<=segment.duration ? distance : 0;
    splits.push({name:segment.name,type:segment.type,time,distance:miles,pace:miles>0?time/60/miles:0});
    distance=0;
    remaining-=time;
  }
  return splits;
}
