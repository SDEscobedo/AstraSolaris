"""Contrast of the maps against single calibrated images, place by place.

Patch of 600 x 600 km (tangent plane) around each place. Image: I/F divided by the light law, at its own resolution.
Map (green, linear) and present USGS mosaic: blurred to the image's resolution. Printed for each image:
 place/ring  mean within r km of the place / mean of the ring 1.6 r - 3 r
 kept        slope of ln(map) on ln(image), low frequencies (> 150 km) taken out of neither; r = correlation"""
import sys;sys.path.insert(0,'scripts')
import json,numpy as np,rasterio,warnings;warnings.filterwarnings('ignore')
from PIL import Image;from scipy.ndimage import map_coordinates,gaussian_filter
from nav import Cam,law,RADIUS;from images import load
rows={r['id']:r for r in json.load(open('dl/opus/index.json'))};nav=json.load(open('work/nav.json'));NORTH=json.load(open('work/north.json'))
EU=json.load(open('dl/europa_ssi/index.json'))+json.load(open('dl/europa_vgr/index.json'))
PL=dict(
Europa=[('Pwyll rays, bright',-25.2,271.4,90),('Dyfed Regio, dark',10,250,130),('Argadnel Regio, dark',-14.6,208.5,130),('Annwn Regio, dark',20,320,130),('Tara Regio, dark',-10,75,130),('Minos Linea, line',45.3,195.7,0),('Cadmus Linea, line',27.8,173,0),('Belus Linea, line',11.8,228,0)],
Ganymede=[('Galileo Regio, dark',38,140,350),('Osiris, bright',-38.1,166.4,110),('Tros, bright',11.1,27.3,80),('Marius Regio, dark',12,199,300),('Uruk Sulcus, bright',0,165,130),('Nicholson Regio, dark',-20,0,300)],
Callisto=[('Valhalla center, bright',14.7,56,200),('Asgard center, bright',32.2,139.9,100),('Burr, bright',42.7,135.5,50),('Lofn, bright',-56.5,22.3,110),('dark plains 0 N 20 W',0,20,200),('Doh, bright',30.6,141.4,40)],
Io=[('Pele deposit',-18.7,255.3,450),('Loki Patera, dark',12.6,308.8,80),('Colchis Regio, white',5,205,250),('Bosphorus Regio, white',0,120,250),('Prometheus ring',-1.5,153.9,60),('Pillan, dark',-12,243,130)])
def pts(lat,W,half,step):
    a,b=np.radians(lat),np.radians(-W);o=np.array([np.cos(a)*np.cos(b),np.cos(a)*np.sin(b),np.sin(a)]);e=np.array([-np.sin(b),np.cos(b),0]);n=np.cross(o,e);x=np.arange(-half,half+step/2,step);X,Yy=np.meshgrid(x,-x);return X,Yy,o,e,n
def image(m,r,P):
    if m=="Europa":
        s=rasterio.open(r['file']);t=s.transform;lon=np.degrees(np.arctan2(P[...,1],P[...,0]));lat=np.degrees(np.arcsin(P[...,2]));k=np.pi*1560800;X=((lon%360)-180)*k/180;Yy=lat*k/180;x=(X-t.c)/t.a-.5;y=(Yy-t.f)/t.e-.5
        x0,y0=max(0,int(x.min())-2),max(0,int(y.min())-2);ww,hh=int(min(s.width,x.max()+3))-x0,int(min(s.height,y.max()+3))-y0
        if ww<5 or hh<5 or ww*hh>4e7: return None
        w=rasterio.windows.Window(x0,y0,ww,hh)
        a=s.read(1,window=w).astype(np.float32);v=(a>.02)&(a<5);A=map_coordinates(np.where(v,a,0),[y-y0,x-x0],order=1);V=map_coordinates(v*1.,[y-y0,x-x0],order=1);c=Cam(dict(moon=m,**{q:r[q] for q in ('dist','phase','olonW','olat','slonW','slat')}),1e-5);_,_,mu,mu0=c.project(P,0,0,0);res=r['gsd']/1000
    else:
        n=dict(nav[r['id']]);n['north']=NORTH.get(r['id'].split('-')[-1],n['north']);a,f=load(r);c=Cam(r,f);X,Yy,mu,mu0=c.project(P,n['cx'],n['cy'],n['north']);gl=r['ins'][0]=='G'
        y,x=np.mgrid[:a.shape[0],:a.shape[1]];d=np.hypot(x-n['cx'],y-n['cy']);rad=np.arcsin(c.R/c.d)/f;mk=(a!=0) if gl else np.ones_like(a,bool);sky=mk&(d>1.06*rad+2)&(d<1.8*rad);dk=np.median(a[sky]) if sky.sum()>300 else 0
        if not gl and abs(dk)>.02: dk=0
        V=map_coordinates(mk*1.,[Yy,X],order=1,cval=0);A=map_coordinates(a-dk,[Yy,X],order=1);res=r['res']
    ok=(V>.99)&(mu>.45)&(mu0>.4)
    return np.where(ok,A/np.maximum(law(mu0,mu,r['phase'],m),1e-3),np.nan),res/np.sqrt(np.nanmean(np.where(ok,mu,np.nan)))
def samp(a,P): h,w=a.shape;lon=np.arctan2(P[...,1],P[...,0]);lat=np.arcsin(P[...,2]);return map_coordinates(a,[(.5-lat/np.pi)*h-.5,((lon/2/np.pi+.5)*w-.5)%w],order=1,mode='nearest')
def cands(m):
    if m=='Europa': return [r for r in EU if r['filter'] in('GREEN','CLEAR','RED') and r['phase']<45 and 'E4' not in r['obs']]
    return [r for r in rows.values() if r['moon']==m and r['filter'].startswith(('Green','Orange') if m!='Io' else 'Green') and r['id'] in nav and nav[r['id']]['r']>.85 and r['phase']<40 and r['res']<36]
def run(m,path,verbose=True):
    a=np.array(Image.open(path).convert('RGB'))/255.;a=np.where(a<=.04045,a/12.92,((a+.055)/1.055)**2.4)[...,1].astype(np.float32);U=np.load('work/'+dict(Io='io_merge',Europa='europa_bw',Ganymede='gan_bw',Callisto='cal_bw')[m]+'.npy',mmap_mode='r')[...,1 if m=='Io' else 0];U=np.nan_to_num(np.array(U[::2,::2]));out=[]
    for name,lat,W,rr in PL[m]:
        half=max(250,3*rr);got=[]
        for r in cands(m):
            c=Cam(dict(moon=m,**{q:r[q] for q in ('dist','phase','olonW','olat','slonW','slat')}),1e-5);_,_,mu,mu0=c.project(pts(lat,W,1,1)[2],0,0,0)
            if mu<.5 or mu0<.45: continue
            res0=r.get('res') or r['gsd']/1000;step=max(res0/2,3);X,Yy,o,e,n=pts(lat,W,half,step);P=o+(X[...,None]*e+Yy[...,None]*n)/RADIUS[m];P/=np.linalg.norm(P,axis=-1,keepdims=True)
            q=image(m,r,P)
            if q is None or np.isfinite(q[0]).mean()<.6: continue
            got.append((q[1]/(1+(r['filter']!='GREEN' and r['filter']!='Green')*0),r,q[0],X,Yy,P,step))
        got.sort(key=lambda g:g[0])
        for res,r,q,X,Yy,P,step in got[:3]:
            s=.6*res/step;M,B=[gaussian_filter(samp(x,P),s) for x in (a,U)];ok=np.isfinite(q)&(q>0)&(M>0)&(B>1);R=np.hypot(X,Yy);f=lambda z:(z[ok&(R<rr)].mean()/z[ok&(R>1.6*rr)&(R<3*rr)].mean()) if rr else (np.percentile(z[ok],2)/np.median(z[ok]))
            L=[np.log(z[ok]) for z in (q,M,B)];sl=lambda z:(np.cov(L[0],z)[0,1]/L[0].var(),np.corrcoef(L[0],z)[0,1]);k1,k2=sl(L[1]),sl(L[2]);out.append((name,r['id'],f(q),f(M),k1))
            if verbose: print(f"{m:8s} {name:26s} {r['id'][-14:]:14s} {r['filter'][:6]:6s} {res:5.1f}km g{r['phase']:.0f} | image {f(q):.3f} map {f(M):.3f} USGS {f(B):.3f} | kept map {k1[0]:.2f} (r {k1[1]:.2f}) USGS {k2[0]:.2f} (r {k2[1]:.2f})")
    return out
if __name__=='__main__':
    for m in sys.argv[1:] or PL: run(m,f'final/{m}.jpg')
