"""Geometry and photometry for global images of a moon.

An image is described by the observer's distance and sub-observer point, the sub-solar point (from the
PDS metadata), the camera's angle per pixel, and three numbers fitted here: the column and line of the
disk's center and the angle of the moon's north in the picture. The fit renders the USGS gray mosaic
with that geometry and light and maximizes the correlation with the photograph.

Reflectance law (McEwen 1991, Icarus 92, 298): I/F = B(phase) [2 L mu0/(mu0+mu) + (1-L) mu0]. L(phase)
for icy moons falls from 1 at full phase; here L = 1 - 0.019 g + 0.000242 g^2 - 0.00000146 g^3 (McEwen 1996,
LPSC 27, 841, as the model uses for the Moon), except 0.7 for Io (USGS value for its color mosaic)."""
import numpy as np
from scipy.ndimage import map_coordinates,gaussian_filter
from scipy.optimize import minimize
D=np.pi/180
RADIUS=dict(Io=1821.6,Europa=1560.8,Ganymede=2631.2,Callisto=2410.3)
def vec(lonE,lat): return np.array([np.cos(lat*D)*np.cos(lonE*D),np.cos(lat*D)*np.sin(lonE*D),np.sin(lat*D)])
def L_of(g,moon=None): return .7 if moon=='Io' else max(0.,1-.019*g+2.42e-4*g*g-1.46e-6*g**3)
def law(mu0,mu,g,moon=None):
    l=L_of(g,moon); m0=np.maximum(mu0,0); m=np.maximum(mu,0); return 2*l*m0/np.maximum(m0+m,1e-6)+(1-l)*m0
class Cam:
    """x right, y down in the picture; ifov radians per pixel; north = angle of the pole, clockwise from up."""
    def __init__(s,rec,ifov):
        s.moon=rec['moon']; s.R=RADIUS[s.moon]; s.d=rec['dist']; s.ifov=ifov; s.g=rec['phase']
        s.o=vec(-rec['olonW'],rec['olat']); s.s=vec(-rec['slonW'],rec['slat'])
        z=np.array([0,0,1.]); u=z-s.o*(z@s.o); s.up=u/np.linalg.norm(u); s.right=np.cross(s.up,s.o)
    def project(s,p,cx,cy,north):
        """body points (unit vectors, ...x3) -> x, y, mu, mu0"""
        q=p*s.R; depth=s.d-q@s.o; a=(q@s.right)/depth/s.ifov; b=(q@s.up)/depth/s.ifov
        c,n=np.cos(north*D),np.sin(north*D); x=cx+a*c+b*n; y=cy+a*n-b*c
        view=s.o*s.d-q; view/=np.linalg.norm(view,axis=-1,keepdims=True)
        return x,y,(view*p).sum(-1),p@s.s
    def unproject(s,x,y,cx,cy,north):
        c,n=np.cos(north*D),np.sin(north*D); dx,dy=x-cx,y-cy; a=(dx*c+dy*n)*s.ifov; b=(dx*n-dy*c)*s.ifov
        r=-s.o+a[...,None]*s.right+b[...,None]*s.up; r/=np.linalg.norm(r,axis=-1,keepdims=True)
        bb=s.d*(r@s.o); disc=bb*bb-(s.d**2-s.R**2); ok=disc>0; t=-bb-np.sqrt(np.maximum(disc,0))
        p=(s.o*s.d+t[...,None]*r)/s.R; return p,ok
def sample(m,p):
    h,w=m.shape[:2]; lon=np.arctan2(p[...,1],p[...,0]); lat=np.arcsin(np.clip(p[...,2],-1,1))
    return map_coordinates(m,[(0.5-lat/np.pi)*h-.5,((lon/(2*np.pi)+.5)*w-.5)%w],order=1,mode='nearest')
def render(cam,gray,shape,cx,cy,north):
    y,x=np.mgrid[:shape[0],:shape[1]].astype(float); p,ok=cam.unproject(x,y,cx,cy,north)
    r=-0; view=cam.o*cam.d-p*cam.R; view/=np.linalg.norm(view,axis=-1,keepdims=True)
    return np.where(ok,sample(gray,p)*law(p@cam.s,(view*p).sum(-1),cam.g,cam.moon),0)
def corr(a,b,m=None):
    if m is not None: a,b=a[m],b[m]
    a=a-a.mean(); b=b-b.mean(); return (a*b).sum()/np.sqrt((a*a).sum()*(b*b).sum()+1e-20)
def shrink(img,mask,f):
    H,W=img.shape[0]//f*f,img.shape[1]//f*f; r=lambda x:x[:H,:W].reshape(H//f,f,W//f,f).mean((1,3)); return r(np.where(mask,img,0))/np.maximum(r(mask*1.),1e-6),r(mask*1.)>.99
def scaled(cam,f): c=Cam.__new__(Cam); c.__dict__.update(cam.__dict__); c.ifov=cam.ifov*f; return c
def fit(img,mask,cam,gray,step=6.):
    """-> (cx, cy, north), correlation, over the transmitted pixels (mask). Brute force on the angle with a
    masked FFT correlation for the shift, then simplex at two scales."""
    rad=np.arcsin(cam.R/cam.d)/cam.ifov; f=max(1,int(np.ceil(rad/40))); im,m=shrink(img,mask,f); m=m.astype(float); im=im*m
    n=int(2*rad/f)+9|1; shp=(im.shape[0]+2*n,im.shape[1]+2*n); pad=lambda x:np.pad(x,n)
    F=np.fft.rfft2(pad(im)); M=np.fft.rfft2(pad(m)); N=m.sum(); S=im.sum(); SS=(im*im).sum()-S*S/N; best=(-2,); c2=scaled(cam,f)
    for a in np.arange(0,360,step):
        t=render(c2,gray,(n,n),(n-1)/2,(n-1)/2,a); C=lambda A,B:np.fft.irfft2(A*np.conj(np.fft.rfft2(B,shp)),shp)
        st=C(M,t); cc=(C(F,t)-S*st/N)/np.sqrt(np.maximum(SS*(C(M,t*t)-st*st/N),1e-9*SS+1e-9)); cc=np.where(C(M,(t>0)*1.)>.25*(t>0).sum(),cc,-1); j=np.unravel_index(cc.argmax(),shp)
        if cc[j]>best[0]: best=(cc[j],j[1]-n+(n-1)/2,j[0]-n+(n-1)/2,a)
    def cost(x,c,I,K,sc):
        px,py=(x[0]-(sc-1)/2)/sc,(x[1]-(sc-1)/2)/sc; r=rad/sc*1.12+2; x0,x1=max(0,int(px-r)),min(I.shape[1],int(px+r)+1); y0,y1=max(0,int(py-r)),min(I.shape[0],int(py+r)+1)
        if x1-x0<8 or y1-y0<8: return 1
        k=K[y0:y1,x0:x1]
        return -corr(I[y0:y1,x0:x1],render(c,gray,(y1-y0,x1-x0),px-x0,py-y0,x[2]),k) if k.sum()>50 else 1
    x=np.array([best[1]*f+(f-1)/2,best[2]*f+(f-1)/2,best[3]]); d=np.array([2.*f,2.*f,4.])
    for ff in (f,max(1,int(np.ceil(rad/130)))):
        im,m=shrink(img,mask,ff); r=minimize(cost,x,(scaled(cam,ff),im,m,ff),'Nelder-Mead',options=dict(initial_simplex=np.vstack([x,x+np.diag(d)]),xatol=.02,fatol=1e-7,maxiter=200)); x=r.x; d=np.array([1.*f,1.*f,1.])
    return x,-r.fun
