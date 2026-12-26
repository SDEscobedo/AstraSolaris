# Step 3 of 4 (docs/launch-pad.md): from the baked pictures to the maps, with the corrections from photographs.
#
#   python3 -I make_maps.py <work folder>
#
# Needs numpy, scipy and pillow. Writes maps/: color, normal (right, up, out, as seen from outside) and surface
# (occlusion, roughness, metalness) pictures, the bodies and the parts.
import json,math,os,pickle,sys
import numpy as np
from PIL import Image
from scipy import ndimage as nd
S=sys.argv[1].rstrip('/')+'/'; B=S+'bake/'; O=S+'maps/'; os.makedirs(O,exist_ok=True)
charts,AX,PR=pickle.load(open(B+'charts.pkl','rb')); SIZE=2048
FOAM,BAND,TANKS=np.float32((.34,.096,.037)),np.float32((.60,.33,.08)),np.float32((.306,.082,.033))
rng=np.random.default_rng(243)
def noise(h,w,sy,sx): a=nd.gaussian_filter(rng.standard_normal((h,w)).astype(np.float32),(sy,sx),mode='wrap'); return a/a.std()
tot=0
for s in range(3):
    L=lambda k: np.load(B+k+'%d.npy'%s).astype(np.float32)
    hit=L('hit')[:,:,0]; h=np.maximum(hit,1e-3)[:,:,None]; col=L('col')/h; ink=L('ink')[:,:,0]; orm=L('orm')/h; nor=L('nor'); ao=L('ao')[:,:,0]
    N=np.zeros((SIZE,SIZE,2),np.float32)
    for c in charts:
        if c['sheet']!=s: continue
        x,y,w,ht=c['x'],c['y'],c['w'],c['h']; sl=np.s_[y:y+ht,x:x+w]
        a=(1-(np.arange(ht)+.5)/ht)*c['a'][-1]; i=np.clip(np.searchsorted(c['a'],a)-1,0,len(c['a'])-2); t=(a-c['a'][i])/(c['a'][i+1]-c['a'][i]); q=c['n'][i,0]*(1-t)[:,None]+c['n'][i,1]*t[:,None]; q/=np.linalg.norm(q,axis=1)[:,None]; z=np.interp(a,c['a'],c['z'])
        p=np.pi/2+2*np.pi*(np.arange(w)+.5)/w; cp,sp=np.cos(p),np.sin(p); m=nor[sl]; m=m/np.maximum(np.linalg.norm(m,axis=2,keepdims=True),1e-6)
        radial=m[:,:,0]*cp+m[:,:,1]*sp; tx=-m[:,:,0]*sp+m[:,:,1]*cp; ty=-radial*q[:,1:]+m[:,:,2]*q[:,:1]; tz=radial*q[:,:1]+m[:,:,2]*q[:,1:]
        bad=tz<.05; tx[bad]=0; ty[bad]=0; foam=(orm[sl][:,:,1]>.9)
        if c['body']==0:
            zz=np.broadcast_to(z[:,None],foam.shape); core=np.abs(col[sl]-FOAM).max(2)<.02; cc=col[sl]
            mid=(zz>44.3)&(zz<51.1); cc[core&mid]=TANKS; cc[core&(((zz>43.1)&(zz<44.5))|((zz>50.9)&(zz<52.2)))]=BAND; col[sl]=cc
            r=(zz>43.9)&(zz<51.3); tx[r]*=.12; ty[r]*=.12
            if r.any():
                k=np.s_[y//2:(y+ht)//2,x//2:(x+w)//2]; A=ao[k]; f=nd.gaussian_filter(A,(14,14),mode=('nearest','wrap')); rr=r[::2,::2]; A[rr]=np.clip(f[rr]*1.12,0,1); ao[k]=A
        # sprayed foam: fine level lines and lumps, as in the photograph; their depth is estimated
        tx+=foam*.012*noise(ht,w,3,3); ty+=foam*(.022*noise(ht,w,1.2,60)+.012*noise(ht,w,3,3))
        N[sl]=np.dstack([tx,ty])
    miss=hit<.4; idx=nd.distance_transform_edt(miss,return_distances=False,return_indices=True); far=lambda A: A[idx[0],idx[1]]
    col,N,orm=far(col),far(N),far(orm); m2=miss[::2,::2]; i2=nd.distance_transform_edt(m2,return_distances=False,return_indices=True); ao=ao[i2[0],i2[1]]
    q=np.clip(col/.8,0,1); e=np.where(q<=.0031308,q*12.92,1.055*q**(1/2.4)-.055)
    Image.fromarray((e*255+.5).astype(np.uint8)).save(O+'color%d.png'%s)
    N=np.clip(N,-.95,.95); Z=np.sqrt(np.maximum(1-(N**2).sum(2),.02)); Image.fromarray((np.dstack([N,Z])*127.5+128).clip(0,255).astype(np.uint8)).save(O+'normal%d.png'%s)
    half=orm.reshape(1024,2,1024,2,3).mean((1,3)); Image.fromarray((np.dstack([ao,half[:,:,1],half[:,:,2]])*255+.5).clip(0,255).astype(np.uint8)).save(O+'orm%d.png'%s)
    print(s,'normal tilt over 10 deg: %.3f'%((np.hypot(N[:,:,0],N[:,:,1])>.17).mean()))
# ---- bodies
V=[[],[],[]]
for c in charts:
    K=c['seg']; at=lambda j,i,e:(lambda p:[AX[c['body']]+c['r'][i]*math.cos(p),c['r'][i]*math.sin(p),c['z'][i],c['n'][min(i,i-e+0) if e else i][e][0]*math.cos(p),c['n'][i-1 if e else i][e][0]*math.sin(p),c['n'][i-1 if e else i][e][1],(c['x']+c['w']*j/K)/SIZE,(c['y']+c['h']*(1-c['a'][i]/c['a'][-1]))/SIZE])(math.pi/2+2*math.pi*j/K)
    for i in range(len(c['z'])-1):
        for j in range(K):
            a,b,d,e=at(j,i,0),at(j+1,i,0),at(j+1,i+1,1),at(j,i+1,1); V[c['sheet']]+=a+b+d+a+d+e
for s in range(3): np.array(V[s],np.float32).tofile(O+'body%d.f32'%s); print('body',s,len(V[s])//24,'triangles')
# ---- parts
lin=lambda c:[v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4 for v in c]
def look(c):
    c=tuple(round(float(v),3) for v in c)
    if c==(.804,.353,.075): return tuple(FOAM),0
    if c==(.949,.612,.282): return (.55,.27,.07),0      # feed line: photograph KSC-20260225-PH-CSH01-0039
    if c in((.369,)*3,(.439,)*3,(.588,)*3,(.682,)*3,(.192,.475,.545)): return (.56,.57,.58),2
    return tuple(max(.78*v,.03) for v in lin(c)),1
out=[];data=b''
for name,w,T,C in pickle.load(open(B+'keep.pkl','rb')):
    for u in np.unique(C,axis=0):
        t=T[(C==u).all(1)]; used,ix=np.unique(t,return_inverse=True); p=np.round(w[used],4); q,inv=np.unique(p,axis=0,return_inverse=True); ix=inv.ravel()[ix.ravel()].astype('<u4'); c,g=look(u)
        out.append(dict(name=name,color=[float(v) for v in c],group=g,verts=len(q),index=len(ix),at=len(data))); data+=q.astype('<f4').tobytes()+ix.tobytes()
open(O+'parts.bin','wb').write(data); json.dump(out,open(O+'parts.json','w')); print('parts',len(out),sum(o['index'] for o in out)//3)
