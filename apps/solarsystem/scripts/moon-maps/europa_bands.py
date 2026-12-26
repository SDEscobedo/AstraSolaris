"""Global band maps of Europa from the USGS controlled, calibrated Galileo and Voyager images (CC0)."""
import sys,warnings;sys.path.insert(0,'scripts');warnings.filterwarnings('ignore')
import json,numpy as np,rasterio
from scipy.ndimage import map_coordinates,binary_dilation,median_filter
from nav import Cam,law
from merge import *; import merge as MG
rows=[r for r in json.load(open('dl/europa_ssi/index.json')) if r['filter']!='CLEAR' and r['phase']<66 and r['gsd']>1500 and 'E4' not in r['obs']]+json.load(open('dl/europa_vgr/index.json'))
def layer(r):
    s=rasterio.open(r['file']); a=s.read(1).astype(np.float32); a[~((a>0.02)&(a<5))]=np.nan; t=s.transform; m=np.pi*1560800
    f=max(1,int(360/W*m/180/t.a))
    if f>1: a=np.nanmean(a[:a.shape[0]//f*f,:a.shape[1]//f*f].reshape(a.shape[0]//f,f,a.shape[1]//f,f),(1,3))
    bad=binary_dilation(~np.isfinite(a),iterations=1); X=((LON%360)-180)*m/180; Y=LAT*m/180; x=np.clip((X-t.c)/(t.a*f)-.5,-.5,None); n=a.shape[1]; wide=n*t.a*f>1.98*m
    if wide: x=np.clip(x,0,n-1)
    y=(Y-t.f)/(t.e*f)-.5
    A=map_coordinates(np.nan_to_num(a),[y,x],order=1,cval=0); V=map_coordinates((np.isfinite(a)).astype(np.float32),[y,x],order=1,cval=0)
    c=Cam(dict(moon='Europa',**{k:r[k] for k in ('dist','phase','olonW','olat','slonW','slat')}),1e-5); _,_,mu,mu0=c.project(P,0,0,0)
    ok=(V>.99)&(mu>.2)&(mu0>.15); q=np.where(ok,A/np.maximum(law(mu0,mu,r['phase']),1e-3),np.nan)
    # the files are cut at longitude 0: bridge the missing columns there from both sides
    k=np.arange(W//2-20,W//2+20)
    for j in range(H):
        v=ok[j,k]
        if v[:6].all() and v[-6:].all() and not v.all(): q[j,k]=np.interp(k,k[v],q[j,k][v]); ok[j,k]=True
    md=np.nanmedian(q); lo=ok&(q<.4*md)                 # data-drop lines
    ok&=~binary_dilation(lo,iterations=3)
    w=np.where(ok,np.clip(mu-.2,0,1)*np.clip(mu0-.15,0,1),0)*edge_taper(ok)*(5/max(r['gsd']/1000,5))**2
    return dict(res=r['gsd']/1000,r=np.where(ok,q,np.nan),w=w,name=f"{r['obs']} {r['gsd']/1000:.1f}km g={r['phase']:.0f}",ref=.3 if r['phase']<15 and r['obs'][0]!='c' else .02)
out={}
for band,fl in dict(V=['VIOLET'],B=['BLUE'],G=['GREEN'],O=['ORANGE'],I7=['IR-7560'],I9=['IR-9680']).items():
    print(band); ls=[layer(r) for r in rows if r['filter'] in fl]; m,g=merge(ls); out[band]=m; out['res_'+band]=MG.RES; print('  covered',round(100*(AREA*np.isfinite(m)).sum()/AREA.sum(),1),'% mean',np.nansum(m*AREA)/np.nansum(np.isfinite(m)*AREA))
np.savez_compressed('work/Europa_bands.npz',**{k:v.astype(np.float32) for k,v in out.items()})
from PIL import Image
G=out['G']; tile=[out[k] for k in ('G','V')]+[out['V']/G,out['B']/G/1.2,out['O']/G/1.3,out['I7']/G/1.5]
Image.fromarray((255*np.clip(np.nan_to_num(np.vstack([np.hstack([t[::2,::2] for t in tile[i:i+2]]) for i in (0,2,4)])),0,1)).astype(np.uint8)).save('prev/eurbands.png')
