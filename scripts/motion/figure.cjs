const {X,Y,Z,add,sub,dot,cross,times,unit,mix,side,clamp}=require('./studio.cjs');
const {sin,cos,PI,sqrt,max,min}=Math;
const clay=0xbfcfde,light=0xdde8f2,navy=0x526781,trim=0x7b93ab,iron=0x323e50,
  steel=0x93adc4,sole=0x253142,pad=0x192536,accent=0x28b4ce,red=0xff4434,gold=0xffa12d;
const polar=(d,a)=>[d*sin(a),0,d*cos(a)];
const sides=[-1,1];
function joint(a,b,pole,len=.435,end=len){
  const v=sub(b,a),n=unit(v),d=max(.001,sqrt(dot(v,v)));
  const h=min(len,(d*d+len*len-end*end)/(2*d));
  const bend=unit(sub(pole,times(n,dot(n,pole))));
  return add(a,times(n,d>=len+end?d*len/(len+end):h),times(bend,sqrt(max(0,len*len-h*h))));
}
function figure(stage,p,main,assist){
  const {ball,rod,oval,box}=stage;
  const {hip,tilt=0,twist=0,roll=0}=p;
  const vertical=p.up||polar(1,tilt);
  const across=p.across||[cos(tilt)*sin(twist),cos(twist),-sin(tilt)*sin(twist)];
  const front=unit(cross(across,vertical));
  const up=add(times(vertical,cos(roll)),times(across,sin(roll)));
  const lat=unit(cross(up,front));
  const waist=add(hip,times(up,.185),times(front,p.curve||0));
  const shoulder=p.shoulder||add(hip,times(up,.505));
  const color=(name,fallback)=>main.includes(name)?red:assist.includes(name)?gold:fallback;
  const patch=(name,pos,r,axis=up,y=lat)=>{if(color(name))oval(pos,r,color(name),axis,y);};
  function muscle(a,b,r,width,c,y=Y){
    const v=sub(b,a);oval(mix(a,b,.5),[r,width,sqrt(dot(v,v))*.5],c,v,y);
  }
  const pelvis=p.pelvis||across;
  oval(hip,[.117,.166,.14],navy,up,pelvis);
  muscle(add(hip,times(up,-.045)),add(waist,times(up,.17)),.103,.137,clay,lat);
  oval(add(hip,times(up,.087)),[.111,.145,.038],navy,up,lat);
  const ribs=mix(waist,shoulder,.58);
  oval(ribs,[.129,.19,.221],light,sub(shoulder,waist),lat);
  patch('abs',add(waist,times(front,.089)),[.039,.084,.107]);
  const headDir=p.headDir||up;
  const neck=add(shoulder,times(headDir,.088));
  rod(shoulder,neck,.061,clay);
  const head=add(neck,times(headDir,.091),times(front,.018));
  const gaze=unit(cross(lat,headDir));
  oval(head,[.103,.086,.13],clay,headDir,lat);
  oval(add(head,times(gaze,.04),times(headDir,-.052)),[.064,.07,.074],clay,headDir,lat);
  oval(add(head,times(gaze,.1),times(headDir,-.016)),[.017,.016,.025],clay,headDir,lat);
  oval(add(head,times(headDir,.056),times(gaze,-.019)),[.106,.092,.089],sole,headDir,lat);
  oval(add(head,times(gaze,-.062)),[.055,.083,.094],sole,headDir,lat);
  for(const s of sides){
    ball(add(head,times(lat,.084*s)),.019,clay);
    const sh=add(shoulder,times(lat,.184*s));
    const thigh=add(hip,times(pelvis,.101*s));
    const leg=p.leg(s,thigh,sh),arm=p.arm(s,sh,thigh);
    const {foot,angle=0,toe=0}=leg,{hand}=arm;
    const pole=leg.pole||[1,s*.09,0];
    const knee=leg.knee||joint(thigh,foot,pole);
    const elbow=arm.elbow||joint(sh,hand,arm.pole||[-1,s*.21,-.34],.306,.329);
    if(stage.measure)stage.measure({sh,elbow,hand,thigh,knee,foot,head,waist,shoe:[angle,toe,0]});
    const pec=add(shoulder,times(lat,.085*s),times(up,-.068));
    patch('chest',add(pec,times(front,.098)),[.046,.086,.072]);
    patch('back',add(pec,times(front,-.097),times(up,-.046)),[.05,.081,.143]);
    patch('traps',add(shoulder,times(lat,.077*s),times(front,-.055)),[.038,.086,.065]);
    patch('obliques',add(waist,times(lat,.114*s)),[.071,.037,.097]);
    ball(sh,.086,color('delts',light));
    rod(sh,elbow,.048,clay);ball(elbow,.049,clay);
    muscle(mix(sh,elbow,.03),mix(sh,elbow,1.02),.061,.064,clay);
    const armAxis=unit(sub(elbow,sh));
    let armFront=unit(cross(armAxis,lat));
    if(dot(armFront,front)<0)armFront=times(armFront,-1);
    for(const d of sides){
      const off=times(armFront,.038*d);
      const name=d===1?'biceps':'triceps';
      if(color(name))muscle(add(mix(sh,elbow,.14),off),add(mix(sh,elbow,.94),off),.035,.052,color(name));
    }
    const wrist=arm.wrist||mix(elbow,hand,.84);
    rod(elbow,wrist,.034,clay);
    muscle(mix(elbow,hand,-.05),wrist,.049,.048,color('grip',clay));
    ball(wrist,.035,clay);rod(wrist,hand,.031,clay);
    oval(hand,[.045,.047,.064],light,sub(hand,wrist));
    ball(add(hand,times(lat,-.031*s)),.026,clay);
    const q=unit(sub(knee,thigh));
    let legFront=unit(cross(q,pelvis));
    if(dot(legFront,pole)<0)legFront=times(legFront,-1);
    const glute=add(thigh,times(front,-.044));
    oval(glute,[.087,.093,.106],color('glutes',navy),up,pelvis);
    rod(thigh,knee,.068,navy);
    muscle(mix(thigh,knee,-.24),mix(thigh,knee,1.09),.101,.093,navy,pelvis);
    for(const d of sides){
      const off=times(legFront,.06*d);
      const name=d===1?'quads':'hams';
      if(color(name))muscle(add(mix(thigh,knee,-.02),off),add(mix(thigh,knee,.93),off),.052,.08,color(name),pelvis);
    }
    patch('inner',add(mix(thigh,knee,.38),times(pelvis,-s*.061),times(legFront,.062)),[.069,.052,.158],q,pelvis);
    ball(knee,.072,navy);
    const calfDir=unit(cross(unit(sub(foot,knee)),pelvis));
    rod(knee,foot,.044,navy);
    muscle(mix(knee,foot,-.08),mix(knee,foot,.92),.069,.065,navy);
    for(const d of sides){
      const name=d===1?'shins':'calves',off=times(calfDir,.044*d);
      if(color(name))muscle(add(mix(knee,foot,.07),off),add(mix(knee,foot,.84),off),.038,.049,color(name));
    }
    rod(mix(knee,foot,.78),foot,.049,light);rod(mix(knee,foot,.77),mix(knee,foot,.8),.05,trim);
    const shoeUp=leg.shoeUp||[sin(angle)*cos(toe),sin(angle)*sin(toe),cos(angle)];
    const shoeSide=leg.shoeSide||[-sin(toe),cos(toe),0],dir=unit(cross(shoeSide,shoeUp));
    const center=add(foot,times(dir,.062),times(shoeUp,-.03));
    oval(center,[.141,.061,.056],light,shoeUp,shoeSide);
    box(add(center,times(shoeUp,-.043)),[.26,.108,.024],sole,shoeUp,shoeSide);
    for(let i=0;i<3;i++){
      const lace=add(center,times(dir,i*.019-.029),times(shoeUp,.053));
      rod(add(lace,times(shoeSide,-.027)),add(lace,times(shoeSide,.027)),.005,trim);
    }
  }
  if(p.finish)p.finish();
}
function gear(stage){
  const {oval,rod,box,beam,ball}=stage;
  function disk(p,n,r,w,c){rod(add(p,times(n,-w/2)),add(p,times(n,w/2)),r,c);}
  function db(h,n=Y){
    rod(add(h,times(n,-.176)),add(h,times(n,.176)),.017,steel);
    for(const s of sides){
      disk(add(h,times(n,s*.126)),n,.088,.078,iron);
      disk(add(h,times(n,s*.167)),n,.049,.01,trim);
    }
  }
  function bar(h,r=.176,trap=false){
    if(!trap)rod(side(h,-.97),side(h,.97),.017,steel);
    for(const s of sides){
      if(trap){
        const a=side(h,s*.34);
        for(const d of sides){
          const v=add(a,[d*.28,0,0]);
          rod(a,v,.017,steel);rod(v,add(h,[d*.39,0,0]),.019,steel);
        }
        rod(a,side(h,s*.96),.022,steel);
      }
      disk(side(h,s*.716),Y,r,.066,iron);
      disk(side(h,s*.75),Y,r*.78,.012,sole);
      disk(side(h,s*.757),Y,r*.36,.016,trim);
      disk(side(h,s*.83),Y,.03,.222,steel);
    }
  }
  function kb(h,d=[0,0,-1],n=Y){
    const bell=add(h,times(d,.16));
    ball(bell,.104,iron);
    for(const s of sides){
      const corner=add(h,times(n,.086*s));
      rod(h,corner,.015,steel);rod(corner,add(bell,times(n,.071*s)),.016,steel);
    }
    disk(bell,n,.043,.202,trim);
  }
  function bench(a,b,w=.314){
    const mid=mix(a,b,.5),axis=sub(b,a);
    box(mid,[.078,w,Math.hypot(...axis)],pad,axis);
    for(const t of [.16,.84]){
      const pos=mix(a,b,t),base=[pos[0],pos[1],.033];
      beam(pos,base,.077,iron);beam(side(base,-.235),side(base,.235),.063,iron);
    }
  }
  function cable(h,a){
    rod(h,a,.007,pad);disk(a,Y,.056,.033,iron);disk(a,Y,.021,.04,accent);
    beam([a[0],a[1],.04],[a[0],a[1],max(.3,a[2]+.12)],.057,trim);
    beam([a[0]-.15,a[1],.02],[a[0]+.15,a[1],.02],.04,iron);
  }
  return {db,bar,kb,disk,bench,cable};
}
module.exports={figure,gear,sides,polar,joint,clay,light,navy,trim,iron,steel,sole,pad,accent,red,gold};
