"""Global band maps of Ganymede and Callisto from the navigated PDS images -> work/<moon>_bands.npz"""
import sys,warnings;sys.path.insert(0,'scripts');warnings.filterwarnings('ignore')
import json,numpy as np
from scipy.ndimage import map_coordinates,median_filter,binary_dilation,gaussian_filter
from nav import Cam,law; from images import load; from merge import *; import merge as MG
rows={r['id']:r for r in json.load(open('dl/opus/index.json'))}; nav=json.load(open('work/nav.json'))
SETS=dict(Io=dict(   # full-disk color sequences, phase under 37 degrees, 1996-2001
  V='c0374575922 c0383655107 c0584334178 c0506501107 c0584396878 c0615693301 c0349746326 c0413570900 c0383600826 c0520873452 c0420626404 c0401740707 c0383758507',
  G='c0374575845 c0383655100 c0584333978 c0506501100 c0584396678 c0615693246 c0349746300 c0413570400 c0383600801 c0520873426 c0420626378 c0401740700 c0383758500',
  R='c0383655104 c0584333985 c0506501104 c0584396685 c0349746313 c0413570407 c0520873439 c0420626400 c0401740704 c0383758504',
  I7='c0383655111 c0374575945 c0584334185 c0584396885 c0615693324 c0349746336 c0413570907 c0383600833 c0520873465 c0420626407 c0401740711 c0383758511'),
 Callisto=dict(V='c0360198968 c0368211922 c0420426101 c1639952 c1639954 c1621300 c2052131 c2058325 c2060631',G='c0360198468 c0368211901 c0420426068 c2060635 c2058329 c1640000 c2052143 c1621309',B='c1639958 c2052135 c2060627 c1621303',O='c1640000 c1621306 c2052139 c2058329 c2060639',I7='c0368211945',I9='c0368211968 c0420426123'),
 Ganymede=dict(V='c0349632100 c0383768900 c0383768901 c0441013145 c0441013146 c1635657 c2058256 c2058300 c2058306 c2060827 c2063108 c1634231',G='c0349632200 c0383768868 c0383768869 c0441013078 c1635651 c2060847 c1634225 c2058254 c2058304 c2063116 c2063120',B='c1635659 c2058252 c2058302 c2058308 c2060831 c2060835 c2063124',O='c1635701 c2058254 c2058304 c2060843 c2063116 c2063120 c1634235',I7='c0349632122 c0383768922',I9='c0349632145 c0383768945 c0383768946 c0441013168 c0441013169'))
NORTH=json.load(open('work/north.json'))
def layer(k,moon):
    r=next(x for x in rows.values() if x['id'].endswith(k) and x['moon']==moon); n=dict(nav[r['id']]); n['north']=NORTH.get(k,n['north'])
    a,ifov=load(r); gll=r['ins'][0]=='G'; m=(a!=0) if gll else np.ones_like(a,bool); a=np.where(np.abs(a-median_filter(a,3))>.35*a.max(),median_filter(a,3),a)
    c=Cam(r,ifov); y,x=np.mgrid[:a.shape[0],:a.shape[1]]; d=np.hypot(x-n['cx'],y-n['cy']); rad=np.arcsin(c.R/c.d)/ifov; sky=m&(d>1.06*rad+2)&(d<1.8*rad)
    dark=np.median(a[sky]) if sky.sum()>300 else (np.median(a[m&(d>rad*1.03)]) if (m&(d>rad*1.03)).sum()>30 else 0)
    if not gll and abs(dark)>.02: dark=0      # calibrated I/F without sky in the frame
    a=a-dark; X,Y,mu,mu0=c.project(P,n['cx'],n['cy'],n['north'])
    bad=binary_dilation(~m|((a<.02*np.percentile(a[m],99))&(d<.97*rad)),iterations=3); s=max(0,.45*np.sqrt(max(0,(360/W*np.pi/180*c.R/(ifov*c.d))**2-1))); q=gaussian_filter(np.where(bad,0,a),s) if s>.3 else np.where(bad,0,a)
    A=map_coordinates(q,[Y,X],order=1,cval=0); V=map_coordinates((~bad).astype(float),[Y,X],order=1,cval=0); ok=(V>.99)&(mu>.2)&(mu0>.15)
    t=np.where(ok,A/np.maximum(law(mu0,mu,r['phase'],moon),1e-3),np.nan); 
    if gll: t=t/np.nanmedian(t)*(.5 if moon=='Ganymede' else .2)      # raw DN: the level is set by the overlaps
    w=np.where(ok,np.clip(mu-.2,0,1)*np.clip(mu0-.15,0,1),0)*edge_taper(ok)*(8/max(r['res'],8))**2
    return dict(r=t,w=w,res=r['res'],name=f"{k} {r['filter'][:7]} {r['res']:.0f}km g={r['phase']:.0f} dark={dark:.3g}",ref=.02 if gll else .1,cal=dict(w=np.where((mu>.38)&(mu0>.38),w,0)*edge_taper(ok&(mu>.38)&(mu0>.38)),**({} if gll else dict(phase=r['phase'],ref=1.5))))
for moon in sys.argv[1:]:
    out={}
    for b,ks in SETS[moon].items():
        print(moon,b); ls=[layer(k,moon) for k in ks.split()]
        # colors: leveled by the overlaps alone (no color step at a join). Brightness (Gcal): the calibration of Voyager holds the level,
        # and only light and view within 68 degrees of the vertical count: beyond, two images of one place differ by up to 40 %
        if b=='G': out['Gcal']=merge([{**l,**l['cal']} for l in ls])[0]; print(' for the colors:')
        mm,_=merge(ls); out[b]=mm; out['res_'+b]=MG.RES; print('  covered',round(100*(AREA*np.isfinite(mm)).sum()/AREA.sum(),1),'% mean',np.nansum(mm*AREA)/np.nansum(np.isfinite(mm)*AREA))
    np.savez_compressed(f'work/{moon}_bands.npz',**{k:v.astype(np.float32) for k,v in out.items()})
    from PIL import Image
    G=out['G']; g=np.nanmean(G); tile=[G/g/2,out['V']/np.nanmean(out['V'])/2]+[out[k]/G/np.nanmean(out[k]/G)/1.6 for k in (('V','R','I7','R') if moon=='Io' else ('V','B','O','I9'))]
    Image.fromarray((255*np.clip(np.nan_to_num(np.vstack([np.hstack([t[::2,::2] for t in tile[i:i+2]]) for i in (0,2,4)])),0,1)).astype(np.uint8)).save(f'prev/{moon}_bands.png')
