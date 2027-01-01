// One controlled repetition per loop. Angles in radians except camera azimuth/elevation.
const {X,Y,Z,O,add,sub,unit,times,side,mix,scene,clamp}=require('./studio.cjs');
const {figure,gear,polar,sides,joint,iron,steel,trim,sole,accent,pad,light}=require('./figure.cjs');
const {PI,sin,cos,abs,sqrt,max,min}=Math;
const labels={chest:'Chest',back:'Back',glutes:'Glutes',hams:'Hamstrings',quads:'Quads',inner:'Adductors',
  delts:'Shoulders',traps:'Upper back',abs:'Core',obliques:'Obliques',calves:'Calves',shins:'Shins',
  biceps:'Biceps',triceps:'Triceps',grip:'Forearms'};
const routines={};
module.exports=routines;
function define(ids,main,assist,out,back,pose,az=32,el=11,duration=3){
  for(const id of ids.split(' ')){
    if(routines[id])throw Error('Duplicate '+id);
    const specific={
      plate_carry:['grip','obliques'],bucket_carry:['grip','obliques'],sandbag_carry:['grip','obliques'],
      cable_lateral_raise:['delts',''],lateral_raise:['delts',''],arm_circles:['delts',''],pvc_pass_throughs:['delts',''],
      dynamic_stretching:['delts','glutes'],wall_angels:['delts',''],shoulder_stretch:['delts',''],
      terminal_knee_ext:['quads',''],
      sled_pull:['back','biceps quads'],tibialis_raise:['shins',''],ankle_circles:['shins','calves'],
      hamstring_stretch:['hams',''],seated_calf_stretch:['calves',''],adductor_stretch:['inner',''],
      banded_lateral_walk:['glutes','quads'],hip_90_90:['glutes','inner'],fire_hydrants:['glutes','abs'],
      child_pose:['back','delts'],bird_dog:['abs','glutes back'],cobra_stretch:['abs','back'],
      heel_walks:['shins','calves'],burpee_box_jumps:['quads glutes','chest'],overhead_carry:['delts','abs grip'],
      hanging_knee_raise:['abs','grip'],toes_to_bar:['abs','back'],dead_hang:['grip','back'],
      machine_shoulder_press:['delts','triceps'],leg_curl:['hams','calves'],leg_extension:['quads',''],
      straight_arm_pulldown:['back','abs'],
      skull_crushers:['triceps',''],close_grip_bench:['triceps','chest'],db_reverse_fly:['delts','back'],db_fly:['chest','delts'],
      thrusters:['quads delts','glutes'],kb_thruster:['quads delts','glutes'],db_thrusters:['quads delts','glutes'],
      sumo_deadlift:['glutes quads','inner'],trap_bar_deadlift:['quads glutes','back'],
    };
    const [m,h]=specific[id]||[main,assist];
    const primary=m.split(' '),secondary=h?h.split(' '):[];
    routines[id]={id,targets:primary.map(m=>labels[m]),secondary:secondary.map(m=>labels[m]),
      instructions:[out,back],
      az:({hanging_knee_raise:37,toes_to_bar:31,muscle_ups:-25,bird_dog:29,neck_stretch:-56,adductor_stretch:72,
        jump_rope:-27,double_unders:-27,quad_stretch:29,straight_arm_pulldown:-12,lat_pulldown:-17})[id]??az,
      el:id==='adductor_stretch'?48:el,duration,
      frame(t,measure){
        const stage=scene(),a=t*PI*2,q=(1-cos(a))*.5;
        const p={hip:[0,0,.95],leg:s=>({foot:[0,s*.135,.085]}),
          arm:(s,sh)=>({hand:add(sh,[.056,.079*s,-.626])})};
        stage.measure=measure;
        pose({id,t,a,q,p,...stage,...gear(stage)});
        figure(stage,p,primary,secondary);
        return stage;
      }};
  }
}
const limit=(base,pos,r)=>add(base,times(unit(sub(pos,base)),min(r,Math.hypot(...sub(pos,base)))));
const ease=t=>clamp(t)**2*(3-2*clamp(t));
function keys(t,...points){
  for(let i=1;i<points.length;i++){
    const [at,end]=points[i],[start,from]=points[i-1];
    if(t<=at)return Array.isArray(from)?mix(from,end,ease((t-start)/(at-start))):from+(end-from)*ease((t-start)/(at-start));
  }
  return points.at(-1)[1];
}
const stance=(w=.17,x=0)=>s=>({foot:[x,s*w,.085],pole:[1,s*w*1.9,0],toe:s*w*1.5});
const reach=(p,x,y,z,pole)=>{p.arm=(s,sh)=>({hand:add(sh,[x,s*y,z]),pole});};
function squat(p,f,wide=.185){
  p.tilt=.065+.57*f;p.hip=[-.25*f,0,.944-.465*f];p.leg=stance(wide);
}
function rack(ctx,type,extend=0,rear=false){
  const {p,bar,db,kb}=ctx;
  p.arm=(s,sh)=>{
    const h=add(sh,[rear?-.102:.132*(1-extend)+.107*sin(PI*extend),.094*s,.05+.574*extend]);
    if(type==='bar'&&s<0)bar([h[0],0,h[2]],.144);
    if(type==='db')db(h,X);
    if(type==='kb')kb(h,[-.48,.877*s,0],X);
    return {hand:h,pole:rear?[-.5,s,-1]:[1-extend,.57*s,-.32]};
  };
}
define('back_squat front_squat db_goblet_squat kb_goblet_squat air_squats','quads','glutes',
  'Sit between the hips.','Stand through the whole foot.',ctx=>{
    const {id,p,q,db,kb}=ctx;squat(p,q);
    if(id==='air_squats')return reach(p,.59,.01,-.2+.26*q);
    if(id.includes('goblet')){
      p.arm=(s,sh)=>{
        const h=add(sh,[.221,-.115*s,-.039]);
        if(s===1)(id.startsWith('db')?db([h[0],0,h[2]-.094],Z):kb([h[0],0,h[2]]));
        return {hand:h,pole:[0,s*.21,-1]};
      };return;
    }
    if(id==='front_squat')p.tilt*=.63;
    rack(ctx,'bar',0,id==='back_squat');
  },-34,12,3.5);
define('thrusters db_thrusters kb_thruster push_press db_push_press push_jerk overhead_press db_shoulder_press db_arnold_press','delts','triceps',
  'Brace and keep the load close.','Reach tall. Return to the rack.',ctx=>{
    const {id,t,p,db}=ctx;
    const thr=id.includes('thrust'),jerk=id==='push_jerk';
    const dip=thr||jerk||['push_press','db_push_press'].includes(id);
    const f=dip?keys(t,[0,0],[.31,thr?1:.28],[.49,0],[.58,jerk?.31:0],[.72,0]):0;
    const lift=keys(t,[0,0],[dip?.38:.04,0],[.61,1],[.73,1],[1,0]);
    squat(p,f);p.tilt*=thr?.62:.24;
    if(id==='db_arnold_press'){
      p.arm=(s,sh)=>{
        const h=add(sh,[.236*(1-lift),s*(-.061+.269*sin(PI*lift)),.052+.57*lift]);
        db(h,[cos(PI*(lift-.5)),sin(PI*(lift-.5)),0]);
        return {hand:h,pole:[1-lift,s*lift,-.63]};
      };
    }else rack(ctx,id.startsWith('db')?'db':id.startsWith('kb')?'kb':'bar',lift);
  },39,10,3.5);
define('deadlift sumo_deadlift trap_bar_deadlift romanian_deadlift db_romanian_deadlift db_single_leg_deadlift good_morning db_good_morning','hams glutes','back',
  'Hinge with a steady torso.','Extend the hips to stand tall.',ctx=>{
    const {id,p,q,db,bar}=ctx;
    const sumo=id.startsWith('sumo'),single=id.includes('single'),gm=id.includes('morning'),
      trap=id.startsWith('trap'),rdl=id.includes('romanian')||gm||single;
    p.tilt=(sumo?.72:rdl?1.22:trap?.81:1.02)*q;
    p.hip=[-(sumo?.15:rdl?.305:.29)*q,0,(sumo?.905:.946)-(rdl?.18:sumo?.423:trap?.442:.372)*q];
    p.leg=stance(sumo?.36:.139);
    if(single)p.leg=(s,h)=>s===1?{foot:add(h,polar(-.846,p.tilt)),angle:p.tilt}:{foot:[0,-.115,.085]};
    if(id==='good_morning')return rack(ctx,'bar',0,true);
    p.arm=(s,sh)=>{
      const h=gm?add(sh,[.164,-s*.13,-.085]):trap?[.014,s*.34,sh[2]-.612]:
        [.148+.016*q+.06*sin(PI*q),s*(sumo?.183:.267),sh[2]-.616-.005*q];
      if(gm){if(s===1)db([h[0],0,h[2]],Z);}
      else if(id.startsWith('db'))db(h,X);
      else if(s===1)bar([h[0],0,h[2]],rdl?.16:.218,trap);
      return {hand:h,elbow:gm?undefined:mix(sh,h,.482)};
    };
  },-22,9,3.6);
define('barbell_row db_row db_reverse_fly db_seal_row chest_supported_row','back','biceps',
  'Keep the torso steady.','Draw the elbows back. Lower slowly.',ctx=>{
    const {id,q,p,bar,bench,db}=ctx;
    const fly=id==='db_reverse_fly',seal=id==='db_seal_row',supported=id==='chest_supported_row',one=id==='db_row';
    p.tilt=seal?PI/2:supported?.94:1.16;
    p.hip=[-.29,0,seal?.95:.81];
    if(supported||seal)bench([-.46,0,seal?.785:.505],[.217,0,seal?.785:1.045],.265);
    if(seal)p.leg=(s,h)=>({foot:add(h,[-.855,0,-.059]),pole:[0,0,-1],angle:PI/2});
    if(one)bench([-.52,.14,.465],[.521,.14,.465]);
    if(one)p.leg=(s,h)=>s===1?{foot:[-.705,.14,.575],knee:[-.287,.14,.573],angle:PI/2}:{foot:[-.08,-.265,.085]};
    p.arm=(s,sh)=>{
      const h=fly?add(sh,[.03,s*.617*sin(1.44*q),-.627*cos(1.44*q)]):
        one&&s>0?[.452,.14,.557]:add(sh,[-.257*q,.094*s,-.617+.463*q]);
      if(id==='barbell_row'){if(s===1)bar([h[0],0,h[2]],.164);}
      else if(!(one&&s>0))db(h,fly?X:unit([1,s*.21,0]));
      return {hand:h,pole:[-.96,s*.43,.9]};
    };
  },-26,20);
routines.db_row.instructions=[
  'Brace your free hand on a bench or your front thigh.',
  'Keep your torso steady. Row to your hip and lower slowly.',
];
define('incline_bench db_bench_press db_incline_press close_grip_bench floor_press db_floor_press db_fly skull_crushers','chest','triceps',
  'Keep the shoulders supported.','Control the return above the chest.',ctx=>{
    const {id,p,bench,bar,db,q}=ctx;
    const incline=id.includes('incline'),floor=id.includes('floor'),fly=id==='db_fly',skull=id==='skull_crushers';
    p.hip=[0,0,floor?.135:.56];p.tilt=incline?-1.01:-PI/2;
    if(!floor){
      bench([-.8,0,incline?.874:.384],[.029,0,.384]);
      if(incline)bench([-.031,0,.384],[.261,0,.384]);
    }
    p.leg=stance(.185,floor?.65:.462);
    p.arm=(s,sh)=>{
      const y=id==='close_grip_bench'?.191:.31;
      const h=skull?add(sh,[-.081-.243*sin(1.5*q),.03*s,.314+.318*cos(1.5*q)]):
        fly?add(sh,[0,s*(-.056+.62*sin(q*1.39)),.612*cos(q*1.39)]):
        add(sh,[.104*q,s*(y-.184),.619-(floor?.315:.437)*q]);
      if(id.startsWith('db')||skull)db(h,fly||skull?X:Y);
      else if(s<0)bar([h[0],0,h[2]],.16);
      return {hand:h,pole:skull?[.1,0,1]:[.54,s,-.7]};
    };
  },26,20,3.4);


// Pull, turnover, reception and recovery are separate phases.
define('power_clean hang_clean snatch clean_and_jerk db_clean_press db_hang_clean db_snatches kb_snatch kb_clean_press','quads glutes','delts',
  'Drive through the legs. Keep the load close.','Stabilize before resetting.',ctx=>{
    const {id,t,p,bar,kb,db}=ctx;
    const snatch=id.includes('snatch'),jerk=id.includes('jerk'),press=jerk||id.includes('press'),
      bell=id.startsWith('kb'),dumb=id.startsWith('db'),single=bell||id==='db_snatches',
      hang=id.includes('hang')||bell||id==='db_clean_press';
    const fold=keys(t,[0,1],[.21,0],[.86,0],[1,1]),catchDepth=id==='snatch'?.92:.31;
    const dip=keys(t,[0,0],[.219,0],[.33,catchDepth],[.46,0],[.53,jerk?.25:0],[.61,0],[.67,jerk?.29:0],[.778,0]);
    squat(p,dip);
    p.tilt+=fold*(hang?.69:.99);
    p.hip=add(p.hip,[fold*(hang?-.222:-.292),0,-fold*(hang?.145:.36)]);
    const rackPos=keys(t,[0,0],[.198,0],[.319,1],[.794,1],[.91,0]);
    const over=snatch?rackPos:press?keys(t,[0,0],[.54,0],[.66,1],[.755,1],[.839,0]):0;
    p.arm=(s,sh)=>{
      if(single&&s===1)return {hand:add(sh,[-.36*fold,.25,-.49])};
      const spread=id==='snatch'?.548:.27;
      const start=[bell?-.07*fold+.12:.152+.061*sin(fold*PI),single?s*.059:spread*s,sh[2]-(id==='snatch'?.51:.623)];
      const target=[sh[0]+.069*(1-over),s*spread,sh[2]+.055+(id==='snatch'?.45:.57)*over];
      const hand=add(mix(start,target,rackPos),[.158*sin(PI*rackPos)+.118*sin(over*PI),0,0]);
      if(bell)kb(hand,unit([-.18,-rackPos*1.1,rackPos-1]),X);
      else if(dumb)db(hand,unit([rackPos,1-rackPos,0]));
      else if(s===1)bar([hand[0],0,hand[2]],.184);
      const turn=ease((rackPos-.139)/.826);
      const [x,y,z]=unit(sub(hand,sh)),phase=turn*(1-over)*2.72;
      const outward=[-s*y,s*x,0],down=[x*z,y*z,-x*x-y*y];
      return {hand,pole:add(times(outward,cos(phase)),times(down,sin(phase)))};
    };
  },26,9,4.75);
define('turkish_getup','delts abs','glutes','Roll up, post, then sweep the leg.','Stand tall. Reverse the stages.',({p,t,kb})=>{
  const u=1-abs(2*t-1);
  p.hip=keys(u,[0,[0,0,.139]],[.36,[0,.019,.147]],[.46,[.041,0,.359]],[.63,[0,0,.484]],[.73,[0,0,.513]],[.926,[.413,0,.938]],[1,[.413,0,.949]]);
  p.tilt=keys(u,[0,-PI/2],[.2,-.924],[.36,-.382],[.55,.131],[.72,0]);
  p.roll=keys(u,[0,0],[.24,.53],[.37,.256],[.53,.819],[.72,0]);
  p.leg=(s,h)=>{
    if(s<0)return {foot:[.482,-.149,.085]};
    const foot=keys(u,[0,[.852,.215,.088]],[.36,[.852,.215,.088]],[.5,[.049,.564,.152]],[.61,[-.486,.196,.186]],[.77,[-.486,.196,.186]],[.926,[.326,.122,.123]],[1,[.423,.122,.085]]);
    return {foot,angle:keys(u,[0,-1.28],[.34,-1.28],[.61,1.23],[.8,1.23],[1,0]),pole:[1,.452*sin(PI*u),.637-1.534*ease((u-.507)/.136)]};
  };
  p.arm=(s,sh)=>{
    if(s===-1){
      const hand=add(sh,[0,0,.629]);kb(hand,[0,-.692,-.722],X);return {hand};
    }
    const hand=keys(u,[0,[-.142,.609,.078]],[.2,[-.133,.561,.053]],[.357,[-.245,.443,.053]],[.52,[-.11,.68,.053]],[.75,add(sh,[.059,.168,-.604])]);
    return {hand:limit(sh,hand,.658),pole:[-1,.2,.029]};
  };
},28,18,9);
define('hip_thrust glute_bridge single_leg_glute_bridge','glutes','hams','Raise the hips with the feet planted.','Pause at the top. Lower with control.',({id,p,q,bench,bar})=>{
  const raised=id==='hip_thrust',top=raised?.529:.17;
  const u=raised?.757*(1-q):.689-.661*(1-q);
  p.tilt=-PI/2+(raised?u:-u);
  p.hip=[.505*cos(u),0,top+(raised?-1:1)*.505*sin(u)];
  if(raised){
    bench([-.491,0,.351],[.098,0,.351]);
    bar(add(p.hip,[.036,0,.136]),.164);
    p.arm=s=>({hand:add(p.hip,[.036,.28*s,.136]),pole:[0,s,-1]});
    p.headDir=[-.55,0,.835];
  }else {p.headDir=[-1,0,0];reach(p,.551,.142,-.108);}
  p.leg=(s,h)=>id==='single_leg_glute_bridge'&&s===-1?{foot:add(h,[.711,0,.488]),angle:-1.1}:{foot:[raised?.925:.813,.136*s,.085]};
},-21,15,3.5);
define('bicep_curl hammer_curl cable_bicep_curl cable_curl concentration_curl preacher_curl','biceps','grip',
  'Bend at the elbow.','Extend with control.',({id,p,q,db,bench,box,rod,cable})=>{
    const preacher=id==='preacher_curl',one=id==='concentration_curl',machine=id.startsWith('cable');
    if(preacher||one){
      p.hip=[0,0,.555];p.tilt=one?.74:.29;p.leg=stance(.354,.468);
      bench([-.26,0,.387],[.215,0,.387]);
      if(preacher){
        box([.332,0,.851],[.085,.609,.39],iron,[-.79,0,.613]);
        rod([.32,0,0],[.32,0,.88],.038,trim);
      }
    }
    p.arm=(s,sh)=>{
      if(one&&s===1)return {hand:[.437,.32,.583]};
      const angle=preacher?.869:one?.219:.097;
      const elbow=add(sh,[.306*sin(angle),s*.049,-.306*cos(angle)]);
      const flex=angle+.095+(preacher?1.947:2.191)*q;
      const hand=add(elbow,[.329*sin(flex),0,-.329*cos(flex)]);
      if(machine){
        if(id==='cable_curl')cable(hand,[.652,s*.257,.08]);
        else if(s===1){
          rod(side(hand,-.521),side(hand,.056),.013,steel);
          cable([hand[0],0,hand[2]],[.702,0,.085]);
        }
      }else db(hand,id==='hammer_curl'?unit([cos(flex),0,sin(flex)]):Y);
      return {hand,elbow};
    };
  },31,13);
define('lateral_raise cable_lateral_raise','delts','traps','Lift the elbows out to the sides.','Lower the hands smoothly.',({id,p,q,cable,db})=>{
  p.arm=(s,sh)=>{
    const single=id.includes('cable');
    if(single&&s===1)return {hand:[0,.231,.978]};
    const a=.126+1.387*q,hand=add(sh,[.122,s*.614*sin(a),-.614*cos(a)]);
    if(single)cable(hand,[.21,.773,.098]);else db(hand,X);
    return {hand,pole:[-.7,s,.413]};
  };
},66);
define('overhead_tricep_ext','triceps','delts','Keep the elbows high.','Extend the arms overhead.',({p,q,db})=>{
  p.arm=(s,sh)=>{
    const elbow=add(sh,[-.055,-s*.036,.295]);
    const hand=add(elbow,[-.295*sin(2.184*q),-.102*s,.305*cos(2.184*q)]);
    if(s===1)db([hand[0],0,hand[2]-.087],Z);
    return {hand,elbow};
  };
},-33);
define('tricep_pushdown cable_tricep_pushdown','triceps','grip','Keep the upper arms close.','Press down and return slowly.',({id,p,q,cable,rod})=>{
  p.tilt=.132;
  p.arm=(s,sh)=>{
    const elbow=add(sh,[-.04,s*.058,-.292]),a=1.889-1.535*q;
    const hand=add(elbow,[.326*sin(a),s*.034*q,-.326*cos(a)]);
    if(s===1){
      const link=[hand[0],0,hand[2]+(id==='tricep_pushdown'?0:.239)];
      for(const d of sides)rod(link,[hand[0],d*hand[1],hand[2]],.014,id==='tricep_pushdown'?steel:sole);
      cable(link,[.687,0,1.98]);
    }
    return {hand,elbow};
  };
},-26);
define('lat_pulldown close_grip_lat_pulldown straight_arm_pulldown','back','biceps',
  'Draw down from the shoulders.','Let the arms reach up smoothly.',({id,p,q,cable,rod,bench})=>{
    const straight=id.startsWith('straight'),wide=id==='lat_pulldown';
    if(straight){p.tilt=.317;p.hip=[-.108,0,.914];}
    else{p.hip=[0,0,.565];p.tilt=-.129;p.leg=stance(.167,.454);bench([-.21,0,.394],[.341,0,.394]);}
    p.arm=(s,sh)=>{
      const f=.492+2.23*q;
      const hand=straight?add(sh,[.632*sin(f),.076*s,.622*cos(f)]):
        [sh[0]+.199,s*(wide?.418:.101),sh[2]+.534-.589*q];
      if(s>0){
        const link=[hand[0],0,hand[2]];
        rod(side(link,-hand[1]-.05),side(link,hand[1]+.05),.016,steel);
        cable(link,[straight?1.041:.51,0,straight?2.273:1.912]);
      }
      return {hand,pole:[-.43,s,-1]};
    };
  },-38,14);
define('cable_row single_arm_cable_row machine_row','back','biceps',
  'Reach forward without rounding.','Draw the handle toward your ribs.',({id,p,q,bench,cable,beam,rod,box})=>{
    const machine=id==='machine_row';
    p.hip=[0,0,.548];p.tilt=.109-.158*q;
    bench([-.227,0,.379],[.319,0,.379]);p.leg=stance(.209,machine?.421:.699);
    if(machine)box([.192,0,.913],[.064,.301,.281],pad);
    p.arm=(s,sh)=>{
      if(id==='single_arm_cable_row'&&s===1)return {hand:[.425,.19,.591]};
      const hand=add(sh,[.617-.442*q,.061*s,-.11-.071*q]);
      if(machine){
        const anchor=[.821,s*.329,.108];
        rod(hand,anchor,.022,trim);beam([0,s*.329,.043],anchor,.077,iron);
      }else cable(hand,[1.139,s*.249,.63]);
      return {hand,pole:[-1,s*.218,-.15]};
    };
  },-31,14);
define('machine_chest_press incline_machine_press machine_shoulder_press','chest','triceps',
  'Stay against the pad.','Press and return with control.',({id,p,q,bench,beam,rod})=>{
    const overhead=id.includes('shoulder'),incline=id.includes('incline');
    p.hip=[0,0,.58];p.tilt=incline?-.542:-.092;p.leg=stance(.18,.423);
    bench([-.25,0,.412],[.311,0,.412]);
    beam([-.171,0,.47],[incline?-.512:-.233,0,1.202],.156,pad);
    p.arm=(s,sh)=>{
      const reach=.146+.462*q,angle=overhead?1.57:incline?.542:0;
      const hand=add(sh,[reach*cos(angle)+.038,s*(.149-.073*q),reach*sin(angle)]);
      const base=[-.32,s*.472,.065];
      rod(hand,side(hand,.173*s),.017,steel);beam(base,side(hand,.173*s),.049,trim);
      beam(base,[.297,s*.472,.065],.076,iron);
      return {hand,pole:[-.284,s,-1]};
    };
  },48,13);
define('cable_fly','chest','delts','Keep a gentle bend at the elbows.','Bring the handles together.',({p,q,cable})=>{
  p.tilt=.13;
  p.arm=(s,sh)=>{
    const angle=1.807*q;
    const hand=add(sh,[.582*sin(angle),s*.586*cos(angle),-.118]);
    cable(hand,[-.53,s*1.038,1.613]);
    return {hand,pole:[-.8,s,-.54]};
  };
},61,19);
define('face_pulls','traps','delts','Pull the rope toward the face.','Separate the hands. Reach forward.',({p,q,rod,cable})=>{
  p.arm=(s,sh)=>{
    const hand=add(sh,[.617-.569*q,s*(-.104+.259*q),.108+.027*q]);
    if(s>0){
      const a=[hand[0]+.313-.197*q,0,hand[2]];
      cable(a,[1.363,0,1.757]);
      for(const d of sides)rod(a,[hand[0],d*hand[1],hand[2]],.014,pad);
    }
    return {hand,pole:[-.178,s,-.201]};
  };
},-41,14);
define('db_swing cable_pull_through','glutes','hams','Hinge back with soft knees.','Drive the hips forward.',({id,p,q,db,cable})=>{
  const pull=id==='cable_pull_through';
  p.tilt=q*1.076;p.hip=[-.29*q,0,.936-.232*q];p.leg=stance(.235);
  p.arm=(s,sh)=>{
    const f=(pull?.229:1.544)*(1-q)-.737*q;
    const hand=add(sh,[.593*sin(f),s*-.128,-.598*cos(f)]);
    if(pull)cable(hand,[-1.173,0,.144]);
    else if(s>0)db([hand[0],0,hand[2]],Y);
    return {hand};
  };
},-17,11);
define('leg_curl leg_extension leg_press','quads','glutes','Keep the hips against the seat.','Move the pad with control.',({id,p,q,bench,rod,beam,box})=>{
  const press=id==='leg_press',curl=id==='leg_curl';
  p.hip=[0,0,.676];p.tilt=press?-.76:-.253;
  bench([-.237,0,.505],[.377,0,.505]);beam([-.15,0,.56],[press?-.587:-.302,0,1.12],.154,pad);
  p.arm=s=>({hand:[press?.073:.213,s*.243,.579]});
  p.leg=(s,h)=>{
    if(press){
      const foot=add(h,[.688-.341*q,.094*s,.497-.223*q]);
      if(s>0){
        box([foot[0]+.099,0,foot[2]+.116],[.066,.594,.479],iron,[-.647,0,.762]);
        for(const d of sides)beam([.231,d*.369,.563],[1.023,d*.369,1.293],.043,steel);
      }
      return {foot,pole:[-.6,0,1],angle:-2.28};
    }
    const knee=add(h,[.431,.03*s,-.006]),a=curl?1.451-1.769*q:.048+1.488*q;
    const foot=add(knee,[.435*sin(a),0,-.435*cos(a)]);
    if(s>0){
      const link=add(mix(knee,foot,.84),times([cos(a),0,sin(a)],curl?-.089:.089));
      rod(side(link,-.444),side(link,.184),.057,iron);
      beam(side(link,.193),side(knee,.193),.046,steel);
    }
    return {foot,knee,angle:-a};
  };
},24,12,3.5);

// Floor and bar work
define('wall_push_ups incline_push_ups','chest','triceps','Brace against a stable surface.','Press away in a straight line.',({p,id,q,box})=>{
  const wall=id==='wall_push_ups', a=wall?.16+.28*q:.72+.22*q;
  const x=wall?.84:1.31,z=wall?1.39:.86;
  box([x+(wall?.06:.19),0,z/2],[wall?.04:.48,.91,z+(wall?.72:0)],trim);
  p.hip=[.856*sin(a),0,.085+.856*cos(a)];p.tilt=a;
  p.leg=stance(.127);
  p.arm=s=>({hand:[x,s*.248,z],pole:[-.57,s*.54,-.85]});
},-24,11,3.6);
define('knee_push_ups','chest','triceps','Keep knees, hips and shoulders aligned.','Press up without bending at the hips.',({p,q})=>{
  const a=.68-.53*q;
  p.hip=[-.32+.435*cos(a),0,.068+.435*sin(a)];p.tilt=PI/2-a;
  p.leg=s=>({knee:[-.32,s*.112,.068],foot:[-.733,s*.112,.208],angle:1.05});
  p.arm=s=>({hand:[.513,s*.261,.052],pole:[-1,s*.66,.34]});
},27,15,3.5);
define('supported_squat','quads','glutes','Hold a stable counter for balance.','Sit back a little, then stand.',({p,q,box})=>{
  squat(p,.56*q);
  box([.634,0,.544],[.33,.87,1.088],trim);
  p.arm=s=>({hand:[.49,s*.235,1.132],pole:[-1,s*.21,-1]});
},-24,13,3.5);
define('standing_march','abs','glutes','Stand tall. Lift one knee at a time.','Lower slowly and alternate sides.',({p,a})=>{
  p.hip[2]=.936;
  p.leg=s=>{const h=max(0,s*sin(a))**2;return {foot:[.22*h,s*.139,.085+.248*h],pole:[1,s*.14,0]};};
  p.arm=(s,sh)=>({hand:add(sh,[.06-.17*s*sin(a),s*.045,-.551]),pole:[-1,s*.25,-.51]});
},33,9,3.4);
function prone(p,height){
  const a=Math.asin((height-.198)/1.369);
  p.hip=[0,0,.198+.864*sin(a)];p.tilt=PI/2-a;
  p.leg=s=>({foot:[-.864*cos(a),s*.129,.198],angle:1.26,pole:[.46,0,-1]});
  p.arm=s=>({hand:[.475,s*.276,.052],pole:[-1,.781*s,.23]});
}
define('push_ups push_up_to_t','chest','triceps','Lower the chest between the hands.','Push the floor away.',({p,q,t,id})=>{
  const rotation=id==='push_up_to_t';
  const depth=rotation?keys(t,[0,0],[.221,1],[.478,0]):q;
  prone(p,.679-.486*depth);
  if(rotation&&t>.48){
    const f=keys(t,[0,0],[.48,0],[.747,1],[1,0]);
    p.twist=1.53*f;p.pelvis=Y;
    p.arm=(s,sh)=>s<0?{hand:add(sh,[.018,-.615*sin(PI*f),-.623*cos(PI*f)]),pole:[-1,s*.46,.31]}:
      {hand:[.496,.246,.054],pole:[-1,.44,.22]};
    p.hip[1]=.18*f;p.hip[2]+=.079*f;
  }
},26,18,3.72);
define('plank plank_to_pushup mountain_climbers bear_crawl','abs','delts','Brace the trunk. Keep the hips steady.','Keep breathing as you hold the line.',({id,p,q,t,a})=>{
  const crawl=id==='bear_crawl',climb=id==='mountain_climbers',up=id==='plank_to_pushup';
  const f=up?keys(t,[0,0],[.192,.47],[.391,1],[.552,1],[.753,.47],[.962,0]):0;
  prone(p,crawl||climb?.662:.369+.302*f);
  if(crawl||climb){
    p.leg=s=>{
      const r=(1+s*cos(a))*.5;
      return {foot:[crawl?-.593+.477*r:-.817+.889*r,s*.151,.196+.135*max(0,s*sin(a))+.05*r],pole:[.37,s*.12,-1],angle:1.246};
    };
    if(crawl){
      p.hip[2]=.565+.012*cos(2*a);p.tilt=1.403;
      p.arm=s=>({hand:[.488-s*.177*cos(a),s*.203,.056+.084*max(0,-s*sin(a))],pole:[-1,s*.18,0]});
    }
  }else{
    p.arm=(s,sh)=>{
      const d=up?ease(1.32*f-(s>0?.32:0)):0;
      return {hand:[.81-.309*d,s*.204,.054],
        elbow:joint(sh,[.81-.309*d,s*.204,.054],[-1,.34*s,-.89],.306,.329)};
    };
    if(!up)p.curve=.008*q;
  }
},19,13,2.94);
define('pike_push_ups handstand_push_ups','delts','triceps','Bend the elbows with control.','Press through both hands.',({id,p,q,box})=>{
  const wall=id==='handstand_push_ups';
  if(wall){
    p.hip=[-.036,0,1.167-.329*q];p.tilt=3.069;
    p.leg=s=>({foot:[-.136,s*.099,p.hip[2]+.858],angle:PI});
    box([-.249,0,1.101],[.04,.874,2.202],trim);
    p.arm=s=>({hand:[.021,s*.313,.052],pole:[-1,s*.612,.07]});
  }else{
    p.hip=[.07+.176*q,0,.958-.106*q];p.tilt=2.29+.413*q;
    p.leg=s=>({foot:[-.291,s*.159,.191],angle:1.108,pole:[1,0,-.45]});
    p.arm=s=>({hand:[.507,.27*s,.052],pole:[-1,s*.59,.09]});
  }
},22,12);
define('pull_ups chin_ups band_assisted_pull_ups dead_hang hanging_knee_raise toes_to_bar','back','biceps',
  'Start from a steady hang.','Move with control. Limit swinging.',({id,p,q,rod})=>{
    const knees=id==='hanging_knee_raise',toes=id==='toes_to_bar',hang=id==='dead_hang',chin=id==='chin_ups';
    const rise=knees||toes?0:hang?.026*q:.558*q;
    const width=chin?.163:.314;
    rod([0,-.597,2.291],[0,.597,2.291],.019,trim);
    p.hip=[-.079-.067*rise,0,1.173+rise];p.tilt=.036-.181*rise;
    p.arm=(s,sh)=>({hand:[0,width*s,2.291],pole:chin?[.93,.14*s,-.82]:[-.514,s,-.772]});
    p.leg=(s,h)=>({foot:add(h,[.134,0,-.852]),angle:.775});
    if(id==='band_assisted_pull_ups'){
      for(const s of sides)rod([0,s*.038,2.291],add(p.hip,[.134,-.101+s*.043,-.923]),.012,accent);
    }
    if(knees)p.leg=(s,h)=>{
      const knee=add(h,[.431*sin(.089+1.941*q),0,-.43*cos(.089+1.941*q)]);
      return {knee,foot:add(knee,[-.271*q,0,-.431+.096*q]),angle:.591};
    };
    if(toes){
      p.hip=[-.081-.019*sin(q*PI),0,1.173+.605*q*q];
      p.tilt=-1.124*q*q;
      p.leg=(s,h)=>{
        const angle=.1+2.906*q;
        return {foot:add(h,[.806*sin(angle),0,-.842*cos(angle)-.298*q]),angle:.561-1.742*q,pole:[cos(angle),0,sin(angle)]};
      };
    }
  },-34,10,3.42);
define('dips machine_dip bench_dips','triceps','chest','Lower between the supports.','Extend the elbows to rise.',({id,p,q,rod,beam,bench,box})=>{
  const back=id==='bench_dips',assisted=id==='machine_dip';
  if(back){
    bench([-.581,0,.541],[-.109,0,.541],.787);
    p.hip=[.035,0,.694-.296*q];p.tilt=-.081;
    p.leg=stance(.153,.646);p.arm=s=>({hand:[-.145,s*.262,.625]});return;
  }
  p.hip=[.018,0,1.011-.332*q];p.tilt=.091+.297*q;
  for(const s of sides){
    rod([-.38,s*.297,.917],[.497,s*.297,.917],.027,steel);
    beam([.438,s*.297,.917],[.438,s*.297,.03],.065,iron);
    beam([-.52,s*.297,.035],[.56,s*.297,.035],.064,iron);
  }
  p.arm=s=>({hand:[0,.297*s,.917]});
  p.leg=(s,h)=>({knee:add(h,[.035,0,-.428]),foot:add(h,[-.391,0,-.451]),angle:1.512});
  if(assisted){box([0,0,p.hip[2]-.545],[.37,.47,.082],pad);rod([0,0,0],[0,0,p.hip[2]-.558],.061,trim);}
},27);
define('muscle_ups','back','chest triceps','Pull the rings close to the ribs.','Turn over and press to support.',({p,q,rod})=>{
  p.hip=[-.066-.308*sin(PI*q),0,1.173+1.198*q];
  p.tilt=keys(q,[0,0],[.405,-.325],[.691,.625],[1,.044]);
  p.arm=(s,sh)=>{
    const hand=[-.217*sin(q*PI)+.062*sin(q*PI)**2,s*(.241+.055*q),2.29+.039*sin(q*PI)];
    for(let i=0;i<24;i++){
      const at=k=>add(hand,[.104*sin(k*PI/12),0,.104*(1-cos(k*PI/12))]);
      rod(at(i),at(i+1),.015,steel);
    }
    rod(add(hand,[0,0,.207]),[0,s*.273,3.027],.014,sole);
    return {hand,pole:[-.89,.569*s,-.7+q]};
  };
  p.leg=(s,h)=>({foot:add(h,[.069+.65*sin(PI*q),0,-.847+.39*sin(PI*q)]),angle:.519});
},27,9,5);
define('inverted_row','back','biceps','Keep the body in one line.','Draw the chest to the bar.',({p,q,rod})=>{
  const a=.267+.372*q;
  p.hip=[.817-.853*cos(a),0,.098+.853*sin(a)];p.tilt=-PI/2+a;
  p.leg=stance(.117,.817);
  rod([-.293,-.619,1.028],[-.293,.619,1.028],.022,steel);
  p.arm=s=>({hand:[-.293,s*.277,1.028],pole:[.679,s*.412,-1]});
},24,17);
define('v_ups sit_ups russian_twists dead_bug','abs','obliques','Move from the trunk.','Return slowly with control.',({id,p,q,a})=>{
  const twist=id==='russian_twists',bug=id==='dead_bug',v=id==='v_ups';
  p.hip=[0,0,.146];p.tilt=twist?-.637:bug?-PI/2:-1.529+(v?.934:1.641)*q;
  if(twist){
    p.twist=.896*cos(a);p.pelvis=Y;
    p.leg=s=>({foot:[.634,s*.104,.25],pole:[.34,0,1]});
    p.arm=(s,sh)=>({hand:[.218-.151*abs(sin(p.twist)),-.432*sin(p.twist)+s*.034,.413],pole:[0,s,-1]});
  }else if(bug){
    p.arm=(s,sh)=>{
      const f=(1+s*cos(a))*.714;
      return {hand:add(sh,[-.622*sin(f),0,.621*cos(f)]),pole:[-.7,s,0]};
    };
    p.leg=(s,h)=>{
      const r=(1-s*cos(a))*.5,knee=add(h,[.433*sin(1.472*r),0,.433*cos(1.472*r)]);
      return {knee,foot:add(knee,[.431,0,0]),angle:-1.363};
    };
  }else{
    p.leg=v?(s,h)=>({foot:add(h,[.867*cos(q*1.109),0,.867*sin(q*1.109)]),angle:-1.142}):stance(.174,.603);
    p.arm=(s,sh)=>{
      const theta=2.956-(v?2.508:3.27)*q;
      return {hand:add(sh,[.624*cos(theta),-.082*s,.624*sin(theta)]),pole:[0,s,-1]};
    };
  }
},33,22,3.6);
define('ab_wheel','abs','delts','Roll out with a steady trunk.','Draw the wheel back toward the knees.',({p,q,disk,rod})=>{
  const a=.551+1.278*q;
  p.hip=[.431*sin(a-.571)-.234,0,.091+.431*cos(a-.571)];
  p.tilt=1.04+.424*q;
  const center=[p.hip[0]+.745+.334*q,0,.154];
  p.leg=(s,h)=>({knee:[-.234,s*.137,.084],foot:[-.663,s*.137,.184],angle:1.412});
  p.arm=s=>({hand:side(center,s*.172),pole:[-.7,s,-.4]});
  disk(center,Y,.147,.077,iron);disk(center,Y,.048,.084,accent);rod(side(center,-.235),side(center,.235),.017,steel);
},22,15);
define('pallof_press cable_woodchop','obliques','abs delts','Hold the handle with both hands.','Keep the movement controlled.',({id,p,q,cable,rod})=>{
  const chop=id==='cable_woodchop';
  const h=chop?[.341+.131*sin(PI*q),.377-.754*q,1.686-.614*q]:[.157+.437*q,0,1.353];
  p.twist=chop?-.847+1.694*q:0;p.pelvis=Y;p.leg=stance(.226);
  p.arm=s=>({hand:side(h,s*.036),pole:[-.7,s,-1]});
  if(chop)cable(h,[.129,1.026,2.094]);
  else {rod(h,[.144,1.062,1.325],.013,accent);rod([.144,1.062,0],[.144,1.062,1.492],.031,steel);}
},62,16);
define('back_extension','back','glutes hams','Hinge over the hip pad.','Rise to a straight body line.',({p,q,beam,box,rod})=>{
  p.hip=[0,0,.749];p.tilt=.768+1.29*q;
  p.leg=s=>({foot:[-.602,s*.128,.134],pole:[.741,0,-1],angle:.777});
  for(const s of sides)beam([-.62,.14*s,.029],[.04,.14*s,.592],.054,trim);
  box([.021,0,.569],[.283,.452,.131],iron,[.671,0,.741]);rod([-.65,-.265,.209],[-.65,.265,.209],.067,pad);
  p.arm=(s,sh)=>({hand:add(sh,[.131*cos(p.tilt),-s*.273,-.131*sin(p.tilt)]),pole:[.13,s,-1]});
},-22,13);

// Gait cycles are in a tracking camera. Pace and stride vary by running drill.
function walk(p,a,length=.316,lift=.123,angle=0,base=.927){
  p.hip=[0,0,base-.032*cos(2*a)];
  p.leg=s=>{
    const swing=max(0,s*sin(a));
    return {foot:[-s*length*cos(a),s*.119,.085+lift*swing+(.174*max(0,sin(angle))-.058*min(0,sin(angle)))],
      angle:angle+.213*swing,pole:[1,s*.085,0]};
  };
  p.arm=(s,sh)=>({hand:add(sh,[.319*s*cos(a),s*.053,-.537]),pole:[-1,.154*s,-.42]});
}
const speeds={easy_jog:.309,easy_run:.362,long_run:.383,tempo_run:.429,interval_run:.474,
  sprint_intervals:.583,run_400m:.507,strides:.531,high_knees:.13,a_skips:.18};
for(const [id,pace] of Object.entries(speeds)){
  define(id,'quads calves','glutes','Swing the arms opposite the legs.','Keep a steady rhythm.',({p,a,t})=>{
    const high=id==='high_knees',skip=id==='a_skips';
    const d=id==='strides'?pace*(.739+.261*sin(PI*t)):pace;
    const u=a*2,flight=cos(u)**2;
    p.hip=[0,0,.902+flight*(high?.063:skip?.137:.05+.103*d)];p.tilt=high||skip?.031:d*.383;
    p.leg=(s,h)=>{
      const drive=s*cos(u),recovery=s*sin(u),swing=max(0,-recovery);
      const th=(high?1.602:skip?1.529:1.501*d)*max(0,drive)+d*1.11*min(0,drive)+swing*.524;
      const knee=add(h,[.431*sin(th),0,-.431*cos(th)]);
      const shin=th-(high||skip?1.613*max(0,drive):.77*max(0,drive))-.428-(1.034+d)*swing;
      const foot=add(knee,[.428*sin(shin),0,-.428*cos(shin)]);
      const angle=.049-.347*max(0,drive)+.759*max(0,-drive)+.472*swing;
      foot[2]=max(.087+.174*max(0,sin(angle)),foot[2]-.052*max(0,recovery));
      return {foot,angle,knee};
    };
    p.arm=(s,sh)=>{
      const f=-s*cos(u)*(.49+d*.643)-.217;
      const elbow=add(sh,[.305*sin(f),s*.037,-.305*cos(f)]);
      return {elbow,hand:add(elbow,[.321*cos(f+.357),-s*.044,.321*sin(f+.357)])};
    };
  },14,9,3.688-pace*2.33);
}
define('toe_walks heel_walks','calves','shins','Take short, even steps.','Stay tall through each step.',({p,id,a})=>{
  walk(p,2*a,.19,.069,id==='toe_walks'?.622:-.522,id==='toe_walks'?1.036:.97);
},29,11);
define('farmer_walk db_farmer_walk kb_carry overhead_carry sandbag_carry bucket_carry plate_carry','abs','grip',
  'Stand tall under the load.','Keep steps short and even.',({p,a,id,db,kb,disk,rod,oval,box})=>{
    walk(p,2*a,.263);
    const x=id==='bucket_carry'?.273:.205;
    p.arm=(s,sh)=>{
      if(id.includes('farmer')){
        const h=add(sh,[.049+.036*s*cos(2*a),s*.089,-.617]);
        if(id.startsWith('db'))db(h,X);
        else{
          rod(add(h,[-.116,0,0]),add(h,[.116,0,0]),.015,steel);
          for(const d of sides)rod(add(h,[d*.113,0,0]),add(h,[d*.113,0,-.166]),.014,steel);
          box(add(h,[0,0,-.184]),[.596,.147,.146],iron);
        }
        return {hand:h};
      }
      if(id==='kb_carry'||id==='overhead_carry'){
        const high=id==='overhead_carry'&&s===-1;
        const hand=add(sh,[.036,s*.106,high?.622:-.619]);
        if(s===-1)kb(hand,high?[0,-.66,-.751]:[0,0,-1],X);
        return {hand};
      }
      const h=add(p.hip,[x,0,.198]);
      if(s===1){
        if(id==='plate_carry'){disk(h,X,.223,.049,iron);disk(h,X,.101,.061,trim);}
        if(id==='sandbag_carry'){
          oval(h,[.167,.304,.172],iron);
          for(const d of sides)disk(side(h,d*.154),Y,.149,.044,trim);
        }
        if(id==='bucket_carry'){disk(h,Z,.155,.391,trim);disk(add(h,[0,0,.188]),Z,.17,.024,iron);}
      }
      return {hand:add(h,[.096,s*.126,-.074]),pole:[-.328,s,-1]};
    };
  },34,14,3.6875);
define('plate_pinch','grip','delts','Pinch the plate at the rim.','Keep the wrist steady during the hold.',({p,q,disk})=>{
  p.arm=(s,sh)=>{
    const hand=add(sh,[.05,.121*s,-.603+.013*q]);
    const center=add(hand,[0,0,-.143]);
    disk(center,Y,.171,.043,iron);disk(center,Y,.079,.054,trim);return {hand};
  };
},48,10,2.75);
define('jump_rope double_unders','calves','grip','Turn the rope from the wrists.','Land softly and rebound.',({id,p,t,rod})=>{
  const twice=id==='double_unders',u=2*PI*(twice?3:4)*t,turn=u*(twice?2:1);
  const jump=sin(u/2)**2;
  p.hip=[0,0,.898+(twice?.341:.24)*jump];
  p.leg=s=>({foot:[0,s*.087,.085+(twice?.292:.191)*jump],angle:.74*jump});
  p.arm=(s,sh)=>({hand:add(sh,[.159+.043*sin(turn),s*.163,-.48+.043*cos(turn)])});
  function rope(f){return [.159+1.091*sin(turn)*sin(f),.347*cos(f),p.hip[2]+.025+cos(turn)*(twice?1.053:1.085)*sin(f)];}
  for(let k=0;k<40;k++)rod(rope(k*PI/40),rope((k+1)*PI/40),.008,accent);
},36,11,3);
define('rowing_machine','quads back','biceps','Drive with the legs, then pull.','Reach forward, then bend the knees.',({p,t,box,rod,disk,beam})=>{
  const f=keys(t,[0,0],[.29,1],[.69,1],[1,0]);
  const pull=keys(t,[0,0],[.255,0],[.411,1],[.52,1],[.705,0]);
  p.hip=[-.427*f,0,.431];p.tilt=.472-.68*f;
  p.leg=s=>({foot:[.359,s*.124,.168],angle:-.687});
  box([p.hip[0],0,.269],[.26,.36,.071],pad);
  beam([-.749,0,.181],[.726,0,.181],.078,trim);
  for(const x of [-.648,.577])beam([x,0,.196],[x,0,.031],.075,iron);
  disk([.781,0,.337],Y,.301,.161,iron);disk([.781,0,.337],Y,.207,.167,trim);
  p.arm=(s,sh)=>{
    const hand=add(sh,[.592-.394*pull,.034*s,-.194]);
    if(s>0){rod(side(hand,-.475),side(hand,.043),.018,steel);rod([hand[0],0,hand[2]],[.781,0,.576],.007,pad);}
    return {hand,pole:[-1,.401*s,-.596]};
  };
},-17,16,3.125);
define('assault_bike','quads','delts','Pedal in a smooth circle.','Push and pull the handles.',({p,a,beam,rod,box,disk})=>{
  p.hip=[0,0,1.055];p.tilt=.544;
  box([0,0,.891],[.284,.21,.059],pad);
  const hub=[.163,0,.386];
  beam(hub,[0,0,.887],.063,trim);beam([-.17,0,.048],[.777,0,.048],.071,iron);beam(hub,[0,0,.065],.059,iron);
  disk([.783,0,.435],Y,.388,.151,iron);disk([.783,0,.435],Y,.316,.16,trim);
  for(const s of sides)for(let j=0;j<6;j++){
    const pos=[.783,s*.087,.435];
    rod(pos,add(pos,polar(.321,2*a+j*PI/3)),.015,iron);
  }
  p.leg=s=>{
    const point=add(hub,[s*.179*sin(2*a),s*.162,s*.179*cos(2*a)]);
    rod(hub,point,.021,steel);box(point,[.151,.106,.031],iron);
    return {foot:add(point,[-.061,0,.09])};
  };
  p.arm=(s,sh)=>{
    const hand=[.641-.204*s*cos(2*a),s*.267,1.329+.054*s*cos(2*a)];
    beam(hand,[.672,s*.267,.346],.04,trim);return {hand};
  };
},24,15,2.75);
define('pistol_squats cossack_squats split_squat','quads','glutes','Lower over the working leg.','Drive through the planted foot.',({id,p,q,db,bench})=>{
  if(id==='pistol_squats'){
    squat(p,q);p.tilt+=.354*q;
    p.leg=(s,h)=>s<0?{foot:add(h,[.853,0,.091]),angle:-1.341}:stance(.123)(s);
    reach(p,.606,.025,-.118);return;
  }
  if(id==='split_squat'){
    p.hip=[0,0,.838-.324*q];p.tilt=.156+.216*q;
    bench([-.874,0,.398],[-.475,0,.398],.558);
    p.leg=s=>s<0?{foot:[.368,-.113,.085]}:{foot:[-.637,.112,.542],angle:1.696,pole:[.34,0,-1]};
    p.arm=(s,sh)=>{const hand=add(sh,[-.021,.112*s,-.621]);db(hand,X);return {hand};};return;
  }
  p.hip=[-.196*q,-.403*q,.818-.426*q];p.tilt=.092+.418*q;
  p.leg=s=>({foot:[0,.554*s,.085],toe:s*.727,pole:[1,s*.78,0],angle:s>0?-.65*q:0});
  reach(p,.499,0,-.211);
},56,14,3.5);
define('db_lunges lunge_matrix','quads glutes','abs','Step out and bend the knees.','Drive through the front foot.',({id,p,t,db})=>{
  const matrix=id==='lunge_matrix',n=matrix?3:2,k=Math.floor(t*n),u=t*n-k;
  const f=keys(u,[0,0],[.272,1],[.706,1],[1,0]),down=sin(PI*u)**2;
  const swing=sin(2*PI*u)**2;
  const lead=matrix||k===0?-1:1;
  const shift=matrix&&k===1?[0,-.678,0]:[matrix&&k===2?-.786:.786,0,0];
  p.hip=add(times(shift,.485*f),[-.036*down,0,.944-.407*down]);p.tilt=.219*down;
  if(!matrix)p.hip[0]=0;
  p.leg=s=>{
    const front=s===lead,sideStep=matrix&&k===1;
    const foot=matrix?add([0,s*.149,.085],times(shift,front?f:0)):
      [(front?1:-1)*.39*f,s*.126,.085];
    const back=matrix&&k===2?front:!front;
    const angle=back&&!sideStep?1.098*down:0;
    foot[2]+=.127*sin(angle)+.086*swing*(front&&u<.5||!matrix&&!front&&u>.5?1:0);
    return {foot,angle,pole:[1,sideStep?s*.861:.046*s,-.251]};
  };
  if(matrix)reach(p,.421,-.135,-.097);
  else p.arm=(s,sh)=>{const hand=add(sh,[0,s*.118,-.622]);db(hand,X);return {hand};};
},34,13,6);
define('step_ups box_step_ups','quads glutes','calves','Plant the whole foot on the step.','Stand tall. Step down with control.',({id,p,q,box})=>{
  const h=id==='step_ups'?.217:.431;
  const rise=ease((q-.316)/.638);
  box([.536,0,h/2],[.571,.681,h],iron);box([.536,0,h-.01],[.573,.684,.021],trim);
  p.hip=[.464*rise,0,.932+rise*h];p.tilt=.285*sin(q*PI);
  p.leg=s=>{
    const f=s<0?clamp(q/.325):clamp((q-.476)/.524);
    return {foot:[.448*ease((f-.22)/.78),s*.127,.085+h*ease(f/.64)+.091*sin(PI*f)]};
  };
  p.arm=(s,sh)=>({hand:add(sh,[.279*s*sin(PI*q)+.101,.041*s,-.453])});
},27,11,4);
define('jump_squats box_jumps broad_jump burpee_box_jumps','quads glutes','calves','Load the hips. Swing the arms.','Land softly with bent knees.',({id,p,t,box})=>{
  const burpee=id==='burpee_box_jumps',raised=id.includes('box'),travel=raised?.774:id==='broad_jump'?1.094:0;
  const h=raised?.413:0;
  if(raised){box([.938,0,h/2],[.709,.673,h],iron);box([.938,0,h-.012],[.719,.681,.025],trim);}
  const u=burpee?clamp((t-.478)/.522):t;
  const d=keys(u,[0,0],[.202,.768],[.325,0],[.487,.203],[.646,.655],[.885,0]);
  const f=clamp((u-.332)/.294),flight=4*f*(1-f);
  const x=travel*f,z=h*f+flight*.312;
  squat(p,d);p.hip=add(p.hip,[x,0,z]);
  p.leg=s=>({foot:[x,s*.156,.085+z+flight*(h+.023)],angle:.331*flight});
  const a=keys(u,[0,.088],[.19,-.975],[.402,2.286],[.656,1.236],[.94,.071]);
  reach(p,.611*sin(a),.059,-.608*cos(a));
  if(burpee&&t<.478){
    const r=1-abs(t/.239-1);
    p.hip=keys(r,[0,[0,0,.944]],[.416,[-.161,0,.493]],[.751,[-.285,0,.487]],[1,[-.285,0,.184]]);
    p.tilt=keys(r,[0,.063],[.416,1.419],[.75,1.233],[1,1.531]);
    const kick=ease((r-.414)/.336);
    p.leg=s=>({foot:[-1.139*kick,.175*s,.085+.113*kick+.174*sin(kick*PI)],angle:kick*1.211,pole:[1,s*.531,-.44]});
    p.arm=(s,sh)=>({hand:limit(sh,mix(add(sh,[.079,.054*s,-.612]),[.264,.268*s,.054],ease(r/.416)),.64),pole:[-1,s*.4,.062]});
  }
},19,11,4);
define('ball_slams','abs','delts','Reach up with the ball.','Drive down and collect the ball.',({p,t,ball})=>{
  const f=keys(t,[0,1],[.329,0],[.482,0],[.793,1]);
  squat(p,f);p.tilt+=.598*f;
  const a=keys(t,[0,-1.244],[.154,.352],[.344,1.392],[.48,1.392],[.598,-.664],[.8,-1.244]);
  p.arm=(s,sh)=>{
    const c=[sh[0]+.557*cos(a),0,sh[2]+.571*sin(a)];
    if(s>0)ball(t>.597&&t<.793?[.426,0,max(.154,.917-11*(t-.597))]:c,.149,iron);
    return {hand:side(c,s*.134),pole:[-.154,s,-1]};
  };
},27,11,3.625);
define('battle_ropes','delts','abs','Hold a steady athletic stance.','Alternate the arms in waves.',({p,a,rod})=>{
  squat(p,.39+.03*cos(4*a),.238);
  p.arm=(s,sh)=>{
    const hand=add(sh,[.382,s*.14,-.261+s*.241*sin(3*a)]);
    const wave=u=>[hand[0]+u*2.526,hand[1]*(1-u),.032+(1-u)*(hand[2]-.032-s*.241*sin(3*a)+s*.241*sin(3*a-13*u))];
    for(let i=0;i<50;i++)rod(wave(i/50),wave((i+1)/50),.024,iron);
    return {hand};
  };
},36,17,3);

// Obstacle course and loaded movement
define('sled_push sled_pull','quads glutes','abs','Take short, deliberate steps.','Keep tension through the handles.',({p,id,a,beam,disk,rod})=>{
  const push=id==='sled_push',x=push?1.096:1.42;
  walk(p,push?2*a:-2*a,.256,.105,0,push?.746:.818);
  p.tilt=push?.869:-.196;
  for(const s of sides){
    beam([x-.384,s*.287,.041],[x+.386,s*.287,.041],.082,iron);
    beam([x-.321,s*.287,.029],[x-.321,s*.287,push?1.213:.262],.052,steel);
  }
  beam([x,-.29,.101],[x,.29,.101],.099,iron);
  rod([x,0,.12],[x,0,.681],.026,steel);
  for(let i=0;i<4;i++)disk([x,0,.183+.066*i],Z,.218,.066,i%2?iron:trim);
  p.arm=(s,sh)=>{
    const hand=push?[x-.321,s*.287,1.074]:add(sh,[.503+.104*s*cos(2*a),s*.047,-.174]);
    if(!push)rod(hand,[x-.321,s*.287,.198],.012,pad);
    return {hand,pole:[-.683,s*.247,-1]};
  };
  if(push){
    p.hip[0]=-.196;
    const leg=p.leg;
    p.leg=s=>{const l=leg(s);l.foot[0]-=.417;l.foot[2]+=.093;l.angle=.797;return l;};
  }
},23,12,3.625);
define('tire_flip','glutes quads','back','Lift through the legs and hips.','Move forward and push the tire over.',({p,t,rod,disk,box})=>{
  const u=keys(t,[0,0],[.513,.377],[.783,.584],[.964,1]);
  const a=PI*u,n=[sin(a),0,cos(a)],r=[cos(a),0,-sin(a)];
  const center=[1.245-.557*cos(a)+.154*sin(a),0,.557*sin(a)+.154*abs(cos(a))];
  disk(center,n,.542,.303,sole);disk(center,n,.31,.314,pad);
  disk(center,n,.267,.318,iron);
  for(let j=0;j<28;j++){
    const v=j*PI/14;
    const dir=add(times(r,cos(v)),[0,sin(v),0]);
    box(add(center,times(dir,.541)),[.091,.042,.277],iron,n,dir);
  }
  const rise=ease(u/.339),advance=ease((u-.262)/.517);
  squat(p,1-rise);
  p.hip=add(p.hip,[1.016*advance+.222+.091*sin(u*PI),0,-.078*sin(u*PI)]);p.tilt+=.31*(1-rise)+.361*advance;
  p.leg=s=>({foot:[.002+.895*ease((u-(s<0?.212:.414))/.309),s*.224,.085+.092*sin(PI*clamp((u-(s<0?.212:.414))/.309))]});
  p.arm=(s,sh)=>{
    const contact=add(center,times(r,-.497),[0,.237*s,0]);
    const hand=mix(add(contact,times(n,.028)),add(sh,[.587,s*.057,-.14]),ease((u-.498)/.186));
    return {hand:limit(sh,hand,.675)};
  };
},17,19,4.3125);
define('rope_climb','back','biceps grip','Draw the knees up toward the rope.','Stand on the foot lock. Reach higher.',({p,t,rod})=>{
  const rise=keys(t,[0,0],[.312,0],[.656,1]);
  p.hip=[-.174,0,1.039+.538*rise];
  rod([0,0,.024],[0,0,2.973],.024,trim);p.tilt=-.051;
  p.arm=s=>({hand:[0,s*.023,(s===1?2.121:1.934)+.542*ease((t-(s>0?.575:.722))/.244)],pole:[-.73,s,-1]});
  p.leg=s=>({foot:[s*.021,s*.048,.229+.546*ease(t/.336)],pole:[1,s*.391,0]});
},-29,10,3.8125);
define('wall_climb','back','quads','Reach over the top edge.','Press up and bring one knee over.',({p,q,box})=>{
  box([.179,0,1.004],[.164,1.029,2.008],trim);
  box([.179,0,1.997],[.211,1.079,.066],iron);
  p.hip=[-.186+.149*q,0,1.053+1.032*q];p.tilt=-.095+.656*q;
  p.arm=s=>({hand:[.121,s*.267,2.045],pole:[-.553,s,-.953+q]});
  p.leg=(s,h)=>{
    const swing=s<0?ease((q-.659)/.341):0;
    return {foot:[-.104+.661*swing,s*.154,h[2]-.761+.798*swing],pole:[-.436,s,.267],angle:-.592};
  };
},-32,14,4.6875);
define('monkey_bars','back','grip','Swing toward the next bar.','Reach one hand at a time.',({p,t,a,rod,beam})=>{
  const x=.854*t;p.hip=[x-.091*sin(a*2),0,1.145+.062*sin(2*a)**2];p.tilt=.179*sin(2*a);
  for(const s of sides)beam([-.511,s*.49,2.272],[1.346,s*.49,2.272],.041,iron);
  for(let j=-1;j<4;j++)rod([.427*j+.216,-.49,2.272],[.427*j+.216,.49,2.272],.023,steel);
  p.arm=s=>{
    const u=clamp(t*2-(s>0?1:0));
    return {hand:[(s>0?0:-.427)+.854*ease(u)+.216,.243*s,2.272-.146*sin(PI*u)],pole:[-.486,s,-.772]};
  };
  p.leg=(s,h)=>({foot:add(h,[.422*sin(2*a),0,-.826+.119*sin(2*a)**2]),angle:.629});
},-29,12,3.5625);

// Mobility and stretches show a transition into the position. The loop is not a timer.
define('dynamic_stretching arm_circles pvc_pass_throughs','delts','traps','Use a smooth, comfortable arc.','Keep the ribs steady.',({id,p,a,q,rod})=>{
  const pvc=id==='pvc_pass_throughs',combo=id==='dynamic_stretching';
  if(combo)p.leg=(s,h)=>s>0?stance(.128)(s):{foot:add(h,polar(-.857,.916*sin(a))),angle:.916*sin(a)};
  p.arm=(s,sh)=>{
    const f=pvc?2.653-5.039*q:a*2;
    const d=pvc?.467:combo?.404:.318;
    const hand=add(sh,[d*sin(f),s*sqrt(.629**2-d*d),d*cos(f)]);
    if(pvc&&s>0)rod(side(hand,-2*hand[1]-.101),side(hand,.101),.017,light);
    return {hand,pole:[0,s,-1]};
  };
},42,16,4);
define('samson_stretch hip_flexor_stretch','quads','glutes','Settle into a half-kneeling lunge.','Keep the pelvis steady as you shift.',({id,p,q})=>{
  p.hip=[.158*q,0,.51-.035*q];p.tilt=-.051;
  p.leg=s=>s<0?{foot:[.533,-.158,.085]}:{foot:[-.504,.112,.174],knee:[-.081,.108,.075],angle:1.517};
  p.arm=(s,sh)=>id==='samson_stretch'?{hand:add(sh,[-.064*q,-.148*s,.602]),pole:[0,s,0]}:
    {hand:add(p.hip,[.069,.157*s,.075])};
},24,13,4.5);
define('pigeon_pose hip_90_90 glute_stretch_seated adductor_stretch hamstring_stretch seated_calf_stretch','glutes','inner',
  'Settle into the starting position.','Ease back out of the stretch.',({id,p,q,rod})=>{
    const pigeon=id==='pigeon_pose',crossed=id==='glute_stretch_seated',wide=id==='adductor_stretch',rot=id==='hip_90_90',calf=id==='seated_calf_stretch';
    p.hip=[0,0,.139];p.tilt=(pigeon?.36:crossed?-.387:.04)+(crossed?.266:calf?.527:.816)*q;
    p.leg=(s,h)=>{
      if(pigeon||rot){
        if(s<0)return {knee:[.376,-.302,.096],foot:[.309,.125,.089],toe:1.618,angle:-.793};
        if(rot)return {knee:[-.061,.519,.101],foot:[-.49,.476,.091],toe:3.12,angle:-1.225};
        return {foot:[-.856,.191,.096],angle:2.933,pole:[0,.991,.008]};
      }
      if(crossed)return s<0?{knee:[.223,-.373,.401],foot:[.451,.024,.538],toe:1.22}:
        {foot:[.719,.163,.084]};
      return {foot:add(h,[wide?.527:.856,wide?s*.682:s*.027,-.046]),toe:wide?s*.906:0,angle:calf?-.898-.654*q:-1.477};
    };
    p.arm=(s,sh)=>{
      const hand=crossed?[-.328,s*.236,.057]:calf?[.503,s*.166,.346]:[.237+.513*q,s*(wide?.23:.286),.067+.089*(1-q)];
      if(calf)rod(hand,[.927,s*.122,.194],.012,accent);
      return {hand,pole:[-.443,s,-.36]};
    };
  },41,29,4.5);
define('shoulder_stretch','delts','traps','Reach across the chest.','Support the arm above the elbow.',({p,q})=>{
  p.arm=(s,sh)=>s<0?{hand:add(sh,[.46-.273*q,.412+.179*q,0]),pole:[1,0,0]}:
    {hand:[.249,-.102,1.519],pole:[.649,.11,-1]};
},61,17,3.8125);
function allFours(p){
  p.hip=[0,0,.531];p.tilt=1.312;
  p.arm=s=>({hand:[.502,.187*s,.054],pole:[-1,.195*s,.17]});
  p.leg=s=>({foot:[-.41,.133*s,.105],knee:[.017,.131*s,.094],angle:2.868});
}
define('thoracic_rotation bird_dog fire_hydrants cat_cow child_pose','back','abs','Set the hands and knees.','Move slowly and return to center.',({id,p,q})=>{
  allFours(p);
  const leg=p.leg,arm=p.arm;
  if(id==='bird_dog'){
    p.leg=(s,h)=>s<0?{foot:mix(leg(s).foot,add(h,[-.854,0,-.014]),q),pole:[0,0,-1],angle:2.569-.902*q}:leg(s);
    p.arm=(s,sh)=>s>0?{hand:add(sh,[.621*sin(q*1.54),0,-.607*cos(q*1.54)]),pole:[-.721,0,-1]}:arm(s);
  }
  if(id==='fire_hydrants'){
    p.leg=(s,h)=>{
      if(s>0)return leg(s);
      const knee=add(h,[0,-.434*sin(1.344*q),-.434*cos(1.344*q)]);
      return {knee,foot:add(knee,[-.431,0,.017]),angle:2.51};
    };
  }
  if(id==='cat_cow'){
    p.curve=.095-.204*q;p.tilt=1.29+.051*q;
    p.headDir=polar(1,.864+1.191*q);
  }
  if(id==='child_pose'){
    p.hip=[-.304*q,0,.529-.306*q];p.tilt=1.311+.366*q;
    p.leg=s=>({foot:[-.437,s*.151,.089],knee:[.016,s*.154,.092],angle:2.982});
    p.arm=s=>({hand:[.514+.252*q,s*.212,.054],pole:[-.312,s*.275,.026]});
  }
  if(id==='thoracic_rotation'){
    p.twist=-1.175*q;p.pelvis=Y;p.hip[2]-=.149*q;
    p.arm=(s,sh)=>s<0?{hand:add(sh,[.168,.081,.038]),pole:[0,-1,-.694+1.383*q]}:arm(s);
  }
},-29,18,4);
define('clam_shells','glutes','','Stack the hips with knees bent.','Open the top knee. Keep feet together.',({p,q})=>{
  p.hip=[0,0,.188];p.up=[-1,0,0];p.across=[0,0,1];p.headDir=[-1,0,0];
  p.leg=(s,h)=>({knee:add(h,[.277,-.323+.121*q*(s>0),s>0?.251*q:0]),foot:[.611,-.216,.21+.064*s],shoeSide:Z,shoeUp:[-.411,.912,0]});
  p.arm=(s,sh)=>s>0?{hand:[-.146,-.252,.06],pole:[-.709,-1,0]}:{hand:add(sh,[-.621,-.125,.076])};
},-18,23,3.625);
define('calf_stretch_wall tibialis_raise calf_raise_bodyweight ankle_circles','calves','','Move at the ankle.','Return slowly with control.',({id,p,q,a,box})=>{
  const wall=id==='calf_stretch_wall',shin=id==='tibialis_raise',circle=id==='ankle_circles';
  if(wall){
    box([.817,0,.911],[.052,1.142,1.822],trim);
    p.hip=[0,0,.818-.03*q];p.tilt=.391+.158*q;
    p.arm=s=>({hand:[.763,.25*s,1.314],pole:[-.1,s,-1]});
    p.leg=s=>({foot:[s<0?-.36:.405,s*.145,.089]});
  }else if(shin){
    box([-.183,0,.938],[.043,.933,1.876],trim);p.hip=[0,0,.891];p.tilt=-.079;
    p.leg=s=>({foot:[.352,s*.134,.086+.024*q],angle:-.53*q});
  }else if(circle){
    p.leg=s=>s<0?{foot:[.349,-.197,.335],angle:.373*sin(a),toe:.447*cos(a)}:stance(.132)(s);
  }else{
    p.hip=[0,0,.949+.093*q];
    p.leg=s=>({foot:[.072*q,.123*s,.085+.093*q],angle:.579*q});
  }
},19,9,3.1875);
define('quad_stretch','quads','','Stand tall with the knees close.','Hold the ankle behind the hip.',({p,q})=>{
  p.tilt=-.122;
  p.leg=s=>s<0?{knee:[.046-.091*q,-.113,.519],foot:[-.239,-.126,.846+.061*q],angle:2.03}:stance(.12)(s);
  p.arm=(s,sh)=>s<0?{hand:[-.239,-.126,.846+.061*q]}:{hand:add(sh,[.192,.585,0])};
},-22,12,4);
define('knee_circles wall_sit terminal_knee_ext banded_lateral_walk','quads','glutes','Keep the feet grounded.','Move steadily through the range.',({id,p,a,q,box,rod})=>{
  if(id==='wall_sit'){
    box([-.179,0,.969],[.047,1,1.938],trim);
    p.hip=[-.022,0,.899-.381*ease(q*2.174)];p.leg=stance(.16,.407);reach(p,.394,-.137,-.259);
  }else if(id==='knee_circles'){
    p.hip=[-.124,0,.791+.038*cos(a)];p.tilt=.724;
    p.leg=s=>({foot:[0,.083*s,.085],pole:[1,.633*sin(a),0]});
    p.arm=s=>({hand:[.153,.102*s+.12*sin(a),.549]});
  }else if(id==='terminal_knee_ext'){
    p.hip=[0,0,.88+.069*q];p.leg=stance(.144);
    rod([.973,-.156,0],[.973,-.156,.684],.024,steel);
    rod([.973,-.156,.481],[.134*(1-q),-.153,.481],.018,accent);
  }else{
    squat(p,.327);p.hip[1]=.146*q;
    p.leg=s=>{
      const foot=[0,.199*s+(s>0?.308*q:0),.084+.062*abs(sin(a))*(s>0)];
      if(s>0)rod([0,-.202,.214],[0,.195+.286*q,.214],.016,accent);
      return {foot,pole:[1,.326*s,0]};
    };
    reach(p,.334,-.13,-.079);
  }
},53,14,3.875);

define('band_pull_apart','traps','delts','Hold the band at shoulder height.','Open the arms to stretch the band.',({p,q,rod})=>{
  p.arm=(s,sh)=>{
    const a=.144+1.267*q;
    const hand=add(sh,[.627*cos(a),s*.627*sin(a),0]);
    if(s>0)rod(hand,side(hand,-2*hand[1]),.014,accent);
    return {hand,pole:[-.33,s,-.206]};
  };
},-48,17);
define('shoulder_ext_rotation shoulder_int_rotation','delts','traps','Keep the elbow near your ribs.','Rotate the forearm against the band.',({id,p,q,rod})=>{
  const ext=id==='shoulder_ext_rotation',u=ext?q:1-q;
  const mount=[.327,ext?.638:-.914,1.156];
  rod(mount,[mount[0],mount[1],.038],.023,trim);
  p.arm=(s,sh)=>{
    if(s>0)return {hand:[0,.262,.859]};
    const elbow=add(sh,[.019,-.061,-.302]),a=1.73*u-.729;
    const hand=add(elbow,[.326*cos(a),-.326*sin(a),0]);
    rod(mount,hand,.012,accent);return {hand,elbow};
  };
},68,23,3.8125);
define('wall_angels','delts','traps','Stand with your back to the wall.','Slide the arms up and down.',({p,q,box})=>{
  box([-.172,0,1.073],[.045,1.422,2.146],trim);
  p.arm=(s,sh)=>{
    const elbow=add(sh,[-.069,s*.292*cos(1.685*q-.509),.292*sin(1.685*q-.509)]);
    return {elbow,hand:add(elbow,[0,-.036*s,.323])};
  };
},66,10,4.3125);
define('chest_doorway_stretch','chest','delts','Rest the forearm against the frame.','Shift forward gently.',({p,q,beam})=>{
  beam([0,-.515,0],[0,-.515,2.029],.083,trim);
  p.hip=[.148*q,0,.899];p.leg=s=>({foot:[s*.242,s*.139,.086]});p.tilt=.115*q;
  p.arm=(s,sh)=>s<0?{hand:[-.041,-.435,1.731],elbow:[-.041,-.435,1.412]}:
    {hand:add(sh,[0,.089,-.608])};
},46,14,4.3125);
define('cobra_stretch superman_hold','back','glutes','Begin face down.','Lift with control and lower slowly.',({id,p,q})=>{
  const cobra=id==='cobra_stretch';
  const f=ease(q*1.296);
  p.hip=[0,0,.144];p.tilt=1.543-(cobra?.968:.29)*f;
  p.leg=(s,h)=>({foot:add(h,[-.852,.045*s,-.023+(cobra?0:.207*f)]),angle:2.92,pole:[0,0,-1]});
  if(cobra){
    p.headDir=polar(1,1.453-1.327*f);
    p.arm=s=>({hand:[.366,s*.272,.055],pole:[-1,.58*s,.36]});
  }else reach(p,.609,.123,-.04+.136*f);
},-19,13,4.3125);
define('lat_stretch','back','delts','Reach overhead.','Lean gently to the side.',({p,q})=>{
  p.roll=.461*q;p.pelvis=Y;
  p.arm=(s,sh)=>s<0?{hand:add(sh,[.036,.421*q,.618-.157*q]),pole:[0,-1,0]}:{hand:[.036,.172,.938]};
},-57,14,4.25);
define('wrist_circles wrist_flexor_stretch','grip','','Hold the forearm steady.','Move the hand gently at the wrist.',({p,id,q,a})=>{
  const flex=id==='wrist_flexor_stretch';
  p.arm=(s,sh)=>{
    const elbow=add(sh,[.299,0,-.048]);
    const wrist=add(elbow,[.261,0,0]);
    const hand=add(wrist,flex?[.081*cos(1.351*q),0,-.081*sin(1.351*q)]:[.058,.053*cos(a),.054*sin(a)]);
    if(flex&&s>0)return {hand:add(hand,[-.034,-.31,-.055]),pole:[.239,1,-1]};
    return {hand,elbow,wrist};
  };
},37,19,3.125);
define('neck_stretch','traps','','Relax the shoulders.','Tilt the head gently to one side.',({p,q})=>{
  p.headDir=[0,-sin(.499*q),cos(.499*q)];
},64,11,4.125);

// Stationary inchworm. Alternate the hands on the way out and walk back to the feet.
define('inchworm','abs delts','hams','Fold forward. Walk the hands out.','Pause in plank. Walk back and stand.',({p,t})=>{
  const progress=1-abs(2*t-1);
  const fold=ease(progress/.3),walk=clamp((progress-.3)/.64);
  const heel=ease(walk);
  const footAngle=1.21*heel;
  const footX=.193*(1-cos(footAngle))-.079*sin(footAngle);
  const footZ=.085*cos(footAngle)+.193*sin(footAngle);
  const hipX=-.119*fold+1.005*walk;
  const hipZ=.949-.164*fold-.323*walk**3;
  p.hip=[hipX,0,hipZ];
  p.tilt=fold*Math.acos((.629+.039*walk-hipZ)/.505);
  p.leg=s=>({foot:[footX,.133*s,footZ],angle:footAngle,pole:[1,.121*s,-.423]});
  p.arm=(s,sh)=>{
    const delay=s<0?0:1;
    let advance=0,up=0;
    for(let i=0;i<3;i++){
      const step=clamp(6*walk-2*i-delay);
      advance+=ease(step)/3;
      up+=sin(PI*step);
    }
    const hand=[sh[0]*(1-fold)+fold*(.356+1.002*advance),s*.218,
      sh[2]-(.617-.041*fold+.039*walk)+.098*up];
    return {hand,pole:[-.74,s*.741,.186]};
  };
},22,13,7.5);
