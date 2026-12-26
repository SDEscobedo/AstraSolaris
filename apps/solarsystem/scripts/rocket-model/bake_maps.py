# Step 2 of 4 (docs/launch-pad.md): from NASA's 12 million triangles to turned bodies and their pictures.
#
#   blender -b --factory-startup --python bake_maps.py -- <work folder>
#
# Reads scene.pkl, smooths it as the scene asks, keeps as geometry what stands out by more than 10 cm, and bakes the rest
# (color, markings, normals, roughness, metalness, occlusion) on bodies turned about the axes of the core and the boosters.
import bpy,pickle,math,sys,time,collections,os
import numpy as np
S=sys.argv[-1].rstrip('/')+'/'; B=S+'bake/'; os.makedirs(B,exist_ok=True)
P,N,MT=pickle.load(open(S+'scene.pkl','rb'))
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene
def flat(t,i):
    while t[0]=='m':
        d=t[1]
        if not d: return ('s','',(.6,.6,.6),[])
        t=d.get(i,d[sorted(d)[i%len(d)]]) if True else t
    return t
def prim(x):
    p=x['par'] or {}
    if x['cls']=='Cylinder':
        r,h,n=p[0],p[1],max(3,int(p[4])); a=2*np.pi*np.arange(n)/n; v=np.r_[np.c_[r*np.cos(a),r*np.sin(a),0*a],np.c_[r*np.cos(a),r*np.sin(a),0*a+h]]
        F=[(i,(i+1)%n,n+(i+1)%n,n+i) for i in range(n)]+[tuple(range(n))[::-1],tuple(range(n,2*n))]
        return v,F,[0]*len(F),[1]*n+[2,4]
    if x['cls']=='Torus':
        R,r,n,m=p[0],p[1],max(3,int(p[4])),max(3,int(p[5])); v=[];F=[]
        for i in range(n):
            for j in range(m): a=2*np.pi*i/n;b=2*np.pi*j/m; v.append(((R+r*np.cos(b))*np.cos(a),(R+r*np.cos(b))*np.sin(a),r*np.sin(b))); F.append((i*m+j,((i+1)%n)*m+j,((i+1)%n)*m+(j+1)%m,i*m+(j+1)%m))
        return np.array(v),F,[0]*len(F),[1]*len(F)
    if x['cls']=='Box':
        L,Wd,H=p[0],p[1],p[2]; v=np.array([(sx*Wd/2,sy*L/2,z) for z in(0,H) for sx,sy in((-1,-1),(1,-1),(1,1),(-1,1))]); F=[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]
        return v,F,[0]*6,[1,2,4,8,16,32]
cache={}; left=collections.Counter(); skipmods=collections.Counter()
def evaluate(x):
    ts=[m[1][0] if isinstance(m[1],list) else 1 for m in x['mods'] if m[0]=='TurboSmooth']; key=(x['base'],tuple(ts))
    if key in cache: return cache[key]
    g=P[x['base']] if x['cls']=='Editable Poly' else prim(x)
    if g is None: return None
    v,F,mt,sg=g; me=bpy.data.meshes.new('m'); me.from_pydata(np.asarray(v,float).tolist(),[],F); 
    if len(me.polygons)!=len(F): print('faces',x['name'],len(F),len(me.polygons))
    me.polygons.foreach_set('material_index',np.array(mt,dtype=np.int32)); me.polygons.foreach_set('use_smooth',np.ones(len(F),bool) if ts else np.array([s!=0 for s in sg],bool))
    if not ts:   # hard edges between smoothing groups
        E={}
        for f,fc in enumerate(F):
            for a,b in zip(fc,fc[1:]+fc[:1]): E.setdefault((min(a,b),max(a,b)),[]).append(f)
        ev=np.zeros(2*len(me.edges),int); me.edges.foreach_get('vertices',ev); ev=ev.reshape(-1,2)
        sh=np.array([len(E.get((min(a,b),max(a,b)),[]))!=2 or not (sg[E[(min(a,b),max(a,b))][0]]&sg[E[(min(a,b),max(a,b))][1]]) for a,b in ev.tolist()],bool)
        at=me.attributes.new('sharp_edge','BOOLEAN','EDGE'); at.data.foreach_set('value',sh)
    ob=bpy.data.objects.new('o',me); sc.collection.objects.link(ob)
    if ts and sum(ts):
        m=ob.modifiers.new('s','SUBSURF'); m.levels=m.render_levels=min(6,sum(ts)); m.use_limit_surface=False; m.boundary_smooth='ALL'
    dg=bpy.context.evaluated_depsgraph_get(); eo=ob.evaluated_get(dg); em=eo.to_mesh(); em.calc_loop_triangles()
    nv=len(em.vertices); V=np.zeros(3*nv,np.float32); em.vertices.foreach_get('co',V)
    nt=len(em.loop_triangles); T=np.zeros(3*nt,np.int32); em.loop_triangles.foreach_get('vertices',T); LT=np.zeros(3*nt,np.int32); em.loop_triangles.foreach_get('loops',LT); MI=np.zeros(nt,np.int32); em.loop_triangles.foreach_get('material_index',MI)
    CN=np.zeros(3*len(em.loops),np.float32); em.corner_normals.foreach_get('vector',CN)
    r=(V.reshape(-1,3),T.reshape(-1,3),CN.reshape(-1,3)[LT],MI)      # normals per corner
    eo.to_mesh_clear(); bpy.data.objects.remove(ob); bpy.data.meshes.remove(me); cache[key]=r; return r

OBJ=[]
for i,x in enumerate(N):
    if x['cls'] in('Line','SplineShape'): continue
    g=evaluate(x)
    if g is None: continue
    V,T,CN,MI=g; A=x['W']@x['O']; w=((np.c_[V,np.ones(len(V))]@A.T)[:,:3]).astype(np.float32); n=CN.reshape(-1,3)@np.linalg.inv(A[:3,:3]); n/=np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-9); n=n.reshape(-1,3,3).astype(np.float32)
    if np.linalg.det(A[:3,:3])<0: T=T[:,::-1]; n=n[:,::-1]
    mt=MT.get(x['mat'],('s','none',(.6,.6,.6),[])); C=np.zeros((len(T),3),np.float32)
    for mi in np.unique(MI): C[MI==mi]=[round(v,3) for v in flat(mt,int(mi))[2]]
    m=w.mean(0); body=0 if abs(m[0])<3.75 or w[:,2].min()>55 else (1 if m[0]<0 else 2)
    if x['name'].startswith('Box127'): body=0
    if x['name']=='Cylinder12372': body=0
    OBJ.append(dict(name=x['name'],par=x['parent'],w=w,T=T,n=n,C=C,body=body))
AX=[0,-6.17,6.21]
def profile(names,ax,z0,z1,q,step=0.05):
    Z=np.arange(z0,z1+step/2,step); K=360; M=np.zeros((len(Z),K))
    for o in OBJ:
        if o['name'] not in names or not(o['w'][:,0].min()-0.1<=ax<=o['w'][:,0].max()+0.1): continue
        P_=o['w'][o['T']]                       # points spread over each triangle
        big=np.linalg.norm(P_.max(1)-P_.min(1),axis=1); 
        for lo,hi,k in((0,.1,1),(.1,.5,6),(.5,2,24),(2,99,110)):
            t=P_[(big>=lo)&(big<hi)]
            if not len(t): continue
            for a in range(k+1):
                for b in range(k+1-a):
                    p=(t[:,0]*a+t[:,1]*b+t[:,2]*(k-a-b))/k; r=np.hypot(p[:,0]-ax,p[:,1]); th=((np.arctan2(p[:,1],p[:,0]-ax)/(2*np.pi)+1)*K).astype(int)%K; zi=np.round((p[:,2]-z0)/step).astype(int); ok=(zi>=0)&(zi<len(Z)); np.maximum.at(M,(zi[ok],th[ok]),r[ok])
    M[M==0]=np.nan; return Z,np.nanpercentile(M,q,axis=1)
def simple(Z,R,tol):      # Douglas-Peucker
    keep={0,len(Z)-1}; st=[(0,len(Z)-1)]
    while st:
        a,b=st.pop()
        if b-a<2: continue
        t=np.arange(a+1,b); d=np.abs((R[t]-R[a])*(Z[b]-Z[a])-(Z[t]-Z[a])*(R[b]-R[a]))/np.hypot(R[b]-R[a],Z[b]-Z[a]); k=d.argmax()
        if d[k]>tol: keep|={int(t[k])}; st+=[(a,int(t[k])),(int(t[k]),b)]
    k=sorted(keep); return Z[k],R[k]
core=profile({'CoreStage','LVSA002','ICPS_update2017','MSA','ESM_Panel_01','ESM_Panel_002','ESM_Panel_003','ESA','Ogive001','LAS','Cylinder12816','Cylinder12817'},0,4.0,96.9,60)
b1=profile({'Left_SRB'},AX[1],1.95,53.7,60); b2=profile({'Left_SRB'},AX[2],2.08,53.83,60)
PR=[]
for k,(Z,R) in enumerate((core,b1,b2)):
    R=np.array(R); ok=np.isfinite(R)&(R>0.05); R=np.interp(Z,Z[ok],R[ok]); 
    M=np.array([np.median(R[max(0,i-2):i+3]) for i in range(len(R))]); R=np.where(np.abs(R-M)>0.025,M,R)      # single slots
    if k==0: s=(Z>44.2)&(Z<51.15); R[s]=4.17; s=(Z>64.6)&(Z<72.0); R[s]=np.maximum.reduce([np.roll(R,j) for j in(-2,-1,0,1,2)])[s]
    z,r=simple(Z,R,0.02 if k==0 else 0.018); PR.append((z,r)); print('profile',k,len(z),[(round(float(a),2),round(float(b),3)) for a,b in zip(z,r)])
def rp(k,z): return np.interp(z,*PR[k])
keep=[];bake=[];Log=collections.Counter()
for o in OBJ:
    k=o['body']; w=o['w']; r=np.hypot(w[:,0]-AX[k],w[:,1]); out=(r-rp(k,w[:,2])); dg=np.linalg.norm(np.ptp(w,axis=0)); lo,hi=w[:,2].min(),w[:,2].max(); f=np.zeros(len(o['T']),bool)
    if o['name'] in('CoreStage',): pass
    elif o['name'].startswith('ESM_Panel'): pass
    elif o['name'] in('LAS','Left_SRB') :
        T=o['T']; c=w[T].mean(1); rc=np.hypot(c[:,0]-AX[k],c[:,1]); f=(out[T].max(1)>0.09) if o['name']=='LAS' else (c[:,2]<2.7)&(rc<1.75)&(hi>50)
    elif k==0 and hi<4.4: f[:]=dg>.35
    elif k>0 and lo<1.9: f[:]=dg>.5
    else: f[:]=(out.max()>0.10)&(dg>.4)
    if f.any(): keep.append((o['name'],w,o['T'][f],o['C'][f])); Log[o['name'].rstrip('0123456789'),round(float(lo)),round(float(hi)),round(float(out.max()),1)]+=int(f.sum())
    if (~f).any() and hi>4.0-2.2*(k>0): bake.append((w,o['T'][~f],o['n'][~f],o['C'][~f],o['name'],k))
pickle.dump(keep,open(B+'keep.pkl','wb')); print('kept',sum(len(a[2]) for a in keep))
SIZE=2048
def lin(c): return [v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4 for v in c]
FOAM,BAND,CONE=(.34,.096,.037),(.60,.33,.08),(.66,.29,.05)
def look(c,name):     # reflectance, roughness, metalness
    c=tuple(round(float(v),3) for v in c)
    if c==(.804,.353,.075): return (CONE if name.startswith('LVSA') else FOAM),.95,0
    if c==(.949,.612,.282): return BAND,.95,0
    k=tuple(.78*v for v in lin(c))
    if c in((.369,)*3,(.439,)*3,(.588,)*3,(.682,)*3): return (.56,.57,.58),.45,1      # bare metal
    if name in('ICPS_update2017','MSA','ESA','Ogive001','LAS') or name.startswith('ESM'): return k,.40,0
    return k,(.5 if min(c)>.7 else .7),0
# ---- the turned bodies and their places in the three pictures: sheet, x, y, width, height, body, from z, to z
ARC=[]
for z,r in PR: ARC.append(np.r_[0,np.cumsum(np.hypot(np.diff(z),np.diff(r)))])
def cut(k,z0): 
    z,r=PR[k]; 
    if np.abs(z-z0).min()>1e-6: i=np.searchsorted(z,z0); PR[k]=(np.insert(z,i,z0),np.insert(r,i,np.interp(z0,z,r)))
for z0 in(34.1,64.35,72.2,75.45,85.65): cut(0,z0)
cut(1,27.8); cut(2,27.93)
# round tips up to the highest point of the original
for k,tip in((0,96.93),(1,53.72),(2,53.85)): z,r=PR[k]; z0=tip-.25; m=z<z0-.02; r0=float(np.interp(z0,z,r)); t=np.array([0,.35,.6,.8,.93,1]); PR[k]=(np.r_[z[m],z0+.25*t],np.r_[r[m],r0*np.sqrt(1-t*t)])
# more rings where a body turns gently: none needed, the picture carries the normals
C_=[(0,8,8,1336,1552,0,4.0,34.1),(0,1360,8,592,1376,1,1.95,27.8),(0,8,1576,1336,440,0,64.35,72.2),
    (1,8,8,1336,1552,0,34.1,64.35),(1,1360,8,592,1376,1,27.8,53.72),(1,8,1576,1336,320,0,72.2,75.45),
    (2,8,8,592,1376,2,2.08,27.93),(2,616,8,592,1376,2,27.93,53.85),(2,8,1400,1136,632,0,75.45,85.65),(2,1160,1400,400,632,0,85.65,96.93)]
low=[];charts=[]
for s_,x0,y0,wd,ht,k,za,zb in C_:
    z,r=PR[k]; m=(z>=za-1e-6)&(z<=zb+1e-6); z,r=z[m],r[m]; a=np.r_[0,np.cumsum(np.hypot(np.diff(z),np.diff(r)))]; seg=np.c_[np.diff(r),np.diff(z)]; seg/=np.linalg.norm(seg,axis=1)[:,None]; nn=np.c_[seg[:,1],-seg[:,0]]      # (outward, up)
    lo_n=np.zeros((len(z)-1,2,2))
    for i in range(len(z)-1):
        for e,j in((0,i-1),(1,i+1)):
            q=nn[i].copy()
            if 0<=j<len(nn) and nn[i]@nn[j]>math.cos(math.radians(25)): q=nn[i]+nn[j]
            lo_n[i,e]=q/np.linalg.norm(q)
    charts.append(dict(sheet=s_,x=x0,y=y0,w=wd,h=ht,body=k,z=z,r=r,a=a,n=lo_n,seg=96 if k==0 and za<75 else (72 if za<80 else 48) if k==0 else 64)); print('chart',s_,k,za,zb,'cm per pixel %.2f x %.2f'%(200*np.pi*r.max()/wd,100*a[-1]/ht),'rings',len(z))
pickle.dump((charts,AX,PR),open(B+'charts.pkl','wb'))
def lowmesh(s_,push,g):
    v=[];f=[];uv=[]
    for c in charts:
        if c['sheet']!=s_ or (c['body']>0)!=(g>0): continue
        K=c['seg']; o=len(v)
        for z,r,a in zip(c['z'],c['r'],c['a']):
            for j in range(K+1): p=math.pi/2+2*math.pi*j/K; v.append((AX[c['body']]+(r+push)*math.cos(p),(r+push)*math.sin(p),z))
        U=lambda j,i:((c['x']+c['w']*j/K)/SIZE,1-(c['y']+c['h']*(1-c['a'][i]/c['a'][-1]))/SIZE)
        for i in range(len(c['z'])-1):
            for j in range(K): q=[(j,i),(j+1,i),(j+1,i+1),(j,i+1)]; f.append([o+b*(K+1)+a for a,b in q]); uv+= [U(*t) for t in q]
    if not v: return None
    me=bpy.data.meshes.new('low%d'%s_); me.from_pydata(v,[],f); me.polygons.foreach_set('use_smooth',np.ones(len(f),bool)); l=me.uv_layers.new(name='UV'); l.data.foreach_set('uv',np.array(uv,np.float32).ravel()); o=bpy.data.objects.new('low%d'%s_,me); sc.collection.objects.link(o); return o
def join(parts,name,uv=False):      # one mesh from many
    v=np.concatenate([p[0] for p in parts]); off=np.cumsum([0]+[len(p[0]) for p in parts[:-1]]); T=np.concatenate([p[1]+o for p,o in zip(parts,off)]).astype(np.int32); nt=len(T)
    me=bpy.data.meshes.new(name); me.vertices.add(len(v)); me.vertices.foreach_set('co',v.astype(np.float32).ravel()); me.loops.add(3*nt); me.loops.foreach_set('vertex_index',T.ravel()); me.polygons.add(nt); me.polygons.foreach_set('loop_start',np.arange(0,3*nt,3,dtype=np.int32)); me.update(calc_edges=True)
    o=bpy.data.objects.new(name,me); sc.collection.objects.link(o); return o,me
HIGH=[]
for g in(0,1):
  bk=[b for b in bake if (b[5]>0)==(g>0)]
  o_high,me=join([(b[0],b[1]) for b in bk],'high%d'%g); HIGH.append(o_high)
  me.polygons.foreach_set('use_smooth',np.ones(len(me.polygons),bool)); at=me.attributes.new('custom_normal','FLOAT_VECTOR','CORNER'); at.data.foreach_set('vector',np.concatenate([b[2] for b in bk]).astype(np.float32).ravel())
  ca=[];oa=[]
  for w,T,n,C,name,_b in bk:
      u,inv=np.unique(C,axis=0,return_inverse=True); L=[look(c,name) for c in u]; col=np.array([l[0] for l in L],np.float32)[inv.ravel()]; orm=np.array([(0,l[1],l[2]) for l in L],np.float32)[inv.ravel()]
      zz=w[T].mean(1)[:,2]; s=(zz>44.1)&(zz<51.3)&(np.abs(col-np.float32(BAND)).max(1)<1e-4); col[s]=FOAM
      ca.append(col); oa.append(orm)
  for nm,arr in(('col',ca),('orm',oa)):
      a=np.concatenate(arr); a=np.c_[a,np.ones(len(a),np.float32)]; me.attributes.new(nm,'FLOAT_COLOR','FACE').data.foreach_set('color',a.astype(np.float32).ravel())
  del ca,oa
o_keep,_=join([(k[1],k[2]) for k in keep],'keep')
print('high',len(me.polygons),'normal check',np.array(me.corner_normals[0].vector),'')
def emis(attr):
    m=bpy.data.materials.new(attr); m.use_nodes=True; t=m.node_tree; t.nodes.clear(); o=t.nodes.new('ShaderNodeOutputMaterial'); e=t.nodes.new('ShaderNodeEmission'); a=t.nodes.new('ShaderNodeAttribute'); a.attribute_name=attr; t.links.new(a.outputs['Color'],e.inputs['Color']); t.links.new(e.outputs[0],o.inputs['Surface']); return m
M_={k:emis(k) for k in('col','orm')}; plain=bpy.data.materials.new('plain'); plain.use_nodes=True
# ---- the markings
import glob
IMG={p.split('/')[-1]:p for p in sorted(glob.glob(S+'textures/**/*.*',recursive=True))}
dec=collections.defaultdict(list)
for i,x in enumerate(N):
    if x['cls'] in('Line','SplineShape') or not any(m[0]=='UVW Map' for m in x['mods']) or x['name'].startswith('RS_25') : continue
    V,T,CN,MI=evaluate(x); A=x['W']@x['O']; w=(np.c_[V,np.ones(len(V))]@A.T)[:,:3]; n=CN.reshape(-1,3)@np.linalg.inv(A[:3,:3]); n/=np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-9); n=n.reshape(-1,3,3); mt=MT.get(x['mat'])
    if np.linalg.det(A[:3,:3])<0: T=T[:,::-1]; n=n[:,::-1]
    if mt is None: continue
    for mi in np.unique(MI):
        sel=MI==mi; q=flat(mt,int(mi))
        for o,lay in enumerate(q[3]):
            b,mk=lay[0],lay[1]
            if not b or b['file']=='?' or b['wrap']==3: continue
            um=[m for m in x['mods'] if m[0]=='UVW Map' and m[1].get(13,1)==b['ch']]
            if not um: continue
            pr,gz=um[-1][1],np.array(um[-1][2]); lo=(np.c_[V,np.ones(len(V))]@(np.linalg.inv(gz)@um[-1][3]).T)[:,:3]
            if pr[12]==2: u,vv=np.arctan2(lo[:,0],-lo[:,1])/(2*np.pi)+0.5,lo[:,2]/pr[11]+0.5
            else: u,vv=np.arctan2(-lo[:,0],lo[:,2])/(2*np.pi)+0.5,-lo[:,1]/pr[11]+0.5
            own=not mk or mk['file'] not in IMG or mk['ut']>0.8*b['ut']
            uv=np.c_[u,vv][T[sel]]; d=uv[:,:,0]; wr=(d.max(1)-d.min(1))>0.5; d=np.where(wr[:,None]&(d<0.5),d+1,d); z=(np.stack([d,uv[:,:,1]],2)-0.5-[b['uo'],b['vo']])*[b['ut'],b['vt']]+0.5
            kp=(z.max(1)>0).all(1)&(z.min(1)<1).all(1)&(d.max(1)-d.min(1)<.2)      # not the triangles of no width whose corners lie around the body
            if kp.any(): dec[(b['file'],mk['file'] if mk and own and mk['file'] in IMG else '',int(abs(w[:,0].mean())>3.75 and w[:,2].min()<55))].append((w[T[sel][kp]]+n[sel][kp]*(0.012+0.004*o/25),z[kp]))
DEC=[]
for g in(0,1):
    dv=[];du=[];dm=[];mats=[]
    for (f,mk,gg),l in dec.items():
        if gg!=g: continue
        p=np.concatenate([a[0] for a in l]); dv.append((p.reshape(-1,3),np.arange(3*len(p)).reshape(-1,3))); du.append(np.concatenate([a[1] for a in l])); dm.append(np.full(len(p),len(mats))); mats.append((f,mk)); print('marking',g,f,mk,len(p))
    o_,m_=join(dv,'dec%d'%g); m_.uv_layers.new(name='UV').data.foreach_set('uv',np.concatenate(du).astype(np.float32).ravel()); DEC.append((o_,np.concatenate(dm).astype(np.int32),mats))
def decmat(f,mk,alpha):
    m=bpy.data.materials.new('d'); m.use_nodes=True; t=m.node_tree; t.nodes.clear(); o=t.nodes.new('ShaderNodeOutputMaterial'); e=t.nodes.new('ShaderNodeEmission'); t.links.new(e.outputs[0],o.inputs['Surface'])
    i=t.nodes.new('ShaderNodeTexImage'); g=mk if alpha and mk else f; im=bpy.data.images.load(IMG[g],check_existing=True); im.colorspace_settings.name='Non-Color'; i.image=im; i.extension='CLIP'
    if alpha and not mk: t.links.new(i.outputs['Alpha'],e.inputs['Color'])
    else: t.links.new(i.outputs['Color'],e.inputs['Color'])
    return m
D_=[{a:[decmat(f,mk,a) for f,mk in d[2]] for a in(0,1)} for d in DEC]
# ---- the baking
sc.render.engine='CYCLES'; cy=sc.cycles
try:
    pf=bpy.context.preferences.addons['cycles'].preferences; pf.compute_device_type='OPTIX'; pf.get_devices(); 
    for d in pf.devices: d.use=d.type=='OPTIX'
    if any(d.use for d in pf.devices): cy.device='GPU'
except Exception as e: print('processor only',e)
print('device',cy.device); sc.render.bake.use_selected_to_active=True; sc.render.bake.use_cage=True; sc.render.bake.max_ray_distance=.65; sc.render.bake.margin=0; sc.render.bake.use_clear=True
if sc.world is None: sc.world=bpy.data.worlds.new('w')
sc.world.light_settings.distance=12
def run(s_,low_,cage,src,kind,px,samples,mats_):
    im=bpy.data.images.new('b',px,px,alpha=True,float_buffer=True); im.colorspace_settings.name='Non-Color'; im.generated_color=(0,0,0,0)
    m=bpy.data.materials.new('t'); m.use_nodes=True; nd=m.node_tree.nodes.new('ShaderNodeTexImage'); nd.image=im; m.node_tree.nodes.active=nd; low_.data.materials.clear(); low_.data.materials.append(m)
    src.data.materials.clear(); [src.data.materials.append(q) for q in mats_]
    for d in DEC:
        if d[0] is src: src.data.polygons.foreach_set('material_index',d[1]); src.data.update()
    for o in sc.objects: o.select_set(False); o.hide_render=not(o in(low_,src) or (kind=='AO' and o in(HIGH[0],HIGH[1],o_keep)))
    src.select_set(True); low_.select_set(True); bpy.context.view_layer.objects.active=low_; cy.samples=samples; sc.render.bake.cage_object=cage; t=time.time()
    kw=dict(normal_space='OBJECT') if kind=='NORMAL' else {}
    bpy.ops.object.bake(type=kind,use_clear=True,margin=0,use_selected_to_active=True,use_cage=True,cage_object=cage.name,**kw)
    a=np.zeros(px*px*4,np.float32); im.pixels.foreach_get(a); bpy.data.images.remove(im); print(s_,src.name,kind,px,'%.0fs'%(time.time()-t),flush=True); return a.reshape(px,px,4)[::-1]
o_keep.data.materials.append(plain)
half=lambda a: a.reshape(a.shape[0]//2,2,a.shape[1]//2,2,-1).mean((1,3))
for s_ in range(3):
    T_={}
    for g in(0,1):
        l=lowmesh(s_,0,g); c=lowmesh(s_,.35,g)
        if l is None: continue
        h=HIGH[g]; q=SIZE*2; c.hide_render=True
        a=run(s_,l,c,h,'EMIT',q,1,[M_['col']]); d=run(s_,l,c,DEC[g][0],'EMIT',q,1,D_[g][0]); k=run(s_,l,c,DEC[g][0],'EMIT',q,1,D_[g][1])[:,:,0]>.5
        hit=a[:,:,3]>.5; col=np.where(k[:,:,None],.78*np.clip(d[:,:,:3],0,1)**2.2,a[:,:,:3]); w=half(hit[:,:,None].astype(np.float32)); del a,d
        out=dict(col=half(col*hit[:,:,None]),hit=w,ink=half((k&hit)[:,:,None].astype(np.float32))); del col
        a=run(s_,l,c,h,'NORMAL',q,1,[plain]); out['nor']=half((a[:,:,:3]*2-1)*hit[:,:,None]); del a
        a=run(s_,l,c,h,'EMIT',SIZE,1,[M_['orm']]); out['orm']=a[:,:,:3]*w; out['ao']=run(s_,l,c,h,'AO',1024,256,[plain])[:,:,:1]
        for k_,v_ in out.items(): T_[k_]=T_.get(k_,0)+v_
        bpy.data.objects.remove(l); bpy.data.objects.remove(c)
    for k_,v_ in T_.items(): np.save(B+k_+'%d.npy'%s_,np.asarray(v_).astype(np.float16))
