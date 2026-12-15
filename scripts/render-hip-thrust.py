# Blender 3.4, headless. Generate the ascending half of a reversible rep.
import bpy, math, sys
from mathutils import Vector as V
from pathlib import Path
from math import sin, cos, pi, sqrt
out=Path('.expo/hip')
out.mkdir(exist_ok=True,parents=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene
sc.render.engine='CYCLES'
sc.cycles.samples=5
sc.cycles.max_bounces=2
sc.cycles.use_denoising=True
sc.render.resolution_x=900
sc.render.resolution_y=640
sc.render.resolution_percentage=100
sc.view_settings.view_transform='Standard'
sc.world=bpy.data.worlds.new('Studio')
sc.world.color=(.19,.22,.28)
X,Y,Z=V((1,0,0)),V((0,1,0)),V((0,0,1))

def mat(name,rgb,metal=0,rough=.56):
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    b=m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value=(*rgb,1)
    b.inputs['Metallic'].default_value=metal
    b.inputs['Roughness'].default_value=rough
    return m
skin=mat('Clay',(.52,.285,.17))
hair=mat('Espresso',(.026,.014,.013))
light=mat('Ivory',(.61,.67,.72))
pants=mat('Compression',(.037,.068,.115))
trim=mat('Stitch',(.095,.17,.25))
red=mat('Gluteus maximus',(1,.069,.016),0,.7)
rubber=mat('Graphite',(.015,.022,.034))
steel=mat('Steel',(.16,.23,.31),.67,.35)
floor=mat('Floor',(.036,.055,.084),0,.93)
def finish(m,axis=None):
    o=bpy.context.object
    if m: o.data.materials.append(m)
    if axis is not None: o.rotation_euler=axis.to_track_quat('Z','Y').to_euler()
    return o
def smooth(o):
    for f in o.data.polygons:f.use_smooth=True
    return o
def oval(p,r,m,axis=Z):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32,ring_count=20,location=p)
    o=finish(m,axis)
    o.scale=r
    return smooth(o)
def box(p,r,m,b=.01):
    bpy.ops.mesh.primitive_cube_add(size=1,location=p)
    o=finish(m)
    o.dimensions=r
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    o.modifiers.new('Radius','BEVEL').width=b
    o.modifiers[0].segments=5
    return o
def rod(a,b,r,m,n=32,bev=.002):
    bpy.ops.mesh.primitive_cylinder_add(vertices=n,radius=r,depth=(b-a).length,location=(a+b)/2)
    o=finish(m,b-a)
    o.modifiers.new('Soft edges','BEVEL').width=bev
    o.modifiers[0].segments=3
    return o
# Cross-sections perpendicular to each bone, with a stable lateral axis.
def form(a,b,sections,m):
    axis=(b-a).normalized()
    normal=axis.cross(Y).normalized()
    lateral=normal.cross(axis)
    pts=[]; faces=[]; n=24
    for i,section in enumerate(sections):
        t,r,w,*offset=section
        for j in range(n):
            u=2*pi*j/n
            pts.append(a.lerp(b,t)+normal*(r*cos(u)+sum(offset))+lateral*w*sin(u))
            k=i*n+j
            if i: faces.append((k-n,i*n+(j+1)%n-n,i*n+(j+1)%n,k))
    faces.extend([tuple(reversed(range(n))),tuple(range(len(pts)-n,len(pts)))])
    mesh=bpy.data.meshes.new(m.name)
    mesh.from_pydata(pts,[],faces)
    mesh.update()
    o=bpy.data.objects.new(m.name,mesh)
    sc.collection.objects.link(o)
    o.data.materials.append(m)
    o.modifiers.new('Shape','SUBSURF').levels=1
    return smooth(o)

def aim(o,p):o.rotation_euler=(p-o.location).to_track_quat('-Z','Y').to_euler()
bpy.ops.object.camera_add(location=(1.96,-5.7,1.92))
cam=sc.camera=bpy.context.object
cam.data.type='ORTHO'
cam.data.ortho_scale=1.99
aim(cam,V((.401,0,.495)))
for loc,power,size,color in [((-1,-2,3.4),162,2.1,(1,.87,.76)),((.4,1.5,2.3),148,1.7,(.62,.78,1)),((2.7,-.6,1.5),44,1.4,(.93,.96,1))]:
    bpy.ops.object.light_add(type='AREA',location=loc)
    l=bpy.context.object
    l.data.energy=power;l.data.shape='DISK';l.data.size=size;l.data.color=color
    aim(l,V((.4,0,.35)))
box((0,0,-.025),(60,60,.05),floor)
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
    sc.render.filepath=str((out/('%03d.png'%i)).resolve())
    bpy.ops.render.render(write_still=True)
    for o in set(sc.objects)-static:bpy.data.objects.remove(o,do_unlink=True)
for i in map(int,sys.argv[sys.argv.index('--')+1:]): pose(i)
