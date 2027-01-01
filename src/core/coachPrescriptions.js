// The coach may identify a target row. Magnitudes must come from a user request
// or the local adjustment rule. Never turn a model's arbitrary number into a load.
export function prescribeEdits(reply,ctx,input,directionHint=0) {
  const rows=ctx.workout?.blocks?.flatMap(b=>b.exercises || []) || [];
  const lower=/too heavy|too hard|lighter|reduce|lower|easier|decrease|missed|couldn['’]?t/i.test(input);
  const higher=/too easy|too light|heavier|harder|increase/i.test(input);
  const supplied=input.match(/\b(?:to|at|use|try|with)\s+(\d+(?:\.\d+)?)\s*(?:lbs?|pounds?)?\b(?!\s*(?:kg|reps?|sets?|x|minutes?))/i)
    || input.match(/\b(\d+(?:\.\d+)?)\s*(?:lbs?|pounds?)\b/i);
  const refused=/\b(?:no change|do not|don't|don’t|never|kg|isn['’]?t|wasn['’]?t|not (?:too|that|very|really))\b/i.test(input);
  const adjust=a=>{
    if (!a || typeof a.type!=='string') return null;
    if (!['adjustWeight','adjustReps','resetExerciseWeights'].includes(a.type)) return a;
    if (refused) return null;
    if (a.type==='resetExerciseWeights') {
      if (!supplied || !/\b(?:reset|rebase)\b/i.test(input)) return null;
      return {type:a.type,exerciseId:a.exerciseId,baseWeight:Number(supplied[1])};
    }
    const row=rows.find(r=>r.id===Number(a.planExerciseId));
    if (!row) return null;
    const target={type:a.type,planExerciseId:row.id};
    const direction=directionHint || (lower===higher?0:lower?-1:1);
    if (direction>0 && (lower || /\b(?:failed|missed|unable|couldn['’]?t|can['’]?t|cannot|barely (?:got|managed))\b/i.test(input))) return null;
    if (a.type==='adjustWeight') {
      const weight=parseFloat(row.weight);
      const step=weight>=50 ? 5 : 2.5;
      const newWeight=supplied ? Number(supplied[1]) : weight+direction*step;
      if (direction && (newWeight-weight)*direction<0) return null;
      return weight>0 && newWeight!==weight ? {...target,newWeight} : null;
    }
    const count=input.match(/\b(\d+)\s*(?:reps?|repetitions?)\b/i);
    const sets=input.match(/\b(\d+)\s*sets?\b/i);
    const newSets=Number(sets?.[1] || parseInt(row.sets));
    const newReps=Number(count?.[1] || Number(row.reps)+(sets?0:direction));
    if (direction && (newReps-Number(row.reps))*direction<0) return null;
    return newReps!==Number(row.reps) || newSets!==parseInt(row.sets) ? {...target,newSets,newReps} : null;
  };
  // Keep batches atomic. An invalid member must invalidate its siblings.
  function batch(actions) {
    if (!Array.isArray(actions)) return [];
    const revised=actions.map(adjust);
    return revised.every(Boolean)?revised:[];
  }
  const actions=batch(reply.actions);
  const options=(Array.isArray(reply.options)?reply.options:[]).flatMap(o=>{
    const group=batch(o?.actions || [o?.action]);
    return group.length?[{recommended:!!o.recommended,actions:group}]:[];
  });
  if (!actions.length && !options.length && (reply.actions?.length || reply.options?.length))
    return {message:'I need a specific exercise and change before I can update it. Nothing changed.',actions:[],options:[],local:true};
  return {...reply,actions,options};
}
