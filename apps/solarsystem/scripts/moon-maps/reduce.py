"""Reduce the USGS GeoTIFFs to working size by area averaging; no-data (0) is left out of the averages."""
import sys,numpy as np,rasterio,hashlib
from rasterio.enums import Resampling
Image=__import__('PIL.Image',fromlist=['Image'])
for name,path,w in (a.split('=') for a in sys.argv[1:]):
    w=int(w); s=rasterio.open(path)
    print(name,s.count,s.dtypes,s.shape,s.nodata,s.transform[:6],(s.crs.to_wkt() if s.crs else None)); print(s.tags())
    out=[]
    for b in range(1,min(3,s.count)+1):
        a=s.read(b).astype(np.float32); print(' band',b,'min/max',a.min(),a.max(),'zero %',100*(a==0).mean(),'255 %',100*(a==255).mean(), 'pct',np.percentile(a[::8,::8],[1,50,99]))
        H,W=a.shape; h=w//2
        # area average with weights (integral image, exact fractions)
        def red(x,axis,n):
            N=x.shape[axis]; c=np.concatenate([np.zeros_like(np.take(x,[0],axis)),np.cumsum(x,axis,dtype=np.float64)],axis)
            e=np.arange(n+1)*N/n; i=np.minimum(e.astype(int),N-1); f=e-i
            v=np.take(c,i,axis)+ (f.reshape(-1,1) if axis==0 else f)*(np.take(c,i+1,axis)-np.take(c,i,axis))
            return np.diff(v,axis=axis).astype(np.float32)
        m=(a>0).astype(np.float32); num=red(red(a*m,0,h),1,w); den=red(red(m,0,h),1,w)
        cell=(H/h)*(W/w); out.append(np.where(den>0.5*cell,num/np.maximum(den,1e-6),np.nan))
    o=np.stack(out,-1)
    left=s.transform[2]/(np.pi*float(s.crs.to_dict()['R'] if 'R' in s.crs.to_dict() else s.crs.to_dict()['a']))*180+float(s.crs.to_dict().get('lon_0',0)); print(' west edge',left)
    if abs(left)<1: o=np.roll(o,w//2,1)     # mosaic centred on 180: bring longitude 0 to the middle
    np.save(f'work/{name}.npy',o.astype(np.float32))
    p=np.nan_to_num(o); Image.fromarray(p.clip(0,255).astype(np.uint8).squeeze()).resize((1600,800),Image.LANCZOS).save(f'prev/{name}.png')
