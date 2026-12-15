// Regenerate the static local gallery. No server or remote resources needed.
const fs=require('node:fs');
const entries=require('../../src/data/exerciseSeed.js').seedExercises();
const routines=require('./routines.cjs');
const pilot={
  bench_press:['Chest','Triceps','Shoulders'],kb_swings:['Glutes','Hamstrings','Quads'],
  wall_balls:['Quads','Glutes','Shoulders'],burpees:['Quads','Glutes','Chest','Arms'],
  db_hip_thrust:['Glutes','Hamstrings']
};
const clips=entries.filter(e=>pilot[e.id]||routines[e.id]).map(e=>{
  const r=routines[e.id], tags=r?[...r.targets,...r.secondary]:pilot[e.id];
  return [e.id,e.name,e.category,tags.join(' · '),e.equipment_required.join(' ')];
}).sort((a,b)=>a[1].localeCompare(b[1]));
fs.writeFileSync('docs/demos/gallery.html',fs.readFileSync('scripts/motion/gallery.html','utf8')
  .replace('/*CLIPS*/[]',JSON.stringify(clips).replace(/</g,'\\u003c')));
