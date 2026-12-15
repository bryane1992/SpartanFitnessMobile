# Shared studio and geometry for Blender 3.4 in background mode.
import bpy, math, sys
from mathutils import Vector as V
from pathlib import Path
from math import sin, cos, pi, sqrt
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
skin=mat('Clay',(.42,.49,.56))
hair=mat('Espresso',(.023,.038,.06))
light=mat('Ivory',(.45,.53,.61))
pants=mat('Compression',(.118,.158,.21))
trim=mat('Stitch',(.095,.17,.25))
red=mat('Primary',(1,.033,.019),0,.7)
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

orange=mat('Support',(1,.33,.018),0,.64)
def render(folder,i,static):
    sc.render.filepath=str((folder/('%03d.png'%i)).resolve())
    bpy.ops.render.render(write_still=True)
    for o in set(sc.objects)-static:bpy.data.objects.remove(o,do_unlink=True)
    for mesh in list(bpy.data.meshes):
        if not mesh.users:bpy.data.meshes.remove(mesh)
