"""Orientation as in scripts/verify-assets.mjs: 360x180 gray, |lat|<=60, cos lat weights; shift within 2 deg and better than mirrored / upside down.
Reference: the USGS mosaics (lon 0 centred). And the error of the mean color."""
import sys;sys.path.insert(0,'scripts')
import numpy as np;from PIL import Image
from color import *; from build import MOSAIC
lat=90-(np.arange(180)+.5);S=abs(lat)<=60;w0=np.cos(np.radians(lat))[:,None]*np.ones((1,360))
def cc(a,b):
    m=S[:,None]&(b>3); w=w0*m; f=lambda x:x-(x*w).sum()/w.sum(); a,b=f(a),f(b); return (a*b*w).sum()/np.sqrt((a*a*w).sum()*(b*b*w).sum())
for m,(f,c) in MOSAIC.items():
    r=np.load('work/'+f,mmap_mode='r'); r=np.nan_to_num(np.array(r[::4,::4,c] if r.ndim==3 else r[::4,::4])); r=np.array(Image.fromarray(r.astype(np.float32)).resize((360,180),Image.BOX)); a=np.array(Image.open(f'final/{m}.jpg').convert('L').resize((360,180),Image.BOX),float)
    best=lambda q:max((cc(np.roll(q,s,1),r),(s+180)%360-180) for s in range(360)); print(m,'shift/corr',best(a),'180 deg off',round(cc(np.roll(a,180,1),r),3),'mirror',best(a[:,::-1]),'upside down',best(a[::-1]))
    cs=[color(mean_spectrum(m,share=s)) for s in (0,.5,1)]; print('   rgb/Y ground only, used, Cassini only',[(c/(Y@c)).round(3).tolist() for c in cs])
