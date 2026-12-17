// Score only consecutive calendar days, including a Sunday to Monday boundary.
// Prefer the original split whenever an alternative does not improve recovery.
function groups(day) {
  const set=new Set();
  for (const p of day.primary_patterns || []) {
    if (/squat|hinge|olympic|plyometric/.test(p)) set.add('lower');
    if (/push|elbow_extension/.test(p)) set.add('push');
    if (/pull|elbow_flexion/.test(p)) set.add('pull');
  }
  if (day.run) set.add('lower');
  return set;
}

export function orderForRecovery(days,weekdays,avoidLower=-1) {
  if (days.length<2 || days.length>7 || weekdays.length!==days.length) return days;
  const demands=days.map(groups);
  const edges=weekdays.map(d=>weekdays.indexOf((d+1)%7));
  const overlaps=demands.map(a=>demands.map(b=>[...a].reduce((n,g)=>n+Number(b.has(g)),0)));
  let best=days.map((_,i)=>i);
  function score(order) {
    let cost=0;
    for (let i=0;i<order.length;i++) {
      const source=order[i],next=edges[i];
      if (weekdays[i]===avoidLower && demands[source].has('lower')) cost+=10000;
      if (next>=0) cost+=overlaps[source][order[next]]*100;
      if (i!==source) cost++;
    }
    return cost;
  }
  let minimum=score(best);
  function search(order,used) {
    if (order.length===days.length) {
      const cost=score(order);
      if (cost<minimum) { minimum=cost; best=order.slice(); }
      return;
    }
    for (let i=0;i<days.length;i++) if (!(used & (1<<i))) {
      order.push(i);
      search(order,used | (1<<i));
      order.pop();
    }
  }
  if (minimum>0) search([],0);
  return best.map(i=>days[i]);
}
