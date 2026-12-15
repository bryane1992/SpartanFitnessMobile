# Render selected frames of the GritOS exercise rig in Blender.
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent))
from form_studio import *
from mathutils import Quaternion
args=sys.argv[sys.argv.index('--')+1:]
mode=args[0]
bench=mode=='bench'
swing=mode=='swing'
wall=mode=='wall'
burpee=mode=='burpee'
out=Path('.expo')/mode
out.mkdir(exist_ok=True,parents=True)
sc.render.resolution_x=840
sc.render.resolution_y=720
sc.cycles.samples=4
verify='--verify' in args
if verify:
    def noop(*args): pass
    rod=box=form=oval=noop
def camera(center,offset,scale):
    cam.location=V(center)+V(offset)
    aim(cam,V(center))
    cam.data.ortho_scale=scale
if bench:
    camera((.42,0,.59),(3.8,-5,2.68),2.47)
    box((.19,0,.39),(1.24,.32,.08),rubber,.029)
    box((.19,0,.33),(1.17,.115,.048),steel)
    for x in [-.29,.66]:
        box((x,0,.18),(.083,.093,.29),steel)
        box((x,0,.039),(.091,.56,.065),steel)
        for y in [-.25,.25]:box((x,y,.041),(.1,.08,.082),rubber)
elif swing:camera((.11,0,.89),(2.3,-6,1.16),2.48)
elif wall:
    camera((.43,0,1.40),(-2.55,-6,.64),3.69)
    box((1.24,0,1.88),(.09,1.52,3.76),floor)
    for y in [-.64,0,.64]:box((1.189,y,1.8),(.013,.015,3.6),trim)
    for r,m,x in [(.354,trim,1.17),(.331,light,1.156),(.282,rubber,1.14),(.13,light,1.122)]:
        rod(V((x,0,2.65)),V((x+.02,0,2.65)),r,m,64)
elif burpee:camera((-.42,0,1.13),(1.85,-6,1.12),3.2)
else:raise ValueError(mode)
static=set(sc.objects)
def joint(a,b,pole,l1,l2):
    d=b-a
    dist=d.length
    assert abs(l1-l2)<dist<=l1+l2+.0001,(mode,dist,l1+l2)
    n=d.normalized()
    along=(l1*l1-l2*l2+dist*dist)/(2*dist)
    return a+n*along+(pole-n*n.dot(pole)).normalized()*sqrt(max(0,l1*l1-along*along))
def shoe(foot,angle):
    old=set(sc.objects)
    box(foot+.062*X-.065*Z,(.263,.106,.034),light,.014)
    box(foot+.059*X-.078*Z,(.26,.105,.008),rubber,.003)
    form(foot-.065*X-.023*Z,foot+.19*X-.023*Z,[(0,.016,.04),(.08,.047,.05,.009),(.39,.049,.049,.01),(.66,.024,.056),(.99,.024,.048,-.005),(1.02,.011,.024,-.01)],light)
    for j in range(3):
        p=foot+X*(.052+j*.018)+(.021-j*.005)*Z
        rod(p-.032*Y,p+.032*Y,.005,trim)
    q=Quaternion(Y,angle)
    for o in set(sc.objects)-old:
        o.location=foot+q@(o.location-foot)
        o.rotation_euler=(q@o.rotation_euler.to_quaternion()).to_euler()
def leg(h,foot,s,angle):
    knee=joint(h,foot,(foot-h).cross(Y).normalized()+(.37 if swing else .21 if not bench else .09)*s,.436,.447)
    if burpee: assert knee.z>.052,(i,knee.z)
    a=knee-h
    side=a.cross(Y).normalized()
    form(h,knee,[(-.13,.061,.068),(.05,.10,.083),(.28,.097,.082,.009),(.55,.079,.072,.012),(.83,.059,.06),(.99,.054,.054),(1.07,.029,.043)],pants)
    oval(h-.043*side+.009*s,(.083,.086,.107),red if not bench else pants,a)
    if not bench:
        oval(h.lerp(knee,.42)-side*.059+.024*s,(.04,.055,.16),red if swing else pants,a)
        oval(h.lerp(knee,.47)+side*.061+.022*s,(.047,.06,.164),orange if swing else red,a)
    oval(knee,(.055,.052,.058),pants)
    form(knee,foot,[(-.04,.041,.044),(.1,.058,.055),(.33,.059,.054,-.013),(.51,.048,.042,-.012),(.8,.029,.033),(.97,.032,.033)],pants)
    rod(foot,foot+.203*(knee-foot),.036,light)
    rod(foot+.16*(knee-foot),foot+.18*(knee-foot),.0365,trim)
    shoe(foot,angle)
def arm(a,w,pole,s,hand):
    b=joint(a,w,pole,.304,.307)
    form(a,b,[(0,.055,.059),(.17,.07,.066),(.45,.055,.054),(.72,.05,.05),(.97,.035,.038)],skin)
    oval(a,(.071,.067,.076),orange if bench or wall or burpee else skin,b-a)
    if bench or burpee:
        oval(a.lerp(b,.57)+s*.031+pole.normalized()*.018,(.034,.037,.101),orange,b-a)
    oval(b,(.04,.038,.04),skin)
    form(b,w,[(0,.037,.036),(.2,.049,.044),(.5,.037,.036),(.83,.025,.031),(1,.024,.033)],skin)
    if hand=='grip':
        oval(w,(.046,.046,.055),skin,w-b)
        for k in range(4):
            p=w+s*(k-1.5)*.019
            oval(p+.026*Z,(.027,.010,.027),skin)
    elif hand=='ball':
        oval(w,(.033,.048,.076),skin,X+Z)
    else:
        direction=X if hand=='flat' else (w-b).normalized()
        if hand=='plant':
            # Extend the fingers forward before the palm makes floor contact.
            angle=min(pi/2,max(0,(w.z-.025)*6))
            direction=X*cos(angle)-Z*sin(angle)
        oval(w+direction*.027,(.025,.043,.078),skin,direction)
        for k in range(4):
            p=w+s*(k-1.5)*.017+direction*.064
            rod(p,p+direction*(.068-.005*abs(k-1)),.009,skin)
def body(hip,tilt,look):
    axis=X*sin(tilt)+Z*cos(tilt)
    front=Y.cross(axis)
    sh=hip+.49*axis
    form(sh,hip,[(-.14,.054,.121),(-.055,.11,.182),(.13,.119,.185),(.42,.109,.159),(.69,.091,.136),(.82,.103,.143),(.88,.11,.15)],light)
    form(sh,hip,[(.73,.104,.144),(.79,.116,.152),(.99,.114,.159),(1.13,.079,.14),(1.2,.025,.083)],pants)
    form(sh,hip,[(.735,.107,.145),(.755,.115,.15),(.79,.117,.153)],trim)
    crown=X*sin(look)+Z*cos(look)
    face=Y.cross(crown)
    head=sh+.13*axis+.069*crown+.018*front
    rod(sh,head,.057,skin)
    oval(head,(.098,.084,.12),skin,crown)
    oval(head+.036*crown-.02*face,(.098,.087,.096),hair,crown)
    oval(head-.058*crown+.033*face,(.07,.066,.062),skin,crown)
    oval(head+.094*face-.014*crown,(.015,.013,.024),skin,crown)
    rod(head+.101*face-.056*crown-Y*.019,head+.101*face-.056*crown+Y*.019,.0025,hair)
    for s in [-Y,Y]:
        oval(head+s*.085,(.018,.015,.026),skin,crown)
        eye=head+s*.039+.089*face+.009*crown
        oval(eye,(.004,.011,.003),hair,crown)
        rod(eye+.012*crown-.013*Y,eye+.012*crown+.013*Y,.004,hair)
        if bench or burpee:
            oval(sh-.081*axis+.084*s+.092*front,(.033,.09,.093),red if bench else orange,axis)
    return sh
def press(t):
    hip=.49*X+.542*Z
    sh=body(hip,-pi/2,-pi/2+.09)
    bar=sh+.177*(1-t)*X+(.151+.4325*t)*Z
    rod(bar-Y*1.045,bar+Y*1.045,.014,steel)
    for s in [-Y,Y]:
        leg(hip+s*.094,.93*X+.234*s+.082*Z,s,0)
        arm(sh+.188*s,bar+.369*s,X+1.02*s,s,'grip')
        rod(bar+.655*s,bar+1.044*s,.026,steel)
        rod(bar+.69*s,bar+.756*s,.169,rubber,48,.008)
        rod(bar+.757*s,bar+.765*s,.135,trim,48)
        rod(bar+.765*s,bar+.774*s,.115,rubber,48)
        rod(bar+.774*s,bar+.804*s,.042,light)
def kettlebell(t):
    hip=-.285*(1-t)*X+(.789+.157*t)*Z
    sh=body(hip,1.116*(1-t),1.04*(1-t))
    theta=-.79+2.31*t
    direction=X*sin(theta)-Z*cos(theta)
    hand=sh+direction*.597
    center=hand+direction*.171
    oval(center,(.107,.107,.104),rubber)
    rod(hand-.117*Y,hand+.117*Y,.017,steel)
    for s in [-Y,Y]:
        rod(hand+.117*s,center+.066*s,.017,steel)
        rod(hand+.091*s,hand+.104*s,.018,light)
        leg(hip+.091*s,.252*s+.082*Z,s,0)
        arm(sh+.184*s,hand+.055*s,-X*.5-Z+.2*s,s,'grip')
    oval(center-.093*Y,(.048,.015,.048),trim)
def ease(f):
    return (1-cos(pi*max(0,min(1,f))))/2

def wall_ball(i):
    # Half-rep ends at the wall. The return retraces the same ballistic arc.
    t=ease(i/21)
    extension=ease((i-12)/12)
    hip=-.185*(1-t)*X+(.46+.489*t)*Z
    sh=body(hip,.56*(1-t),-.29+.37*(1-t))
    ball=sh+(.285+.108*extension)*X+(.082+.494*extension)*Z
    if i>24:
        dt=(i-24)/20
        # Time to contact 0.35s, with the apex at impact.
        ball+=X*((.991-ball.x)*dt/.35)+Z*(4.905*dt*(.7-dt))
    oval(ball,(.13,.13,.13),trim)
    for a in ([] if verify else (0,pi/2)):
        bpy.ops.mesh.primitive_torus_add(major_radius=.129,minor_radius=.004,location=ball)
        finish(light,Y*cos(a)+X*sin(a))
    for s in [-Y,Y]:
        leg(hip+.09*s,.187*s+.082*Z,s,0)
        palm=sh+(.226+.109*extension)*X+(.031+.469*extension)*Z+(.108+.017*extension)*s
        arm(sh+.186*s,palm,X*.48-Z+.17*s,s,'ball')

def floor_rep(i):
    # Lower into a crouch, plant hands, hop back and touch down.
    down=ease(i/14)
    hop=ease((i-14)/10)
    low=ease((i-24)/11)
    tilt=1.31*down
    foot=-.266*X+.082*Z
    hip=foot-.153*down*X+(.878-.458*down)*Z
    if i>=14:
        angle=1.24*hop
        foot=(-.266-.957*hop)*X+(.082*cos(angle)+.192*sin(angle)+.11*sin(pi*hop))*Z
        tilt=1.31-.12*hop+.389*low
        hip=(-.419+.04*hop+.039*low)*X+(.502-.056*hop-.317*low-.002*sin(pi*hop))*Z
        if i<24:
            hip.z+=.28*sin(pi*hop)
            tilt=math.acos((.625-hip.z)/.49)
        if i>=24:
            hip.x=foot.x+sqrt(.8824**2-(hip.z-foot.z)**2-.061**2)
    else:angle=0
    sh=body(hip,tilt,tilt-.09*down)
    for s in [-Y,Y]:
        leg(hip+.09*s,foot+s*.151,s,angle)
        wrist=.092*X+.249*s+.027*Z
        a=sh+.183*s
        if i<14:
            wrist=a+(wrist-a).normalized()*.604
        arm(a,wrist,-X+.43*s,s,'flat' if i>=13 else 'plant' if i>=10 else 'open')

def jump(i):
    # Start and finish at the same crouch for the plant. Recover to standing.
    rise=ease(i/13)
    lift=ease(i/14)
    air=max(0,min(1,(i-13)/7))
    land=ease((i-20)/5)
    stand=ease((i-25)/7)
    soft=land*(1-stand)
    tilt=1.31*(1-rise)+.33*soft
    height=.123*4*air*(1-air)
    foot=-.266*X+(.082+height)*Z
    hip=foot-(.153*(1-rise)+.076*soft)*X+(.42+.458*rise-.119*soft)*Z
    sh=body(hip,tilt,tilt-.09*(1-rise))
    for s in [-Y,Y]:
        leg(hip+.09*s,foot+.151*s,s,0)
        a=sh+.183*s
        reach=lift*(1-ease((i-20)/12))
        theta=.064+3.041*reach
        wrist=a+(.605-.019*reach)*(X*sin(theta)-Z*cos(theta))+(.065-.218*reach)*s
        pole=-X*cos(theta)-Z*sin(theta)+.43*s
        arm(a,wrist,pole,s,'flat' if i==0 else 'plant' if i<4 else 'open')

for i in map(int,[a for a in args[1:] if a!='--verify']):
    if verify: print('pose',i,flush=True)
    if wall:wall_ball(i)
    if burpee:
        if i<=35:floor_rep(i)
        elif i<=56:floor_rep(70-i)
        else:jump(i-56)
    if '--verify' in sys.argv:
        for o in set(sc.objects)-static:bpy.data.objects.remove(o,do_unlink=True)
        continue
    if bench:press(ease(i/32))
    if swing:kettlebell(ease(i/24))
    render(out,i,static)
