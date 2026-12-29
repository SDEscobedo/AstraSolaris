"""Labels of the USGS controlled Galileo SSI images of Europa -> table (filter, resolution, geometry)."""
import json,re,sys,os,urllib.request
from concurrent.futures import ThreadPoolExecutor as T
items=json.load(open(sys.argv[1])); out=sys.argv[2]; os.makedirs(out,exist_ok=True)
def one(f):
    i=f['id']; u=f['assets']['pds3label']['href']; p=f'{out}/{i}.lbl'
    if not os.path.exists(p):
        try: open(p,'wb').write(urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'generic'}),timeout=60).read())
        except Exception as e: return [i,str(e)]
    t=open(p,errors='ignore').read()
    g=lambda k:(re.search(r'^\s*'+k+r'\s*=\s*"?([^"\r\n]+)',t,re.M) or [0,'?'])[1].strip()
    return [i,g('ORBIT_NUMBER'),g('OBSERVATION_ID'),g('FILTER_NAME'),f['properties']['gsd'],g('SUB_SPACECRAFT_LONGITUDE'),g('SUB_SPACECRAFT_LATITUDE'),g('SUB_SOLAR_LONGITUDE'),g('SUB_SOLAR_LATITUDE'),g('PHASE_ANGLE'),g('TARGET_CENTER_DISTANCE'),f['id'],f['assets']['image']['href']]
with T(8) as ex: r=list(ex.map(one,items))
json.dump(r,open(out+'.json','w'))
for x in sorted((x for x in r if len(x)>3 and x[4]>1200),key=lambda x:x[0]): print(*x[:11])
