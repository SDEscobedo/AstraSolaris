"""USGS controlled Voyager color images of Europa (I/F, CC0) and their geometry from OPUS."""
import json,urllib.request,urllib.parse,os,hashlib
ids='c1635204 c1635210 c1635212 c1635214 c1636902 c1636904 c1636906 c1636908 c2060528 c2060533 c2060543 c2060548 c2062516 c2062518 c2062520 c2062526 c1634212 c1634218 c1634220 c1634222'.split()
get=lambda u:urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'generic'}),timeout=200).read()
items={f['id']:f for f in json.load(open('dl/pages/voyager_items.json'))}; os.makedirs('dl/europa_vgr',exist_ok=True); out=[]
g='SURFACEGEOeuropa_'; cols=['opusid','time1']+[g+c for c in ('centerdistance1','centerphaseangle1','subobserverIAUlongitude1','subobserverplanetocentriclatitude1','subsolarIAUlongitude1','subsolarplanetocentriclatitude1')]
for i in ids:
    f=items[i]; u=f['assets']['image']['href']; p=f'dl/europa_vgr/{i}.tif'
    if not os.path.exists(p): b=get(u); open(p,'wb').write(b)
    d=json.loads(get('https://opus.pds-rings.seti.org/opus/api/data.json?'+urllib.parse.urlencode(dict(opusid=('vg-iss-1-j-' if i[1]=='1' else 'vg-iss-2-j-')+i,cols=','.join(cols)))))['page']; d=[float(x) for x in d[0][2:]]
    b=f['assets']['image']['eo:bands'][0]; out.append(dict(id=i,obs=i,filter=b['common_name'],um=b['center_wavelength'],gsd=f['properties']['gsd'],dist=d[0],phase=d[1],olonW=d[2],olat=d[3],slonW=d[4],slat=d[5],url=u,file=p,sha256=hashlib.sha256(open(p,'rb').read()).hexdigest())); print(out[-1]['id'],b,d,flush=True)
json.dump(out,open('dl/europa_vgr/index.json','w'),indent=1)
