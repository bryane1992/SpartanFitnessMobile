# Blender 3.4, headless. Generate the ascending half of a reversible rep.
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent))
from form_studio import *
out=Path('.expo/hip')
out.mkdir(exist_ok=True,parents=True)
box((-.155,0,.38),(.31,1.02,.08),rubber,.021)
box((-.155,0,.332),(.267,.96,.022),trim,.007)
box((-.155,0,.292),(.079,.91,.065),steel)
for side in (-1,1):
    y=.36*side
    box((-.155,y,.17),(.072,.068,.284),steel)
    box((-.155,y,.043),(.402,.065,.065),steel)
    for x in [-.332,.022]:box((x,y,.037),(.071,.081,.074),rubber)
    rod(V((-.155,y-.04,.29)),V((-.155,y+.04,.29)),.014,light,6)
static=set(sc.objects)
def pose(i):
    t=(1-cos(pi*i/32))/2
    angle=.66*(1-t)
    u=X*cos(angle)-Z*sin(angle)
    v=X*sin(angle)+Z*cos(angle)
    shoulder=.42*Z+.109*v
    hip=shoulder+.475*u
    form(shoulder,hip,[(-.14,.054,.121),(-.055,.11,.182),(.13,.124,.195),(.42,.109,.159),(.69,.091,.136),(.82,.103,.143),(.88,.11,.15)],light)
    form(shoulder,hip,[(.73,.104,.144),(.79,.116,.152),(.99,.114,.159),(1.13,.079,.14),(1.2,.025,.083)],pants)
    form(shoulder,hip,[(.735,.107,.145),(.755,.115,.15),(.79,.117,.153)],trim)
    # Chin remains tucked as the torso rotates around the edge of the pad.
    tilt=.48+.58*angle
    face=X*sin(tilt)+Z*cos(tilt)
    crown=-X*cos(tilt)+Z*sin(tilt)
    head=shoulder-.192*u+.052*v
    rod(shoulder,head,.059,skin)
    oval(head,(.099,.084,.121),skin,crown)
    oval(head+.036*crown-.018*face,(.098,.087,.096),hair,crown)
    oval(head-.058*crown+.033*face,(.07,.066,.062),skin,crown)
    oval(head+.094*face-.014*crown,(.015,.013,.024),skin,crown)
    rod(head+.101*face-.056*crown-Y*.019,head+.101*face-.056*crown+Y*.019,.0025,hair)
    # Seat the padded handle above the hip crease, outside the rotating thighs.
    load=hip+(.142+.033*(1-t))*Z-(.021+.048*(1-t))*X
    rod(load-.139*Y,load+.139*Y,.036,trim)
    rod(load-.203*Y,load+.203*Y,.019,steel)
    for side in (-1,1):
        s=side*Y
        oval(head+s*.085,(.018,.015,.026),skin,crown)
        eye=head+s*.039+.089*face+.009*crown
        oval(eye,(.004,.011,.003),hair,crown)
        rod(eye+.012*crown-.013*Y,eye+.012*crown+.013*Y,.004,hair)
        # Two-link inverse kinematics. Ankle and foot remain fixed.
        h=hip+.088*s
        foot=.911*X+.144*s+.082*Z
        d=foot-h
        D=d.length
        a=(.436**2-.447**2+D*D)/(2*D)
        k=h+d.normalized()*a+d.cross(Y).normalized()*sqrt(.436**2-a*a)
        assert abs((h-k).length-.436)<.0001 and abs((foot-k).length-.447)<.0001
        if i==32: assert abs(k.x-foot.x)<.005 and abs(k.z-h.z)<.005
        form(h,k,[(-.11,.061,.068),(.045,.103,.086),(.28,.099,.089,.012),(.55,.08,.076,.014),(.83,.059,.061),(.99,.056,.055),(1.07,.029,.043)],pants)
        oval(h-.046*u-.031*v,(.095,.087,.104),red,u)
        oval(h.lerp(k,.44)-(k-h).cross(Y).normalized()*.052+.027*s,(.038,.052,.143),orange,k-h)
        oval(k,(.051,.052,.057),pants)
        form(k,foot,[(-.04,.041,.044),(.1,.058,.055),(.33,.059,.054,-.013),(.51,.048,.042,-.012),(.8,.029,.033),(.97,.032,.033)],pants)
        rod(foot,foot+.203*(k-foot),.036,light)
        rod(foot+.16*(k-foot),foot+.18*(k-foot),.0365,trim)
        box(foot+.062*X-.065*Z,(.263,.106,.034),light,.014)
        box(foot+.059*X-.078*Z,(.26,.105,.008),rubber,.003)
        form(foot-.065*X-.023*Z,foot+.19*X-.023*Z,[(0,.016,.04),(.08,.047,.05,.009),(.39,.049,.049,.01),(.66,.024,.056),(.99,.024,.048,-.005),(1.02,.011,.024,-.01)],light)
        for j in range(3):
            p=foot+X*(.052+j*.018)+(.021-j*.005)*Z
            rod(p-.032*Y,p+.032*Y,.005,trim)
        # Both palms stabilize the near and far dumbbell heads.
        cap=load+.187*s
        rod(cap-.051*s,cap+.051*s,.091,rubber,8,.008)
        rod(cap+.05*s,cap+.055*s,.065,steel,8)
        rod(cap+.054*s,cap+.059*s,.037,rubber,8)
        palm=cap+.078*Z-.048*X
        arm=shoulder+.188*s+.03*v
        reach=palm-arm
        lateral=(s-reach.normalized()*s.dot(reach.normalized())).normalized()
        elbow=(arm+palm)/2+lateral*sqrt(.302**2-(reach.length/2)**2)
        oval(arm,(.07,.064,.075),skin,u)
        form(arm,elbow,[(0,.056,.059),(.17,.07,.066),(.45,.055,.054),(.72,.05,.05),(.97,.035,.038)],skin)
        oval(elbow,(.039,.038,.04),skin)
        form(elbow,palm,[(0,.037,.036),(.2,.049,.044),(.5,.037,.036),(.83,.025,.031),(1,.024,.033)],skin)
        oval(palm,(.026,.041,.047),skin,X)
        for j in range(4):
            p=palm+.021*X+(j-1.5)*.017*Y+.017*Z
            tip=p+(.057-.003*abs(j-1))*X-.004*Z
            rod(p,tip,.009,skin)
            rod(tip,tip+.018*X-.016*Z,.0085,skin)
    render(out,i,static)
for i in map(int,sys.argv[sys.argv.index('--')+1:]): pose(i)
