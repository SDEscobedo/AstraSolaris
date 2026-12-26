import sys;sys.path.insert(0,'scripts');sys.argv=['x']
import numpy as np
from raw_bands import layer; from color import rmean,AREA; from build import lp
a={b:layer(k,'Io') for b,k in dict(V='c1637536',B='c1637538',G='c1637542',O='c1637540').items()}
ok=np.all([l['w']>0 for l in a.values()],0)&np.all([l['r']>0 for l in a.values()],0); q={b:np.where(ok,l['r'],np.nan) for b,l in a.items()}
q={b:lp(np.nan_to_num(x),ok,40,1821.6) for b,x in q.items()}; w=AREA*ok*a['G']['w']; w/=w.sum(); d=np.load('work/Io_bands.npz'); gv,gg=[lp(np.nan_to_num(d[b]/rmean(d[b])),np.isfinite(d[b]),40,1821.6) for b in 'VG']
for n,v,g in (('Voyager V',q['V'],q['G']),('Galileo V',gv,gg)):
    lv,lg=np.log(v/g)[ok],np.log(q['G'])[ok]; W=w[ok]
    for b in 'BO':
        y=np.log(q[b]/q['G'])[ok]; X=np.stack([lg,lv,np.ones_like(lv)],1)*np.sqrt(W)[:,None]; f=np.linalg.lstsq(X,y*np.sqrt(W),rcond=None)[0]; r=y-np.stack([lg,lv,np.ones_like(lv)],1)@f; sd=lambda x:np.sqrt((W*(x-(W*x).sum())**2).sum()); print(n,b,'a,b,c',f.round(3),'std',sd(y).round(3),'residual',sd(r).round(3),'range of ln V/G',np.percentile(lv,[2,50,98]).round(2),'corr VoyV-GalV',np.corrcoef(np.log(q['V']/q['G'])[ok],np.log(gv/gg)[ok])[0,1].round(2), 'linear interpolation would leave',sd(y-np.log(1+(np.exp(lv-(W*lv).sum())-1)*.51)).round(3))
