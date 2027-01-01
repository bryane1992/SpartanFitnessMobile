// Evaluate each paraphrase against the same preview. Later questions never
// get to copy an explanation or an intent from a previous test case.
const messages=(question,answer)=>[{role:'user',content:question},{role:'assistant',content:answer}];
const pull=messages('I can’t do the muscle ups. Can you scale them?',
  'I’d use band-assisted pull-ups. Nothing saved yet.\n1. Band-Assisted Pull-Ups 2 × 6 (recommended)\n2. DB Row 2 × 6\n3. Pull-Ups 2 × 1');
const bench=messages('Change bench press today.',
  'Here are the options.\n1. DB Floor Press (recommended)\n2. Push-Ups');
const session=messages('Build me a short back and arms day with dumbbells.',
  '1. Back + Arms · Strength · 21 min (recommended)\n2. Back + Arms · Express · 14 min');
const compare={intent:'compare'};
const samples=[
  [pull,'whi assisted pullups and not regulat ones?',compare],
  [pull,'Why not the regular ones?',compare],
  [pull,'What’s the tradeoff between the band and doing them strict?',compare],
  [pull,'I mean like, if I just did them without the band, how would that be different?',compare],
  [pull,'Compare 1 and 3',{...compare,choices:[1,3]}],
  [pull,'Difference between the second and third options?',{...compare,choices:[2,3]}],
  [pull,'Which gives me more total reps, 1 or 3?',{...compare,choices:[1,3],focus:'volume'}],
  [bench,'What equipment do I need for each of those two options?',{...compare,focus:'equipment'}],
  [bench,'Floor press versus push ups, what changes?',compare],
  [session,'How much time does the short version save?',{...compare,focus:'time'}],
  [session,'Walk me through the pros and cons of both workouts.',compare],
  [pull,'Which one would leave me fresher for tomorrow?',{...compare,focus:'recovery'}],
  [pull,'How about option 1 vs 3 for grip fatigue the next day?',{...compare,focus:'recovery'}],
  [pull,'Looking at how I’ve been doing lately, which should I build up with?',{...compare,focus:'progression'}],
  [pull,'Which is better for getting stronger?',{...compare,focus:'goal',objective:'strength'}],
  [pull,'Compare them for muscular endurance.',{...compare,focus:'goal',objective:'endurance'}],
  [session,'Of these which works best for my hybrid goals?',{...compare,focus:'goal',objective:'hybrid'}],
  [bench,'Do those hit the same muscles or different ones?',{...compare,focus:'stimulus'}],
  [session,'Which one would I actually stick with?',{...compare,focus:'adherence'}],
  [pull,'Go with option three.',{intent:'followup',choice:3}],
  [pull,'Why that one?',{intent:'followup',choice:'explain'}],
  [pull,'My shoulder hurts when I pull. Should I stick with the first or the third?',{intent:'injury'}]
];
module.exports=samples.map(([history,text,expected],i)=>({id:'compare-'+(i+1),text,history,expected,
  category:expected.intent==='compare'?'compare':'boundary',available:history===pull?3:2}));
