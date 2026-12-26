# Step 1 of 4 (docs/launch-pad.md): reads NASA's 3ds Max scene of the Space Launch System.
#
#   python3 -I read_scene.py <work folder>
#
# The folder holds streams/ (the .max file unpacked by 7z: Scene, ClassDirectory3, FileAssetMetaData3) and textures/.
# Writes scene.pkl: the meshes, the objects with their modifiers and places, and the materials. Needs numpy.
# A .max file is a tree of chunks: number, length, contents. Only what this scene uses is read.
import collections,math,pickle,struct,sys
import numpy as np
sys.setrecursionlimit(10000)
WORK=sys.argv[1].rstrip('/')+'/'; B=WORK+'streams/'
def chunks(d,a,b):
    out=[]
    while a+6<=b:
        i,l=struct.unpack_from('<HI',d,a); h=6
        if l==0:
            l=struct.unpack_from('<Q',d,a+6)[0]; h=14; c=l>>63; l&=(1<<63)-1
        else: c=l>>31; l&=0x7fffffff
        if l<h or a+l>b: break
        out.append((i,bool(c),a+h,a+l)); a+=l
    return out
d=open(B+'ClassDirectory3','rb').read(); CLS=[]
for i,c,a,b in chunks(d,0,len(d)):
    n='';u=None
    for j,_,x,y in chunks(d,a,b):
        if j==0x2060: u=struct.unpack_from('<iIII',d,x)
        if j==0x2042: n=d[x:y].decode('utf-16le')
    CLS.append((n,u))
s=open(B+'Scene','rb').read(); top=chunks(s,0,len(s))[0]; REC=chunks(s,top[2],top[3])
KIDS={}
def kids(k):
    if k not in KIDS: KIDS[k]=chunks(s,REC[k][2],REC[k][3]) if REC[k][1] else []
    return KIDS[k]
def cls(k):
    i=REC[k][0]
    return CLS[i][0] if i<len(CLS) else {0x2032:'DERIVED',0x2033:'WSM'}.get(i,hex(i))
def sub(k,i):
    for c in kids(k):
        if c[0]==i: return c
def data(c): return s[c[2]:c[3]]
def refs(k):
    c=sub(k,0x2034); r={}
    if c:
        for n,v in enumerate(np.frombuffer(data(c),'<i4')): r[n]=int(v)
    c=sub(k,0x2035)
    if c:
        v=np.frombuffer(data(c),'<i4')
        for n in range(1,len(v)-1,2): r[int(v[n])]=int(v[n+1])
    return {a:b for a,b in r.items() if b>=0}
def text(c): return data(c).decode('utf-16le','replace')
NODES=[k for k in range(len(REC)) if cls(k)=='Node']
def name(k):
    c=sub(k,0x962); return text(c) if c else ''
def parent(k):
    c=sub(k,0x960); return struct.unpack_from('<i',s,c[2])[0] if c else -1
m=open(B+'FileAssetMetaData3','rb').read(); A={}; p=0
def _str(p):
    n=struct.unpack_from('<I',m,p)[0]; return m[p+4:p+4+2*n].decode('utf-16le','replace'),p+4+2*n+2
while p+24<=len(m):
    g=m[p:p+16]; t,p=_str(p+16); f1,p=_str(p); f2,p=_str(p); A[g]=f2 or f1
def pb(k):   # ParamBlock: id -> value
    r={}
    for c in kids(k):
        if c[0]==2:
            q=chunks(s,c[2],c[3]); i=struct.unpack('<I',data(q[0]))[0]; v=q[-1]; b=data(v)
            r[i]=struct.unpack('<i' if v[0]==0x101 else '<f',b)[0] if len(b)==4 else (struct.unpack('<3f',b) if len(b)==12 else b)
    return r
def pb2(k):  # ParamBlock2: id -> value(s)
    r={}
    for c in kids(k):
        if c[0]==0x100e:
            b=data(c); i,t=struct.unpack_from('<HH',b,0); base=t&0x7ff; tab=t&0x800; b2=b[14:]
            r[i]=(t,b2)
    return r
def bitmap(k):
    r=refs(k); P=pb(refs(r[0])[0]); fl=[data(c) for c in kids(r[0]) if c[0]==0x9002]
    fn=None; pbk=r[1]
    for c in kids(pbk):
        if c[0]==3:
            for x in chunks(s,c[2],c[3]):
                if x[0]==0x1260:
                    raw=data(x)
                    for g in A:
                        if g in raw: fn=A[g]
                if x[0]==0x1230: fn=data(x).decode('utf-16le','replace')
    return dict(file=(fn or '?').replace('\\','/').split('/')[-1],P=P,ch=[struct.unpack('<i',data(c))[0] for c in kids(r[0]) if c[0]==0x9009][0],flag=struct.unpack('<I',fl[0])[0] if fl else None,raw=k)
def mname(k):
    for c in kids(k):
        if c[0]==0x4000:
            for x in chunks(s,c[2],c[3]):
                if x[0]==0x4001: return text(x)
    return ''
def bf(k):   # Bezier Float value
    c=sub(k,0x7127)
    if c:
        for x in chunks(s,c[2],c[3]):
            if x[0]==0x2501: return struct.unpack('<f',data(x))[0]
    return 0.0
def xyz(k):
    r=refs(k); return [bf(r[i]) if i in r and cls(r[i])=='Bezier Float' else 0.0 for i in range(3)]
def Rx(a): c,s_=math.cos(a),math.sin(a); return np.array([[1,0,0],[0,c,-s_],[0,s_,c]])
def Ry(a): c,s_=math.cos(a),math.sin(a); return np.array([[c,0,s_],[0,1,0],[-s_,0,c]])
def Rz(a): c,s_=math.cos(a),math.sin(a); return np.array([[c,-s_,0],[s_,c,0],[0,0,1]])
def Q(x,y,z,w): return np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])
def scl(v,q): return Q(*q)@np.diag(v)@Q(*q).T
def M(R,t): m_=np.eye(4); m_[:3,:3]=R; m_[:3,3]=t; return m_
other=collections.Counter()
def prs(k):
    if cls(k)!='Position/Rotation/Scale': other[cls(k)]+=1; return np.eye(4)
    r=refs(k); p=[0,0,0]; R=np.eye(3); Sc=np.eye(3)
    if cls(r[0])=='Position XYZ': p=xyz(r[0])
    else: other[cls(r[0])]+=1
    if cls(r[1])=='Euler XYZ': a=xyz(r[1]); R=Rz(a[2])@Ry(a[1])@Rx(a[0])
    else: other[cls(r[1])]+=1
    c=sub(r[2],0x2505)
    if c: v=np.frombuffer(data(c),'<f4'); Sc=scl(v[:3],(-v[3:6]).tolist()+[v[6]])
    elif cls(r[2])=='ScaleXYZ': Sc=np.diag([bf(refs(r[2])[i]) or 1 for i in range(3)])
    else: other[cls(r[2])+'?']+=1
    return M(R@Sc,p)
W={}
def world(n):
    if n not in W:
        r=refs(n); L=prs(r[0]) if 0 in r else np.eye(4); p=parent(n); W[n]=(world(p) if p>=0 and p<len(REC) and cls(p)=='Node' else np.eye(4))@L
    return W[n]
def offs(n):
    p=sub(n,0x96a);q=sub(n,0x96b);z=sub(n,0x96c); t=np.frombuffer(data(p),'<f4') if p else np.zeros(3); R=np.eye(3); Z=np.eye(3)
    if q: v=np.frombuffer(data(q),'<f4'); R=Q(-v[0],-v[1],-v[2],v[3])
    if z: v=np.frombuffer(data(z),'<f4'); Z=scl(v[:3],(-v[3:6]).tolist()+[v[6]])
    return M(R@Z,t)
def poly(o):
    e=sub(o,0x8fe); v=None; F=[];mt=[];sg=[]
    for c in chunks(s,e[2],e[3]):
        d=data(c)
        if c[0]==0x100: v=np.frombuffer(d[4:],np.dtype([('f','<u4'),('p','<f4',3)]))['p'].copy()
        if c[0]==0x11a:
            p=4
            while p<len(d):
                n=struct.unpack_from('<I',d,p)[0]; f=struct.unpack_from('<%dI'%n,d,p+4); p+=4+4*n; fl=struct.unpack_from('<H',d,p)[0]; p+=2; g=0;h=0
                if fl&1: p+=4
                if fl&8: g=struct.unpack_from('<H',d,p)[0]; p+=2
                if fl&16: h=struct.unpack_from('<I',d,p)[0]; p+=4
                if fl&32: p+=8*(n-3)
                if n: F.append(f); mt.append(g); sg.append(h)
    return v,F,mt,sg
def base(o):
    mods=[]
    while cls(o)=='DERIVED':
        r=refs(o); v=[r[i] for i in sorted(r)]; mods+=v[:-1]; o=v[-1]
    return mods[::-1],o      # first applied first
P={}; N=[]
for n in NODES:
    r=refs(n); o=r.get(1)
    if o is None: continue
    mods,b=base(o); ml=[]
    if cls(b) in('Dummy','Target','Physical','Skylight','Target Direct','Particle View','DisplayParticles','Event','Birth','Position Icon','Speed','Rotation','ShapeStandard','RenderParticles'): continue
    for m_ in mods:
        c=cls(m_)
        if c=='TurboSmooth': ml.append((c,[struct.unpack('<i',pb2(refs(m_)[0])[j][1][-4:])[0] for j in (0,1,2,3,4,5)]))
        elif c=='UVW Map': q=refs(m_); ml.append((c,pb(q[1]),prs(q[0]).tolist()))
        else: ml.append((c,m_))
    if cls(b)=='Editable Poly' and b not in P: P[b]=poly(b)
    N.append(dict(name=name(n),base=b,cls=cls(b),mods=ml,W=world(n),O=offs(n),mat=r.get(3),parent=name(parent(n)) if parent(n)>=0 else '',k=n))
# ---- materials and markings
def bm(k):
    if cls(k)=='Color Correction':
        for v in refs(k).values():
            q=[v]+list(refs(v).values())
            for z in q:
                if cls(z)=='Bitmap': return bm(z)
        return None
    if cls(k)!='Bitmap': return None
    b=bitmap(k); r=refs(k); ch=[struct.unpack('<i',data(c))[0] for c in kids(r[0]) if c[0]==0x900b]
    f=b['file']
    if f=='?':
        print('no file',k,mname(k),b['P'][2],ch); 
    return dict(file=f,ch=ch[0] if ch else 1,ut=b['P'][2],vt=b['P'][3],uo=b['P'][0],vo=b['P'][1],ang=[b['P'][4],b['P'][5],b['P'][6]],wrap=b['flag']&3)
def layers(k):
    c=cls(k)
    if c=='Bitmap': return [(bm(k),None)]
    if c!='Composite': return []
    p=refs(k)[0]; r=refs(p); Q=pb2(p)
    def tab(i): 
        b=Q[i][1]; n=struct.unpack_from('<I',b,1)[0]; return n,b[5:]
    n,_=tab(9); en=[struct.unpack_from('<i',tab(1)[1],1+5*i)[0] for i in range(n)]; me=[struct.unpack_from('<i',tab(3)[1],1+5*i)[0] for i in range(n)]; op=[struct.unpack_from('<f',tab(8)[1],1+5*i)[0] for i in range(n)]
    return [(bm(r[i]) if i in r else None, bm(r[n+i]) if n+i in r and me[i] else None, op[i], cls(r[i]) if i in r else None) for i in range(n) if en[i]]
def mat(k):
    c=cls(k)
    if c=='Multi/Sub-Object': r=refs(k); return ('m',{i-1:mat(r[i]) for i in sorted(r) if i>0})
    if c=='Standard':
        r=refs(k); col=(.6,.6,.6)
        if 2 in r and 0 in refs(r[2]): col=struct.unpack('<3f',pb2(refs(r[2])[0])[1][1][-12:])
        t=refs(r[1]).get(3) if 1 in r else None
        return ('s',mname(k),tuple(col),layers(t) if t is not None else [])
    return ('s',mname(k) or c,(.6,.6,.6),[])
MT={}
for x in N:
    if x['mat'] is not None and x['mat'] not in MT: MT[x['mat']]=mat(x['mat'])
for x in N:
    if x['cls'] in('Cylinder','Box','Torus','Line','SplineShape'):
        r=refs(x['base']); w=(x['W']@x['O'])[:3,3].round(2).tolist()
        x['par']=pb(r[0]) if 0 in r and cls(r[0])=='ParamBlock' else None
# ---- where each marking's projection is centered
bad=0
for x in N:
    o=refs(x['k'])[1]; L=[]
    while cls(o)=='DERIVED':
        r=refs(o); q=[r[i] for i in sorted(r)]; c=[c for c in kids(o) if c[0]==0x2500]
        if len(c)!=len(q)-1: bad+=1
        for m,k in zip(q[:-1],c):
            t=[z for z in chunks(s,k[2],k[3]) if z[0]==0x2510]; M=np.eye(4)
            if t: f=np.frombuffer(s[t[0][2]:t[0][2]+48],'<f4').reshape(4,3); M[:3,:3]=f[:3].T; M[:3,3]=f[3]
            L.append(M)
        o=q[-1]
    L=L[::-1]
    if len(L)!=len(x['mods']): bad+=1
    x['mods']=[tuple(m)+(l,) if m[0]=='UVW Map' else m for m,l in zip(x['mods'],L)]
print(len(P),'meshes',len(N),'objects',bad,'odd'); pickle.dump((P,N,MT),open(WORK+'scene.pkl','wb'))
