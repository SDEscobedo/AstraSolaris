"""Merge normalized images of one filter into a global map (east longitude -180..180, north up).

Each image is divided by the reflectance law, weighted by (mu*mu0) and by its sharpness, with weights that
fall smoothly to zero at the edge of its valid area (no step at a join). One gain per image is solved
by least squares from the overlaps (log ratio), so that images taken at different phase angles agree."""
import numpy as np
from scipy.ndimage import distance_transform_edt,gaussian_filter
W,H=1440,720
lon=(np.arange(W)+.5)*360/W-180; lat=90-(np.arange(H)+.5)*180/H
LON,LAT=np.meshgrid(lon,lat); P=np.stack([np.cos(np.radians(LAT))*np.cos(np.radians(LON)),np.cos(np.radians(LAT))*np.sin(np.radians(LON)),np.sin(np.radians(LAT))],-1)
AREA=np.cos(np.radians(LAT))
def edge_taper(valid,deg=4):
    v=np.hstack([valid[:,-W//4:],valid,valid[:,:W//4]]); d=distance_transform_edt(np.pad(v,((1,1),(0,0)),constant_values=True))[1:-1,W//4:-W//4 or None][:,:W]
    return np.clip(d/(deg*W/360),0,1)
def merge(layers,verbose=True):
    """layers: list of dict(r=map with nan, w=weight, name, ref=trust of its own calibration)"""
    n=len(layers); A=[];b=[];lab=[]
    for i in range(n):
        for j in range(i+1,n):
            a,c=layers[i],layers[j]; m=(a['w']>0)&(c['w']>0)&(a['r']>0)&(c['r']>0); w=(AREA*np.minimum(a['w'],c['w']))[m]; s=w.sum()/AREA.sum()
            if m.sum()<200: continue
            d=np.average(np.log(a['r'][m]/c['r'][m]),weights=w); row=np.zeros(n); row[i]=1; row[j]=-1; k=np.sqrt(s*100+1e-9); A.append(row*k); b.append(-d*k); lab.append((a['name'],c['name'],np.exp(d)))
    # calibrated images: ln gain = c + slope x phase angle (the moon's phase curve, the same for every image), held by `ref`.
    # Overlaps lie near the limbs, where the law is least exact; without this the level drifts around the moon.
    curve=any('phase' in l for l in layers)
    if curve: A=[np.r_[r,0,0] for r in A]
    for i in range(n):
        row=np.zeros(n+2*curve); row[i]=layers[i]['ref']; 
        if 'phase' in layers[i]: row[n]=-row[i]; row[n+1]=-row[i]*layers[i]['phase']/30
        A.append(row); b.append(0)
    if curve: A.append(np.r_[np.zeros(n),1,0]); b.append(0)
    sol=np.linalg.lstsq(np.array(A),np.array(b),rcond=None)[0]; g=np.exp(sol[:n])
    if curve and verbose: print('   phase curve: %.3f mag per degree'%(1.0857*sol[n+1]/30))
    num=sum(np.nan_to_num(l['r'])*l['w']*x for l,x in zip(layers,g)); den=sum(l['w'] for l in layers)
    out=np.where(den>1e-9,num/np.maximum(den,1e-9),np.nan)
    global RES; RES=np.where(den>1e-9,sum(l['w']*l['res'] for l in layers)/np.maximum(den,1e-9),np.nan)   # km per pixel of the sources, weighted
    if verbose:
        for l,x in zip(layers,g):
            m=(l['w']>1e-6)&np.isfinite(out)&(l['r']>0); rs=np.average((np.log(np.maximum(l['r'],1e-3)*x/out))[m]**2,weights=(l['w']*AREA)[m])**.5
            print(f"   {l['name']:34s} gain {x:.3f}  covers {100*(AREA*m).sum()/AREA.sum():4.1f}%  rms difference from the merged map {100*rs:.1f}%")
    return out,g
def fill(m,sig=3):
    """no data -> smooth local mean (Gaussian of growing width); returns the filled map and the mask of filled pixels."""
    bad=~np.isfinite(m); out=np.where(bad,0,m); 
    for s in (4,8,16,32,64,128):
        if not bad.any(): break
        k=np.isfinite(m)*AREA; a=gaussian_filter(np.where(np.isfinite(m),m,0)*AREA,s,mode=('nearest','wrap')); c=gaussian_filter(k,s,mode=('nearest','wrap')); ok=bad&(c>.02); out[ok]=(a/np.maximum(c,1e-9))[ok]; bad=bad&~ok
    return out,~np.isfinite(m)
