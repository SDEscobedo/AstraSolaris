"""Find center and north of each PDS image -> work/nav.json"""
import sys;sys.path.insert(0,'scripts')
import json,numpy as np
from multiprocessing import Pool
from scipy.ndimage import median_filter,gaussian_filter
from nav import *; from images import load
GR=dict(Callisto='cal_bw',Ganymede='gan_bw',Io='io_merge')
gray={}
def g(m):
    if m not in gray:
        a=np.load(f'work/{GR[m]}.npy')[...,1 if m=='Io' else 0]; a=a.reshape(512,8,1024,8).mean((1,3)); 
        if m!='Io': a=np.where(np.isfinite(a),a,np.nanmedian(a))
        gray[m]=np.where(np.isfinite(a),a,np.nanmedian(a))
    return gray[m]
def one(r):
    a,ifov=load(r); mask=a!=0 if r['ins'][0]=='G' else np.ones_like(a,bool); 
    if r['ins'][0]=='G':
        y,x=np.nonzero(mask); 
        if len(y)<900: return dict(id=r['id'],bad='empty')
    a=np.where(np.abs(a-median_filter(a,3))>.35*a.max(),median_filter(a,3),a)
    c=Cam(r,ifov); x,q=fit(a,mask,c,g(r['moon'])); return dict(id=r['id'],cx=x[0],cy=x[1],north=x[2]%360,r=q,ifov=ifov)
if __name__=='__main__':
    rows=[r for r in json.load(open('dl/opus/index.json')) if r['res']<36 or r['id'][11:16]=='c1621']
    with Pool(4) as p: out=p.map(one,rows,chunksize=1)
    json.dump({o['id']:o for o in out},open('work/nav.json','w'),indent=1)
    for r,o in zip(rows,out): print(r['moon'][:3],r['id'][-11:],r['filter'][:7],r['cam'][:1],r['res'],{k:round(v,3) if isinstance(v,float) else v for k,v in o.items() if k not in('id','ifov')})
