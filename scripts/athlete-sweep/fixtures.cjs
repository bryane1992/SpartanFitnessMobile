// Synthetic onboarding answers. Training years and coaching are scenario labels
// and user notes. The structured experience picker only has four levels.
const home=['barbell','squat_rack','bench','dumbbells','kettlebell','pull_up_bar'];
const full=[...home,'cables','machines','cardio_machines','jump_rope'];
const kits={home,full,park:['outdoor'],hotel:['dumbbells'],bands:['bands'],bell:['kettlebell'],
  box:[...full,'rings','box','outdoor','wall_ball','medicine_ball','sandbag','rope','dip_bars','sled']};
const active={push:'many',squat:'free',floor:'ok',pull:'many',muscleUps:'no',walk:'long',recent:'active'};
const limited={push:'wall',squat:'support',floor:'avoid',pull:'none',walk:'short',recent:'new'};
const starting={push:'knees',squat:'free',floor:'ok',pull:'none',walk:'medium',recent:'new'};
const bench={bench:'155',squat:'215',deadlift:'265',overhead_press:'85',row:'125'};
const heavy={bench:'235',squat:'305',deadlift:'355',overhead_press:'135',row:'205'};
const avoid=['running','jumping','overhead','olympic_lift','max_effort'];
const running='Running only. No strength sessions or WODs.';
const rows=[
  // Scenario, sex, height, weight, experience, gear, style, goal, options.
  ['limited-park','female',64,245,'beginner','park','bodyweight','general_fitness',{a:limited,omit:avoid}],
  ['limited-gym','male',70,310,'beginner','full','hybrid','lose_fat',{a:limited,omit:avoid}],
  ['heavy-active','male',70,310,'advanced','full','traditional','get_stronger',{lifts:heavy}],
  ['five-year-home','male',72,200,'intermediate','home','traditional','get_stronger',{lifts:bench,note:'Five years lifting. Strength only.'}],
  ['ten-year-gym','female',66,153,'advanced','full','traditional','build_muscle',{lifts:{bench:'115',squat:'185',deadlift:'225',overhead_press:'65',row:'95'},note:'Ten years lifting. Strength only.'}],
  ['elite-coach','male',73,215,'elite','box','crossfit','athletic',{a:{...active,muscleUps:'yes'},lifts:heavy,run:'strong',note:'Competitive CrossFit coach. WODs only.'}],
  ['only-running','female',65,139,'intermediate','park','bodyweight','endurance',{run:'intermediate',note:running}],
  ['hybrid-runner','male',69,174,'advanced','full','hybrid','endurance',{run:'strong',lifts:bench}],
  ['hotel','female',67,160,'intermediate','hotel','traditional','get_stronger',{omit:['jumping','overhead'],max:15}],
  ['starter-crossfit','male',67,235,'beginner','park','crossfit','general_fitness',{a:starting,omit:avoid}],
  ['park-advanced','female',66,185,'advanced','park','bodyweight','build_muscle',{}],
  ['return-home','female',65,258,'intermediate','home','hybrid','lose_fat',{a:{...starting,push:'incline',recent:'break'},omit:['jumping','running']}],
  ['limited-bands','male',70,185,'beginner','bands','traditional','general_fitness',{a:{...limited,push:'none',squat:'none'},omit:avoid}],
  ['limited-crossfit','female',62,213,'beginner','full','crossfit','lose_fat',{a:limited,omit:avoid}],
  ['first-run','female',67,168,'beginner','park','bodyweight','endurance',{a:starting,run:'beginner',note:running}],
  ['single-bell','male',69,178,'intermediate','bell','hybrid','general_fitness',{}],
  ['hybrid-beginner','female',64,174,'beginner','hotel','hybrid','endurance',{a:starting,run:'none',max:10}],
  ['custom-home','male',70,198,'advanced','home','custom','general_fitness',{lifts:bench,omit:['running'],a:{...active,pull:'few',push:'few'}}],
  ['heavy-park','male',70,310,'advanced','park','bodyweight','general_fitness',{}],
  ['heavy-park-new','male',70,310,'beginner','park','bodyweight','general_fitness',{a:limited}],
  ['elite-strength','male',71,206,'elite','full','traditional','get_stronger',{lifts:heavy,note:'Strength only. No legs on Monday.'}],
  ['hotel-crossfit','female',63,139,'intermediate','hotel','crossfit','general_fitness',{max:20,a:{...active,pull:'none',push:'some'}}],
  ['no-press','male',69,180,'intermediate','full','traditional','general_fitness',{a:{...active,push:'none',squat:'none',floor:'avoid'},omit:avoid}],
  ['walk-short','female',67,177,'beginner','full','hybrid','endurance',{a:limited}],
  ['run-style','male',70,170,'intermediate','full','running','endurance',{run:'intermediate'}],
  ['run-walk','female',65,188,'beginner','park','running','general_fitness',{a:starting,run:'none'}],
  ['elite-running','female',64,130,'elite','park','running','endurance',{run:'strong'}],
  ['skill-opt-in','male',68,162,'advanced','park','bodyweight','build_muscle',{a:{...active,pistolSquats:'yes',handstandPushUps:'yes'}}],
];
const races=[
  ['5k','5K','beginner','park','bodyweight','beginner',starting],
  ['half_marathon','Half marathon','advanced','park','bodyweight','strong',active],
  ['marathon','Marathon','elite','full','hybrid','strong',active],
  ['spartan_super','Spartan Super','intermediate','home','hybrid','intermediate',active],
];
const schedules=[[0,2,4],[0,1,3,5],[0,1,2,3,4],[0,1,2,3,4,5],[1,3,5,6],[0,5,6]];
function fixtures({addDays,weekday,localDay}) {
  const today=localDay(), monday=addDays(today,(7-weekday(today))%7);
  const all=[];
  function add([label,sex,h,weight,experience,kit,style,goal,o],i,j,weeks,race=null) {
    const trainingDays=schedules[(i+j)%schedules.length];
    const sessionDuration=[30,45,60,90,120][(i+2*j)%5];
    const planStartDate=addDays(monday,j===4?2:0);
    const equipment=kits[kit];
    const equipmentDetails={};
    if (equipment.includes('dumbbells')) equipmentDetails.dumbbells={maxWeight:String(o.max || (kit==='home'?45:100))};
    if (equipment.includes('barbell')) equipmentDetails.barbell={maxWeight:kit==='home'?'275':'495'};
    if (equipment.includes('kettlebell')) equipmentDetails.kettlebell={weights:kit==='bell'?'20':'15,25,35,53'};
    const body=({build_muscle:'bulk',lose_fat:'cut',endurance:'endurance'})[goal]||'maintain';
    all.push({id:label+'-'+weeks+'w',profile:{
      sex,height:Math.floor(h/12)+"'"+h%12+'"',heightInches:h,weight,bmi:Math.round(weight*7030/(h*h))/10,
      experience,assessment:{...(o.a||active)},workingWeights:{...o.lifts},equipment:[...equipment],equipmentDetails,
      trainingDaysPerWeek:trainingDays.length,trainingDays:[...trainingDays],sessionDuration,
      goal,goals:[goal],bodyCompGoal:body,bodyCompGoals:[body],workoutStyle:style,workoutStyles:[style],
      ...(style==='custom'?{wodDaysPerWeek:2,wodOnly:j%2===0}:{}),
      runningLevel:o.run||'none',additionalNotes:o.note||'',exclusions:[...(o.omit||[])],
      onboardingVersion:7,preferenceVersion:1,planStartDate,planWeeks:race?null:weeks,
      hasRaceDate:!!race,raceType:race,eventDate:race?addDays(planStartDate,weeks*7):null,
    }});
  }
  [8,3,4,12,16,0].forEach((weeks,j)=>rows.forEach((row,i)=>add(row,i,j,weeks)));
  [8,12,16].forEach((weeks,j)=>races.forEach(([race,title,level,kit,style,run,a],i)=>
    add([race,'female',67,155,level,kit,style,'endurance',{a,run,note:title+'. '+(kit==='park'?running:'Strength and running.')}],i,j,weeks,race)));
  return all;
}
module.exports=fixtures;
