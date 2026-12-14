// A plan date is a local calendar day, never an instant.
export function localDay(now = new Date()) {
  return [now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
}

export function addDays(day, count) {
  const date = new Date(day + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0,10);
}

export const weekday = day => (new Date(day+'T12:00:00Z').getUTCDay()+6)%7;
export const prettyDay = day => new Date(day+'T12:00:00').toLocaleDateString('en-US',
  {weekday:'short',month:'short',day:'numeric',year:'numeric'});

export function validateStart(day, race) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) ||
      addDays(day,0)!==day || day<localDay()) throw new Error('Select today or a future start date.');
  if (race!=null && (!Number.isFinite(Date.parse(race)) || addDays(race,0)!==race ||
      race<addDays(day,28) || race>addDays(day,364))) {
    throw new Error('Choose a race 4 to 52 weeks after your start date.');
  }
  return day;
}

// When starting on a usual day off, exchange it with the next session once.
// All subsequent weeks retain the athlete's preferred weekdays.
export function weekSlots(start, trainingDays, firstWeek) {
  const slots=Array.from({length:7},(_,i)=>trainingDays.indexOf((weekday(start)+i)%7));
  if (firstWeek && slots[0]===-1) {
    const next=slots.findIndex(index=>index!==-1);
    if (next>0) [slots[0],slots[next]]=[slots[next],slots[0]];
  }
  return slots;
}
