"""Bake original miniatures for the WeChat workbench. Run with Blender 5 in background."""
import bpy, math, os, random
from math import pi, sin, cos
from mathutils import Vector, Euler

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 12
scene.cycles.max_bounces = 3
scene.cycles.use_denoising = True
scene.render.film_transparent = True
scene.render.resolution_x = scene.render.resolution_y = 864
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'
scene.render.image_settings.compression = 95
scene.render.filepath = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../public/icons/workbench.png')
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.world = bpy.data.worlds.new('Pastry studio')
scene.world.color = (.57, .5, .49)
random.seed(113)
bpy.ops.object.camera_add(location=(0,0,25))
scene.camera = bpy.context.object
scene.camera.data.type = 'ORTHO'
scene.camera.data.ortho_scale = 36
for loc, power, size, tint in [((-13,20,27),11500,14,(1,.89,.78)),((22,8,18),5600,10,(.87,.93,1)),((-3,-17,25),2700,16,(1,.8,.73))]:
    bpy.ops.object.light_add(type='AREA', location=loc)
    obj = bpy.context.object
    obj.rotation_euler = (-obj.location).to_track_quat('-Z','Y').to_euler()
    obj.data.energy, obj.data.size, obj.data.color = power,size,tint

def rgb(code):
    return [pow(int(code[i:i+2],16)/255,2.2) for i in (0,2,4)]+[1]

def paint(name, code, rough=.31, gloss=.22):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    shader = m.node_tree.nodes.get('Principled BSDF')
    for k,v in [('Base Color',rgb(code)), ('Roughness',rough), ('Coat Weight',gloss),('Coat Roughness',.21)]:
        shader.inputs[k].default_value = v
    return m

cream = paint('vanilla','ffedce')
white = paint('icing','fffaf2',.36)
choc = paint('dark chocolate','703026')
toffee = paint('caramel','bf5c28')
honey = paint('biscuit','ffb74a',.5,.04)
lemon = paint('yolk','ffe764')
peach = paint('peach','ffa698')
berry = paint('jam','d31249',.2,.5)
berry_dark = paint('raspberry','931839')
pink = paint('strawberry','ff537b')
aqua = paint('berry milk','36bce7',.24,.35)
mint = paint('leaf','51ac75')
blue = paint('blueberry','453060')
steel = paint('steel','99bed3',.28)
steel.node_tree.nodes.get('Principled BSDF').inputs['Metallic'].default_value=.58

def grain(name, color1, color2, scale, rough=.48):
    m=paint(name,color1,rough,.08)
    nodes=m.node_tree.nodes
    link=m.node_tree.links.new
    coord=nodes.new('ShaderNodeTexCoord')
    v=nodes.new('ShaderNodeVectorMath')
    v.operation='MULTIPLY'
    v.inputs[1].default_value=scale
    link(coord.outputs['Generated'],v.inputs[0])
    tex=nodes.new('ShaderNodeTexNoise')
    tex.inputs['Scale'].default_value=4
    tex.inputs['Detail'].default_value=3
    link(v.outputs[0],tex.inputs['Vector'])
    ramp=nodes.new('ShaderNodeValToRGB')
    for e,code,t in zip(ramp.color_ramp.elements,[color1,color2],[.27,.7]):
        e.color=rgb(code)
        e.position=t
    link(tex.outputs['Fac'],ramp.inputs['Fac'])
    link(ramp.outputs[0],nodes.get('Principled BSDF').inputs['Base Color'])
    bump=nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value=.26
    bump.inputs['Distance'].default_value=.04
    link(tex.outputs['Fac'],bump.inputs['Height'])
    link(bump.outputs[0],nodes.get('Principled BSDF').inputs['Normal'])
    return m

maple=grain('maple','b56030','ffbc72',(2,13,1))
wafer=grain('baked crust','d17133','ffcc73',(4,4,2))
paper=grain('porcelain','ffe2ac','fff8e2',(18,5,1))

def cell(index, tilt=0, angle=0):
    global origin, rotation
    origin=Vector(((index%6-2.5)*6,(2.5-index//6)*6,0))
    rotation=Euler((tilt,0,angle)).to_matrix()

def finish(o,mat,turn=(0,0,0)):
    o.data.materials.append(mat)
    o.rotation_euler=(rotation @ Euler(turn).to_matrix()).to_euler()
    for p in o.data.polygons: p.use_smooth=True
    return o

def ball(x,y,z,s,mat,turn=(0,0,0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32,ring_count=20,location=origin+rotation@Vector((x,y,z)))
    o=bpy.context.object
    o.scale=(s,s,s) if isinstance(s,(float,int)) else s
    return finish(o,mat,turn)

def box(x,y,z,w,h,d,r,mat,angle=0):
    bpy.ops.mesh.primitive_cube_add(size=1,location=origin+rotation@Vector((x,y,z)))
    o=bpy.context.object
    for p in o.data.vertices:
        p.co.x*=w
        p.co.y*=h
        p.co.z*=d
    mod=o.modifiers.new('Soft edges','BEVEL')
    mod.segments=8
    mod.width=min(r,min(w,h,d)*.499)
    o.modifiers.new('Normals','WEIGHTED_NORMAL')
    return finish(o,mat,(0,0,angle))

def disc(x,y,z,r,d,mat,turn=(0,0,0)):
    bpy.ops.mesh.primitive_cylinder_add(vertices=64,radius=r,depth=d,location=origin+rotation@Vector((x,y,z)))
    o=bpy.context.object
    b=o.modifiers.new('Soft rim','BEVEL')
    b.width=min(d*.44,r*.3)
    b.segments=6
    o.modifiers.new('Normals','WEIGHTED_NORMAL')
    return finish(o,mat,turn)

def tube(pts,r,mat,ends=True):
    c=bpy.data.curves.new('Icing','CURVE')
    c.dimensions='3D'
    c.bevel_depth=r
    c.bevel_resolution=5
    c.use_fill_caps=True
    s=c.splines.new('POLY')
    s.points.add(len(pts)-1)
    for p,pt in zip(s.points,pts):
        p.co=(*(origin+rotation@Vector(pt)),1)
    c.materials.append(mat)
    bpy.context.collection.objects.link(bpy.data.objects.new('Icing',c))
    if ends:
        for pt in (pts[0],pts[-1]): ball(*pt,r,mat)

def arc(x,y,z,r,start,end,thick,mat,sy=1):
    tube([(x+r*cos(t),y+r*sin(t)*sy,z) for t in [start+(end-start)*i/50 for i in range(51)]],thick,mat)

def chevron(x,y,z,angle,size,mat):
    pts=[(-.36,.78),(.43,0),(-.36,-.78)]
    tube([(x+size*(a*cos(angle)-b*sin(angle)),y+size*(b*cos(angle)+a*sin(angle)),z) for a,b in pts],.29*size,mat)

def star(x,y,z,r,c):
    for i in range(2):
        ball(x,y,z,(r,r*.36,r*.36),c,(0,0,i*pi/2))

def tray():
    box(0,-.88,0,4.35,1.56,1.65,.52,pink)
    box(0,-.73,.19,4.43,1.53,1.73,.52,peach)
    box(0,-.65,.54,3.82,1.35,1.34,.49,aqua)

# 0. Strawberry striped bakery
cell(0)
box(0,-.42,-.24,4.25,3.8,1.04,.48,toffee)
box(0,-.37,.02,4.06,3.64,1.06,.46,cream)
box(.84,-.98,.55,1.14,2.18,.48,.23,choc)
box(.84,-.74,.79,.79,1.16,.23,.1,aqua)
ball(.5,-1.56,.93,.14,lemon)
box(-.87,-.81,.54,1.54,1.6,.5,.23,toffee)
box(-.87,-.77,.74,1.27,1.19,.34,.16,aqua)
box(-.87,-1.54,.97,1.8,.28,.4,.13,wafer)
box(0,1.62,.36,4.41,.76,1.02,.36,berry_dark)
for i in range(7):
    col=berry if i%2==0 else white
    box((i-3)*.66,1.1,1,.71,1.7,1.1,.34,col)
    ball((i-3)*.66,.4,1,(.36,.44,.56),col)
star(-.93,2.03,.93,.54,lemon)
# 1. jug and silicone mold
cell(1,-.19,-.04)
tray()
tube([(-.98,.95,0),(-.87,1.49,0),(-.5,1.54,0),(-.31,1.19,0),(-.38,-.43,.86)],.21,aqua)
box(.68,1.18,.29,1.88,1.93,1.23,.37,cream,.68)
box(.16,1.79,.4,2.12,.33,1.43,.16,white,.68)
arc(1.45,1.3,.31,.68,-1.56,1.54,.2,cream)
for j in range(3):
    box(.36+j*.21,1.47-j*.27,1,.51,.11,.16,.05,toffee,.68)
ball(-1.02,.09,.63,(.17,.24,.2),aqua)
# 2. bowl with a spoon
cell(2)
ball(0,-.57,0,(2.12,1.63,1.31),pink)
ball(0,-.19,.46,(2.18,.97,1.26),cream)
ball(0,-.12,.74,(1.91,.8,1.18),aqua)
arc(0,-.09,1.86,1.52,.38,5.74,.124,white,.32)
tube([(.37,-.22,1.87),(1.67,2.17,1.88)],.26,wafer)
ball(1.63,2.07,1.88,(.39,.55,.37),honey,(0,0,-.49))
# 3. colorful fillings
cell(3,-.14)
tray()
for x,y,z,r,m in [(-1.31,.53,1.04,.5,white),(.1,.18,1.3,.56,lemon),(1.36,.75,1.3,.55,berry),(.05,1.87,1.2,.5,mint)]:
    ball(x,y,z,r,m)
star(-1.42,1.73,1,.5,lemon)
# 4. pop out of silicone
cell(4,-.21)
box(0,.77,.07,3.44,1.78,1.71,.71,aqua,.14)
tube([(-1.98,-.5,.3),(-1.6,-1.49,.6),(1.44,-1.49,.6),(1.98,-.5,.3)],.38,pink)
tube([(-2.04,-.28,.75),(-1.67,-1.19,1.1),(1.51,-1.19,1.1),(2.06,-.28,.75)],.21,peach)
star(-1.92,1.66,.3,.52,lemon)
star(1.97,1,.3,.37,white)
# 5. dip
cell(5)
ball(0,-.81,.22,(2.19,1.36,1.58),mint)
ball(0,-.51,.64,(2.27,.76,1.25),cream)
ball(0,-.4,1.1,(1.93,.58,.99),pink)
box(-.18,1.36,1.1,2.82,1.62,1.84,.62,honey,-.22)
for x in (-.95,-.33,.31,.96):
    tube([(x,1.07-x*.2,2),(x,.68-x*.2-random.random()*.55,2)],.32,pink)
# 6. piping bag
cell(6,0,-.16)
ball(-.53,-1.44,.16,(1.66,.75,1.03),honey)
for i in range(3):
    ball(-.68,-.92+i*.39,.78,(1.16-.27*i,.46,.66),white)
tube([(-.57,-.12,.59),(.01,.65,.6)],.31,steel)
ball(.66,1.16,.68,(.82,1.43,.79),cream,(0,0,-.8))
box(1.62,2.04,.87,.98,.37,1.24,.16,pink,-.78)
star(-1.51,1.32,1,.65,lemon)
# 7. pointing hand
cell(7,0,.34)
box(0,-1.64,-.2,2.48,1.03,1.16,.45,berry)
ball(.13,-.55,0,(1.39,1.16,.67),white)
for i in range(4):
    tube([(-.83+.65*i,-.31,.13),(-.83+.65*i,2.03 if not i else .74-i*.22,.13)],.38,white)
tube([(-.74,-.84,.08),(-1.84,.05,.16)],.44,white)
for i in range(2):
    tube([(-1.53,1.35+i*.47,.12),(-2.01,1.19+i*.57,.12)],.11,lemon)
# 8-10. Framboise glazed forward, shortbread back, mint check
for i,c,d in [(8,berry,berry_dark),(9,cream,wafer),(10,mint,mint)]:
    cell(i)
    disc(0,-.22,-.23,2.49,1.04,d)
    disc(0,0,.27,2.44,1.49,c)
    arc(0,0,1.02,2.01,1.57,2.54,.07,white)
    if i==10:
        tube([(-1.11,.02,1.14),(-.31,-.76,1.14),(1.1,.89,1.14)],.33,white)
    else:
        chevron(-.11 if i==8 else .12,-.04,1.08,0 if i==8 else pi,1.39,white if i==8 else toffee)
# 11. ribbon box
cell(11,0,-.11)
box(0,-.54,0,3.91,3.21,1.04,.4,honey)
box(0,.67,.18,4.38,1.16,1.29,.34,cream)
box(0,-.51,.78,.78,3.17,.34,.15,berry)
for sign in (1,-1):
    arc(.8*sign,1.62,.54,.71,0,pi*2,.25,pink,.75)
ball(0,1.4,.75,.49,berry)
# 12. heart
cell(12)
for sign in (1,-1):
    ball(.74*sign,.03,.25,(1.3,2.24,.89),berry,(0,0,-sign*.67))
# 13. flip
cell(13)
box(0,.1,.08,3.41,2.34,1.29,.61,cream,-.29)
arc(0,0,.95,2.18,-.98,3.83,.29,berry,.74)
chevron(1.08,-1.39,1.23,3.35,1.08,berry)
# 14. pigment palette
cell(14)
ball(0,0,0,(2.41,2.01,.59),cream,(0,0,.63))
for x,y,m in [(-1.39,-.52,berry),(-1.05,.74,honey),(.1,1.37,mint),(1.37,.88,aqua),(.76,-.54,choc)]:
    ball(x,y,.47,(.54,.54,.29),m)
# 15-17. tactile ceramic sockets for selected items and color samples
for i,c in [(15,berry),(16,cream),(17,white)]:
    cell(i)
    if i==17:
        ball(0,0,0,(2.38,2.38,1.41),white)
    else:
        disc(0,0,-.19,2.53,.58,c)
        disc(0,.02,.06,2.21,.32,cream if i==15 else paper)
        arc(0,.02,.13,2.36,0,2*pi,.135,c)
# 18-29. Hand-finished maple pastry board and creamware inset
cell(18)
origin=Vector((0,-6,0))
box(0,-.39,-1,35,9.56,3.52,1.74,toffee)
box(0,0,-.1,35.18,9.54,3.6,1.78,maple)
box(0,.06,.34,33.91,8.39,3.36,1.66,wafer)
box(0,.12,.64,33.35,7.99,3.12,1.54,paper)
for sign in (-1,1):
    for i in range(38):
        box(-15.42+i*.83,3.64*sign+.12,2.09,.47,.081,.09,.04,honey)
# 30-35. Sliceable buttons
raspberry = paint('Raspberry sorbet','dc2453',.44,.09)
brioche = paint('Brioche','ffdfad',.48,.06)
for i,base,face in [(30,berry_dark,raspberry),(33,wafer,brioche)]:
    cell(i)
    origin.x+=6
    box(0,-.19,-.71,17.24,4.86,3.42,1.69,base)
    box(0,.12,-.07,17.23,4.84,3.39,1.68,face)

bpy.ops.render.render(write_still=True)
