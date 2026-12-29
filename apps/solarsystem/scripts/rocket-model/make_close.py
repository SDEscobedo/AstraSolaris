# Close pictures for the onboard camera, step 2 of 2 (docs/launch-pad.md, "Close to the onboard camera").
#
#   python3 -I make_close.py <work folder> <output folder>
#
# After bake_close.py. Needs numpy, scipy and pillow. Writes the booster's side (color, normal, surface), a repeating piece
# of sprayed foam and the strake beside the camera. The normals are right, up and out, as seen from outside.
import math,sys
import numpy as np
from PIL import Image
from scipy import ndimage as nd
B=sys.argv[1].rstrip('/')+'/bake/'; O=sys.argv[2].rstrip('/')+'/'; rng=np.random.default_rng(243)
def noise(h,w,sy,sx,wrap=True): a=nd.gaussian_filter(rng.standard_normal((h,w)).astype(np.float32),(sy,sx),mode='wrap' if wrap else 'reflect'); return (a-a.mean())/a.std()
srgb=lambda c:(lambda q:np.where(q<=.0031308,q*12.92,1.055*np.maximum(q,1e-9)**(1/2.4)-.055))(np.clip(c,0,1))
total=0
def save(a,name,quality):
    global total
    Image.fromarray((np.clip(a,0,1)*255+.5).astype(np.uint8)).save(O+name+'.webp',quality=quality,method=6); import os; n=os.path.getsize(O+name+'.webp'); total+=n; print(name,a.shape,n)
def packed(tx,ty): tx,ty=np.clip(tx,-.9,.9),np.clip(ty,-.9,.9); z=np.sqrt(np.maximum(1-tx*tx-ty*ty,.02)); return np.dstack([tx,ty,z])*.5+.5
# ---- the booster: from NASA's model
d=np.load(B+'close.npz'); Z,R=d['Z'],d['R']; hit=np.maximum(d['hit'].astype(np.float32),1e-3); col=d['col'].astype(np.float32)/hit; orm=d['orm'].astype(np.float32)/hit; m=d['nor'].astype(np.float32); ao=d['ao'].astype(np.float32)[:,:,0]
H,W=col.shape[:2]; row=(np.arange(H)+.5)/H*(len(Z)-1); z=np.interp(row,np.arange(len(Z)),Z); slope=np.interp(z,Z[::-1],np.gradient(R,Z)[::-1]); q=np.c_[np.ones(H),-slope]; q/=np.linalg.norm(q,axis=1)[:,None]
p=np.radians(85)+np.radians(120)*(np.arange(W)+.5)/W; cp,sp=np.cos(p),np.sin(p); m/=np.maximum(np.linalg.norm(m,axis=2,keepdims=True),1e-6)
radial=m[:,:,0]*cp+m[:,:,1]*sp; tx=-m[:,:,0]*sp+m[:,:,1]*cp; ty=-radial*q[:,1:]+m[:,:,2]*q[:,:1]; out=radial*q[:,:1]+m[:,:,2]*q[:,1:]; bad=out<.05; tx[bad]=0; ty[bad]=0
# Paint is not one even white: faint clouds and runs along the booster, estimated from the film.
white=(col.min(2)>.4)[:,:,None]; col=col*(1+white*(.018*noise(H,W,60,60,False)+.014*noise(H,W,180,5,False)+.010*noise(H,W,3,3,False))[:,:,None])
save(srgb(col/.8),'onboard-booster-color',90); save(packed(tx,ty),'onboard-booster-normal',90)
half=orm.reshape(H//2,2,W//2,2,3).mean((1,3)); save(np.dstack([nd.gaussian_filter(ao,.7),half[:,:,1],half[:,:,2]]),'onboard-booster-surface',82)
# ---- sprayed foam, repeating: 1024 pixels are 0.4 m. Lumps of 2 to 20 mm; sizes and depth estimated from the film.
n=1024; mm=n/400; lumps=noise(n,n,5*mm,6*mm); grain=noise(n,n,1.1*mm,1.5*mm); fine=noise(n,n,.45*mm,.45*mm); pits=np.maximum(noise(n,n,1.6*mm,2.2*mm)-1.5,0)
high=1.5*lumps+.42*grain+.10*fine-1.0*pits      # mm
gx=(np.roll(high,-1,1)-np.roll(high,1,1))*mm/2; gy=-(np.roll(high,-1,0)-np.roll(high,1,0))*mm/2; w=1/np.sqrt(1+gx*gx+gy*gy)
shade=np.clip(.62+.13*nd.gaussian_filter(high-nd.gaussian_filter(high,4*mm,mode='wrap'),.6,mode='wrap')/.45+.03*fine-.10*np.minimum(pits,1.5),0,1)
print('foam tilt, degrees',np.degrees(np.arccos(w)).mean().round(1),'shade',shade.mean().round(3),shade.std().round(3)); save(np.dstack([-gx*w*.5+.5,-gy*w*.5+.5,shade]),'onboard-foam',88)
# ---- the strake: outline and fasteners read off the film, flattened with the fitted camera. s along it from its front, h over the core, m
W,H=2048,512; NEAR,LONG,HIGH=.30,2.26,.21      # also in src/onboard-close.js
s=NEAR*np.exp((np.arange(W)+.5)/W*math.log((NEAR+LONG)/NEAR))-NEAR; h=(1-(np.arange(H)+.5)/H)*HIGH; s,h=np.meshgrid(s,h)
WHITE,TAN=np.float32((.74,.75,.75)),np.float32((.50,.36,.20)); wave=.0012*nd.gaussian_filter1d(rng.standard_normal(W),18)*1.5
tan=(h<.036+wave[None,:])&((s<.80)|(s>1.125)); col=np.where(tan[:,:,None],TAN,WHITE); relief=np.zeros((H,W),np.float32)      # relief in mm
dents=[(x/600-.1,.25-y*.00045) for x,y in ((206,205),(261,203),(313,197),(369,192),(437,191),(521,183),(601,180),(641,178),(712,170),(813,160),(930,152),(157,330),(264,323),(373,320),(443,317),(527,312),(608,348),(648,345),(717,297),(821,297),(939,293),(1090,287),(161,455),(268,452),(378,447),(447,447),(534,433),(727,435),(831,438),(950,435),(1106,430),(617,528),(658,528))]
dark=np.zeros((H,W),np.float32)
for a,b in dents:
    r=np.hypot((s-a)/.0085,(h-b)/.0068); k=np.clip((1.15-r)/.35,0,1); k=k*k*(3-2*k); relief-=2.2*k; dark=np.maximum(dark,.30*np.clip(1-r,0,1)*np.clip((h-b)/.0068+.6,0,1))
for a in(.80,1.125): dark=np.maximum(dark,.5*np.exp(-((s-a)/.0018)**2)*(h<.036)); 
for a in(.955,): dark=np.maximum(dark,.10*np.exp(-((s-a)/.0015)**2))
relief+=.5*nd.gaussian_filter(tan.astype(np.float32),1.5); even=lambda y,x:noise(H,W,y,x,False); relief+=.012*even(1.6,2)+.05*even(6,8)
col=col*(1+.022*even(30,40)+.018*even(1.5,1.8)+.03*tan*even(20,3))[:,:,None]*(1-dark)[:,:,None]
stain=np.clip(even(26,16)-1.75,0,1)*np.clip(1-abs(h-.055)/.05,0,1)*(s<.7); col=col*(1-stain[:,:,None]*np.float32((.12,.35,.62)))
ds=np.gradient(s,axis=1)*1000; dh=-np.gradient(h,axis=0)*1000; gx=np.gradient(relief,axis=1)/ds; gy=-np.gradient(relief,axis=0)/dh; w=1/np.sqrt(1+gx*gx+gy*gy)
save(srgb(col/.8),'onboard-strake-color',90); save(packed(-gx*w,-gy*w),'onboard-strake-normal',88)
print('bytes',total)
