"""Download the USGS controlled, calibrated (I/F) Galileo SSI images of Europa used for color and albedo."""
import json,sys,os,urllib.request,hashlib
rows=json.load(open('dl/s_lbl/eur.json')); out='dl/europa_ssi'
want=[r for r in rows if len(r)>3 and r[4]>1200]
idx=[]
for r in want:
    p=f"{out}/{r[0].replace('.equi','')}.tif"
    if not os.path.exists(p):
        try: open(p,'wb').write(urllib.request.urlopen(urllib.request.Request(r[12],headers={'User-Agent':'generic'}),timeout=300).read())
        except Exception as e: print(r[0],r[12],e); continue
    idx.append(dict(id=r[0],obs=r[2],filter=r[3],gsd=r[4],olonW=float(r[5]),olat=float(r[6]),slonW=float(r[7]),slat=float(r[8]),phase=float(r[9]),dist=float(r[10]),url=r[12],file=p,sha256=hashlib.sha256(open(p,'rb').read()).hexdigest()))
json.dump(idx,open(out+'/index.json','w'),indent=1); print(len(idx),sum(os.path.getsize(i['file']) for i in idx)/1e6,'MB')
