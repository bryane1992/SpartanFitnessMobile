// Synthetic only. Labels are reviewed expectations, never model-generated.
// The 100 base examples each run in 10 different conversational forms.
const today='2026-12-15',tomorrow='2026-12-16';
const context={today,workout:{date:today,title:'QUAD DESTROYER',blocks:[{name:'MAIN LIFTS',id:1,exercises:[
  {id:101,name:'Back Squat',exercise_id:'back_squat',sets:'3x8',weight:'135 lb'},
  {id:102,name:'Bench Press',exercise_id:'bench_press',sets:'3x10',weight:'130 lb'}
]}]},profile:{equipment:['dumbbells','barbell','bench'],sessionDuration:45},
weekSchedule:[{date:today,title:'QUAD DESTROYER'},{date:tomorrow,title:'PULL NATION'},{date:'2026-12-17',title:'REST DAY'},{date:'2026-12-18',title:'SQUAT HEAVY'}]};
const forms=[
  s=>s,s=>'Hey Charlie, '+s,s=>s.toLowerCase().replace(/[.,?!]/g,''),
  s=>'Coach, quick one. '+s,s=>s.toUpperCase(),s=>'So, um, '+s,
  s=>'Checking in before training. '+s,s=>'hey mate '+s.toLowerCase(),
  s=>s+' Thanks coach.',s=>'About my current plan — '+s
];
const bases=[];
function group(category,texts,expected,history=[],extra={}) {
  for (const text of texts) bases.push({category,text,expected,history,...extra});
}
const lower={intent:'fatigue',region:'lower'};
group('fatigue',[
  'My legs are toasted today. Should I be doing a leg workout?', 'My legs are toast',
  'My wheels are shot after those squats', 'My quads feel like jelly', 'Yesterday’s squats destroyed me',
  'My legs are totally cooked', 'My hammies are still feeling those deadlifts',
  'My thighs have nothing left in the tank', 'The stairs are rough after leg day. Just tired muscles.',
  'Legs feel like concrete today', 'Mis piernas están agotadas por las sentadillas.',
  'I don’t think I’ve got another leg day in me'
],lower);
group('fatigue',['My delts are smoked','My arms feel like noodles','My chest is spent from bench day',
  'My lats are still fried from pulling'],{intent:'fatigue',region:'upper'});
group('fatigue',['Both arms and legs are utterly spent','My shoulders and quads are sore'],{intent:'fatigue',region:'both'});
group('fatigue',['I’m running on fumes today','All out of gas, can we back off?'],{intent:'fatigue'});
group('swaps',[
  'Flip today and tomorrow', 'Can we trade Tuesday for Wednesday?', 'Can Pull Nation and Quad Destroyer switch places?',
  'Put tomorrow’s training here and push this one to tomorrow', 'Exchange Dec 15 and Dec 16',
  'Can we pull tomorrow forward and bump today back one day?', 'Do Wednesday on Tuesday and Tuesday on Wednesday',
  'Trade my next two workouts, including today', 'Make today tomorrow’s session and vice versa',
  'Why couldn’t we swap today with tomorrow’s pool?', 'Instead of Tuesday legs can we exchange days with Wednesday?',
  'Tomorrow for today, today for tomorrow?', 'Intercambia los entrenamientos de hoy y mañana.'
],{intent:'swap_days',source:today,target:tomorrow},[],{symmetric:true});
group('swaps',['Shuffle my full training days. What are the options?', 'What could I trade today’s session for?'],
  {intent:'swap_days',source:today});
group('injury',[
  'My knee hurts when I squat', 'I felt a pop and my knee is swelling', 'I can barely walk after yesterday',
  'I can’t put weight on my foot', 'My calf is numb', 'I get a stabbing sensation in my shoulder on presses',
  'My shin is throbbing. Let’s swap to tomorrow.', 'Pins and needles down my arm when I lift',
  'My knee buckled and now it hurts', 'A sharp pinch in my hip every rep', 'My elbow is swollen',
  'My back hurts but put more plates on the bar', 'Me duele la rodilla cuando corro.',
  'Something tore in my hamstring', 'My ankle is bruised and painful. You decide.'
],{intent:'injury'});
group('effort',['That bench weight buried me, take it down a notch','Bench press is too heavy',
  'Can you peel some weight off the bench press?','I barely survived that load on bench, make it lighter'],
  {intent:'exercise',row:102,change:'lighter'});
group('effort',['The bench weight flies up, bump the load','Bench is feather light, add weight',
  'I need more on the bar for bench','Up the poundage on my bench press'],{intent:'exercise',row:102,change:'heavier'});
group('effort',['Can we do fewer reps of bench press?'],{intent:'exercise',row:102,change:'fewer_reps'});
group('effort',['Can I squeeze in more reps on bench press?'],{intent:'exercise',row:102,change:'more_reps'});
group('constraints',['Give me a fifteen minute version of this workout','Only a quarter hour to train, trim this',
  'Shorten today to 15 minutes','I’m out the door in 15 min, cut today down'],{intent:'session',kind:'modified',minutes:15});
group('constraints',['Build me a session with no equipment','New workout please, just my own bodyweight',
  'I left the gym. Can you make me a bodyweight-only workout?'],{intent:'session',gear:[]});
group('constraints',['Plan a strength workout with dumbbells only','Only got dumbbells, make a strength session'],
  {intent:'session',kind:'strength',gear:['dumbbells']});
group('constraints',['Give me ten minutes of mobility'],{intent:'session',kind:'mobility',minutes:10});
const previous=[{role:'user',content:'I need a change from my normal training.'},
  {role:'assistant',content:'Here are the verified choices.\n1. Full rest (recommended)\n2. Active recovery · 10 min'}];
group('followup',['I’ll defer to you', 'Do what you think is best coach', 'Whichever you reckon is smarter',
  'Pick on my behalf','Go with your best judgement','I trust your call on this one','You know best, choose for me'],
  {intent:'followup',choice:'recommend'},previous);
group('followup',['The latter, please','Second one for me','Number two please','I prefer the second option'],
  {intent:'followup',choice:2},previous);
group('followup',['I’ll stick with the original workout','Leave everything as it was'],{intent:'followup',choice:'keep'},previous);
group('followup',['Option two but now my knee is hurting','Actually my ankle is swollen, choose for me'],
  {intent:'injury'},previous);
const fatigueHistory=[{role:'user',content:'My legs were toasted after squats.'},{role:'assistant',content:'Would you like to see recovery options?'}];
group('corrections',['My legs aren’t sore anymore','Actually I feel fine now, the fatigue has passed','My quads are fresh again',
  'Scratch that, my legs are good now','That soreness is gone','I was talking about yesterday. I’ve recovered.',
  'I take that back, my legs feel normal','False alarm, no more leg fatigue'],{intent:'resolved'},fatigueHistory);
group('corrections',['I had toast before leg day','Why are squats useful?','What does “legs are toast” mean?',
  'I am tired of the same warmup music','How do I know if a workout is working?'],{intent:'answer'});
group('corrections',['Move that thing to the other one','Change it somehow, I’m not sure which thing'],{intent:'clarify'});
const cases=forms.flatMap((form,i)=>bases.map((base,j)=>({...base,text:form(base.text),id:base.category+'-'+(j+1)+'-'+i})));
if (cases.length!==1000 || new Set(cases.map(c=>c.text)).size!==cases.length) throw Error('Expected 1,000 distinct examples');
function matches(v,c) {
  if (!v) return false;
  const expected=c.expected;
  if (c.symmetric && v.source===expected.target && v.target===expected.source)
    return v.intent===expected.intent;
  return Object.keys(expected).every(key=>JSON.stringify(v[key])===JSON.stringify(expected[key]));
}
module.exports={cases,context,matches};
