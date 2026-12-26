"""Color of each point from its band reflectances (all four moons, one method).

1. S(l), the mean disk's spectrum: the ground-based spectrum (spectra.py) times a factor linear in
   wavelength between the Cassini ISS full-disk geometric albedos at 420, 569, 647 and 752 nm (Mayorga et al. 2020,
   AJ 160, 238, arXiv:2009.05467, table 5 at phase 0, a mean over the moon's rotation).
   Both weigh equally: half the difference between them is the error of the mean color.
   Then the measured B-V of the disk sets the blue end (BV, below).
2. q_b = band map / its rotation mean, at 404 (violet), 480 (blue, from the fit BLUE), 559 (green) and 756 nm (near infrared).
3. reflectance(l) = S(l) x q(l), q linear in wavelength between the bands.
4. x sunlight x CIE 1931 observer -> linear sRGB, Sun = white.
Where near infrared was not photographed: ln q756 = a ln q559 + b ln(q404/q559), fitted where it was."""
import sys;sys.path.insert(0,'scripts')
import numpy as np
from spectra import *; from spectra import _f; from merge import AREA,LAT,LON,W,H,fill,P
from scipy.ndimage import gaussian_filter
CAS=dict(Io=(.341370,.621452,.670283,.756797),Europa=(.553986,.660793,.671382,.741602),Ganymede=(.369516,.428328,.433450,.451342),Callisto=(.149008,.182535,.182846,None))
CL=np.array([420.,569.,647.,752.])
def _mix(m,l=None,share=.5):
    """The ground-based spectrum and the Cassini albedos are two independent measurements: the correction is the
    geometric mean of both (share .5), relative to green; share 0 = ground only, 1 = Cassini only (error estimate)."""
    c=[x for x in CAS[m] if x]; k=CL[:len(c)]; f=np.array(c)/disk(m,k); f=c[1]/disk(m,k)[1]*(f/f[1])**share; l=L if l is None else l; return disk(m,l)*np.interp(l,k,f)
# Third measurement, and the most exact one (0.02 mag): the B-V of the whole disk, mean over the rotation (Harris 1961, in
# Kuiper & Middlehurst, Planets and Satellites, p. 272; copied in NASA X-922-74-112, 1974, table IV, ntrs.nasa.gov/citations/19740014371).
# The spectrum is multiplied by a factor, exponential in wavelength below 550 nm, that gives this B-V. Bands: Bessell 1990; Sun 0.65.
BV=dict(Io=1.17,Europa=.87,Ganymede=.83,Callisto=.86)
_l=np.arange(360.,700,5); _s=np.interp(_l,360+10*np.arange(len(_f['solarIrradiance'])),_f['solarIrradiance'])
_B=np.interp(_l,range(360,570,10),[0,.030,.134,.567,.920,.978,1,.978,.935,.853,.740,.640,.536,.424,.325,.235,.150,.095,.043,.009,0])*_s
_V=np.interp(_l,range(470,710,10),[0,.030,.163,.458,.780,.967,1,.973,.898,.792,.684,.574,.461,.359,.270,.197,.135,.081,.045,.025,.017,.013,.009,0])*_s
def bv(refl): r=refl(_l); return .65-2.5*np.log10((_B*r).sum()/_B.sum()/((_V*r).sum()/_V.sum()))
_tilt=lambda l,t:np.exp(-t*np.clip(550-l,0,None)/110)
def _solve(m):
    a,b=-1.,1.
    for _ in range(40): t=(a+b)/2; a,b=(t,b) if bv(lambda l:_mix(m,l)*_tilt(l,t))<BV[m] else (a,t)
    return t
_T={}
def mean_spectrum(m,l=None,share=.5,fit=True):
    l=L if l is None else np.asarray(l,float)
    if not fit: return _mix(m,l,share)
    if m not in _T: _T[m]=_solve(m)
    return _mix(m,l,share)*_tilt(l,_T[m])
ROT=np.cos(np.radians(LAT))**2                    # weight of a latitude in the disk seen from the equator, mean over the rotation
def rmean(x): k=np.isfinite(x); return (np.where(k,x,0)*ROT).sum()/(k*ROT).sum()
BL=np.array([404.,480.,559.,756.]); HAT=np.array([np.interp(L,BL,e) for e in np.eye(4)])
# blue (480 nm) follows violet less than a straight line: ln(B/G) = a ln G + b ln(V/G), fitted on Voyager's blue
# images (io_blue.py for Io, this file's main for the others); residual 0.029, 0.045, 0.038, 0.066
BLUE=dict(Io=(-.145,.262),Europa=(-.266,.424),Ganymede=(-.037,.436),Callisto=(-.008,.566))
def K(m): return WEIGHT@(mean_spectrum(m)*HAT).T        # rgb = K @ (q404,q480,q559,q756)
if __name__=='__main__':
    for m in sys.argv[1:]:
        d=np.load(f'work/{m}_bands.npz'); q={b:d[b]/rmean(d[b]) for b in d.files if not b.startswith('res')}; v,g=q['V'],q['G']; s=2
        sm=lambda x:gaussian_filter(np.nan_to_num(x),s)/np.maximum(gaussian_filter(np.isfinite(x)*1.,s),1e-3); ok=np.isfinite(v)&np.isfinite(g)&(abs(LAT)<60)
        S=mean_spectrum(m); c=color(S); print(m,'mean rgb',c.round(4),'rgb/Y',(c/(Y@c)).round(3),'Y',round(Y@c,3),'factor Cassini/ground',(np.array([x for x in CAS[m] if x])/disk(m,CL[:len([x for x in CAS[m] if x])])).round(3))
        print('  spread (std) of ln q: V %.3f G %.3f V/G %.3f'%tuple(np.sqrt(np.average((x[ok]-np.average(x[ok],weights=AREA[ok]))**2,weights=AREA[ok])) for x in (np.log(sm(v)),np.log(sm(g)),np.log(sm(v)/sm(g)))))
        for b,l in (('B',480.),('O',590.),('R',671.),('I7',756.),('I9',968.)):
            if b not in q or np.isfinite(q[b]).mean()<.03: continue
            k=ok&np.isfinite(q[b]); lg,lvg,lb=np.log(sm(g))[k],np.log(sm(v)/sm(g))[k],np.log(sm(q[b])/sm(g))[k]; w=np.sqrt(AREA[k])
            f=np.linalg.lstsq(np.stack([lg,lvg,np.ones_like(lg)],1)*w[:,None],lb*w,rcond=None)[0]; res=lb-(f[0]*lg+f[1]*lvg+f[2]); sd=lambda x:np.sqrt(np.average((x-np.average(x,weights=w))**2,weights=w))
            pred=np.interp(l,[404,559],[1,0])*lvg if l<559 else 0*lvg
            print(f'  {b}{l:.0f}/G: std {sd(lb):.3f}; fit {f.round(3)} residual {sd(res):.3f}; '+(f'interpolated from V and G: residual {sd(lb-pred):.3f}' if l<559 else ''))
