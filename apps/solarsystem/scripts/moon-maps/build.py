"""Final maps: color from the calibrated band maps, detail from the USGS gray mosaics.
usage: build.py [Io Europa Ganymede Callisto]   -> final/<moon>.jpg, <moon>_mask.png, <moon>.json

  M  USGS mosaic (4096 x 2048), G band map at 559 nm, reflectance normalized to normal albedo
  brightness = K x M', M' = LP(M) (M/LP(M))^g, K = LP(G)/LP(M)      (LP: Gaussian on the sphere)
     The mosaic gives only what is finer than the filter; every step between its frames that is wider than
     the filter goes, because K brings the level of G.  g (0.5-1.5) is the measured local slope between
     the two maps' contrast at 40-150 km: it undoes contrast stretching and weakens printed shading.
  color = reflectance ratios V/G and 756/G (smoothed), color.py, relative to green
No data in the mosaic: K x LP(M) (the local mean). Nothing is drawn by hand."""
import sys,warnings;sys.path.insert(0,'scripts');warnings.filterwarnings('ignore')
import json,numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter,gaussian_filter1d,zoom,binary_dilation
from color import *; from nav import RADIUS
W4,H4=4096,2048; CO=np.cos(np.radians(90-(np.arange(H4)+.5)*180/H4))
def blur(x,km,R):
    """wide Gaussians are computed on a grid reduced by area averages (still >= 4 pixels per width)"""
    h,w=x.shape; f=1
    while w>256 and km/R/np.pi*h/f>8: f*=2; w//=2
    if f==1: return _blur(x.astype(np.float32),km,R)
    a=np.cos(np.radians(90-(np.arange(h)+.5)*180/h))[:,None].astype(np.float32); r=lambda y:y.reshape(h//f,f,w,f).mean((1,3)); y=_blur(r(x*a)/r(np.broadcast_to(a,x.shape)),km,R).astype(np.float32); y=np.hstack([y[:,-2:],y,y[:,:2]])
    return np.array(Image.fromarray(y).resize(((w+4)*f,h),Image.BICUBIC))[:,2*f:-2*f]
def _blur(x,km,R):
    """Gaussian of `km` on the sphere: along each parallel (FFT, width / cos lat), then along the meridian over the pole"""
    h,w=x.shape; c=np.cos(np.radians(90-(np.arange(h)+.5)*180/h)); s=km/R/c/(2*np.pi)*w; f=np.fft.rfftfreq(w)
    y=np.fft.irfft(np.fft.rfft(x,axis=1)*np.exp(-2*(np.pi*f[None]*s[:,None])**2),w,axis=1); n=min(h//2,int(4*km/R/np.pi*h)+2); r=np.roll(y,w//2,1)
    z=np.vstack([r[:n][::-1],y,r[-n:][::-1]]); a=np.r_[c[:n][::-1],c,c[-n:][::-1]][:,None]; s2=km/R/np.pi*h
    return (gaussian_filter1d(z*a,s2,axis=0)/gaussian_filter1d(np.broadcast_to(a,z.shape).copy(),s2,axis=0))[n:n+h]
def lp(x,v,km,R):
    """blur of valid data only, wider where there is none"""
    out=None
    for k in (km,3*km,9*km,27*km,81*km):
        b=blur(v*1.,k,R); y=blur(np.where(v,x,0),k,R)/np.maximum(b,1e-6); t=np.clip(b/.25,0,1)
        out=(y*t,1-t) if out is None else (out[0]+out[1]*t*y,out[1]*(1-t))
    return out[0]+out[1]*y
def up(x): return np.array(Image.fromarray(np.hstack([x[:,-8:],x,x[:,:8]]).astype(np.float32)).resize((W4+int(16*W4/W),H4),Image.BICUBIC))[:,int(8*W4/W):][:,:W4]
MOSAIC=dict(Io=('io_merge.npy',1),Europa=('europa_bw.npy',0),Ganymede=('gan_bw.npy',0),Callisto=('cal_bw.npy',0))
IR=dict(Europa=(-.308,-.225),Ganymede=(-.186,.086),Callisto=(0,0))     # ln(756/G) = a ln G + b ln(V/G); color.py. Callisto: too little coverage, none
SMOOTH=dict(Io=14,Europa=20,Ganymede=25,Callisto=100)
GMAX=dict(Io=2.5,Europa=1.5,Ganymede=1.5,Callisto=1.5)
CLIP=dict(Io=(.2,99.8),Europa=(.2,99.8),Ganymede=(.5,99.5),Callisto=(2,98))
FADE=dict(Io=68,Europa=65,Ganymede=62,Callisto=50)
# Brightness of the whole disk over the rotation, V: full range in magnitudes (Harris 1961, copied in NASA X-922-74-112, 1974,
# table V, with the side that is brighter), and the west longitude of the brightest disk where the map must not decide it.
# Callisto: away from opposition the trailing side is ~12 % brighter (Moore et al. 2004, Jupiter, ch. 17); at phase 0 both are almost equal.
RANGE=dict(Io=.21,Europa=.34,Ganymede=.16,Callisto=.16); PEAK=dict(Callisto=270)
def disk_level(m,B):
    """One smooth factor exp(cos(lat)(a cos lon + b sin lon)), nothing finer than a hemisphere: the images fix the
    ratios of neighbouring places well, but the level around the globe hangs on the phase curve of each image"""
    s=np.array(Image.fromarray(B.astype(np.float32)).resize((360,180),Image.BOX)); la=np.radians(90-(np.arange(180)+.5))[:,None]; lo=np.radians(np.arange(360)-179.5)[None]; Ws=np.arange(0,360,10)
    wt=np.array([np.maximum(np.cos(la)*np.cos(lo+np.radians(w)),0)*np.cos(la) for w in Ws]); curve=lambda h:(lambda y:-2.5*np.log10(y/y.mean()))((wt*(s*np.exp(np.cos(la)*(h.conjugate()*np.exp(1j*lo)).real))[None]).sum((1,2)))
    har=lambda g:-(g*np.exp(-1j*np.radians(Ws))).mean()*2       # first harmonic, toward the brightest east longitude
    c0=har(curve(0j)); u=np.exp(-1j*np.radians(PEAK[m])) if m in PEAK else c0/abs(c0); amp=RANGE[m]/2; h=0j
    for _ in range(25):
        g=curve(h); h+=.8*(amp*u-har(g)); amp*=(RANGE[m]/np.ptp(g))**.5
    g=curve(h); print(m,'disk: range before %.2f, now %.2f mag, brightest W%d; factor %.3f to %.3f'%(np.ptp(curve(0j)),np.ptp(g),Ws[g.argmin()],np.exp(-abs(h)),np.exp(abs(h))))
    La=np.radians(90-(np.arange(H4)+.5)*180/H4)[:,None]; Lo=np.radians((np.arange(W4)+.5)*360/W4-180)[None]
    return np.exp(np.cos(La)*(h.conjugate()*np.exp(1j*Lo)).real).astype(np.float32)
def build(m):
    R=RADIUS[m]; d=np.load(f'work/{m}_bands.npz'); f,c=MOSAIC[m]; a=np.load('work/'+f,mmap_mode='r'); a=a[...,c] if a.ndim==3 else a; a=np.array(a,np.float32)
    v=np.isfinite(a)&(a>0); n=v.reshape(H4,2,W4,2).sum((1,3)); M=np.where(v,a,0).reshape(H4,2,W4,2).sum((1,3))/np.maximum(n,1); vm=n>=2
    if m!='Io': vm&=M>.12*np.median(M[vm])       # black gores and frame edges of the mosaic
    vm=~binary_dilation(~vm,iterations=2)
    g=d['G']/rmean(d['G']); vg=np.isfinite(g); res=np.where(np.isfinite(d['res_G']),d['res_G'],40)
    gc=d['Gcal']/rmean(d['Gcal']) if 'Gcal' in d.files else g; vg=np.isfinite(gc); G=up(np.where(vg,gc,0))/np.maximum(up(vg*1.),.5); VG=up(vg*1.)>.98; RS=np.clip(up(gaussian_filter(res,6)),4,80)
    both=VG&vm
    # local contrast slope of the mosaic against the calibrated band
    bp=lambda x,v:np.log(np.maximum(lp(x,v,40,R),1e-3)/np.maximum(lp(x,v,150,R),1e-3)); bG=bp(G,VG)
    # the mosaic is first blurred to the band map's own resolution: otherwise the slope is measured too low and detail is lost
    sk=(5,10,20,40); y=np.interp(np.log(np.maximum(.6*RS,5)),np.log(sk),np.arange(4)); Mb=sum(np.clip(1-abs(y-i),0,1)*lp(M,vm,k,R) for i,k in enumerate(sk)); bM=bp(Mb,vm)
    cov=lp(bM*bG,both,300,R); var=lp(bM*bM,both,300,R); vG=lp(bG*bG,both,300,R); cc=cov/np.sqrt(var*vG); sl=np.sqrt(vG/var)*np.clip(cc/.7,0,1); w=blur(both*1.,300,R); g0=np.average(sl,weights=CO[:,None]*both)
    gam=np.clip(sl*np.clip(w,0,1)+g0*(1-np.clip(w,0,1)),.5,GMAX[m])
    # contrast limit: where the detail does not follow the calibrated albedo (cc low) and is stronger than usual, it is
    # low-Sun relief; its local rms is brought down to 1.3 x the moon's median (up to 5.3 x where albedo explains it)
    t0=np.where(vm,np.log(np.clip(M/lp(M,vm,25,R),.05,8)),0)*gam; rms=np.sqrt(np.maximum(lp(t0*t0,vm,60,R),1e-8)); med=np.median(rms[::4,::4][(vm&both)[::4,::4]]); c2=np.clip(cc,0,1)**2*np.clip(w,0,1); lim=np.minimum(1,med*(1.3+4*c2)/rms); limited=(lim<.7); gam=gam*lim
    levels=(12,25,50,110); x=np.interp(np.log(1.0*RS),np.log(levels),np.arange(4)); B=0
    for i,km in enumerate(levels):
        LM=lp(M,vm,km,R); K=lp(np.where(both,G,0),both,km,R)/np.maximum(lp(np.where(both,M,0),both,km,R),1e-3); P=np.where(vm,np.clip(M/LM,.05,8),1)**gam; t=np.clip(1-abs(x-i),0,1); B=B+t*K*LM*P/np.maximum(lp(P,vm,km,R),.2)
    B=B*disk_level(m,B)
    # color
    sm=lambda q:lp(np.nan_to_num(q),np.isfinite(q),SMOOTH[m],R); lv=np.log(sm(d['V']/rmean(d['V']))/sm(np.where(np.isfinite(d['V']),g,np.nan))); lo,hi=np.percentile(lv[np.abs(LAT)<60],CLIP[m]); lv=np.clip(lv,lo,hi)
    lg=np.log(sm(g))
    if m=='Io': li=np.log(sm(d['I7']/rmean(d['I7']))/sm(np.where(np.isfinite(d['I7']),g,np.nan))); lo,hi=np.percentile(li[np.abs(LAT)<60],CLIP[m]); li=np.clip(li,lo,hi)
    else: li=IR[m][0]*lg+IR[m][1]*lv
    # near the poles every image is seen and lit at grazing angles: the color goes over to a wide mean there
    fade=np.clip((np.abs(LAT)-FADE[m])/15,0,1); wide=lambda q:q*(1-fade)+fade*lp(q*1.,(np.abs(LAT)<FADE[m]+8),350,R); lv,li=wide(lv),wide(li)
    lb=BLUE[m][0]*wide(lg)+BLUE[m][1]*lv; k=K_(m); rgb=np.stack([k[j,0]*np.exp(up(lv))+k[j,1]*np.exp(up(lb))+k[j,2]+k[j,3]*np.exp(up(li)) for j in range(3)],-1)*B[...,None]
    return rgb,dict(M=M,vm=vm,VG=VG,gam=gam,B=B,g0=g0,limited=limited)
from color import K as K_
def albedo_mean(rgb):
    """The model's mean (scripts/build-albedos.mjs): cos^3(lat) weights on 360x180, without pixels under .003"""
    s=np.stack([np.array(Image.fromarray(rgb[...,i].astype(np.float32)).resize((360,180),Image.BOX)) for i in range(3)],-1); la=np.radians(90-(np.arange(180)+.5)); w=np.cos(la)[:,None]**3*np.ones((1,360)); y=s@Y; w=np.where(y<.003,0,w)
    return (s*w[...,None]).sum((0,1))/w.sum()
PUB=dict(Io=.63,Europa=.67,Ganymede=.43,Callisto=.17)
if __name__=='__main__':
    for m in sys.argv[1:] or list(MOSAIC):
        rgb,x=build(m); mean=albedo_mean(rgb); top=np.percentile(rgb.max(-1)[::2,::2],99.95); s=.97/top; e=np.clip(rgb*s,0,1); im=(255*srgb(e)+.5).astype(np.uint8); Image.fromarray(im).save(f'final/{m}.jpg',quality=88,subsampling=0 if m=='Io' else 2,optimize=True)
        Image.fromarray(((x['vm']*1+x['VG']*2)*85).astype(np.uint8)).resize((1024,512),0).save(f'final/{m}_mask.png'); back=np.array(Image.open(f'final/{m}.jpg'))/255.; back=np.where(back<=.04045,back/12.92,((back+.055)/1.055)**2.4); mm=albedo_mean(back)
        A=CO[:,None]*np.ones((1,W4)); no=lambda q:round(float(100*(A*q).sum()/A.sum()),2)
        q=dict(mean_linear=(Y@mm).round(4),gain=round(float(PUB[m]/(2/3*(Y@mm))),4),clipped_percent=no((rgb*s).max(-1)>1),rgb_over_Y=(mm/(Y@mm)).round(3).tolist(),mosaic_missing_percent=no(~x['vm']),band_missing_percent=no(~x['VG']),both_missing_percent=no(~x['VG']&~x['vm']),relief_reduced_percent=no(x['limited']),contrast_slope=[round(float(v),2) for v in (x['g0'],x['gam'].min(),x['gam'].max())],p1_p99_8bit=np.percentile(im[...,1],[1,50,99]).tolist())
        q['mean_linear']=float(q['mean_linear']); json.dump(q,open(f'final/{m}.json','w'),indent=1); print(m,q); Image.fromarray(im[::3,::3]).save(f'prev/{m}_final.png')
