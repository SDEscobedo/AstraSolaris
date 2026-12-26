"""Download the color images of Ganymede and Callisto (Galileo SSI raw, Voyager ISS GEOMED I/F) and
their geometry from the PDS Ring-Moon Systems Node (OPUS). Public domain NASA data, no account."""
import json,urllib.request,urllib.parse,os,sys,hashlib
OPUS='https://opus.pds-rings.seti.org/opus/api/'
# (moon, instrument, first time, last time, filters or None, max km/px)
WANT=[('Callisto','Galileo SSI','1996-09-08T13:23','1996-09-08T13:29',None),('Callisto','Galileo SSI','1996-11-03T19:47','1996-11-03T19:59',None),
('Callisto','Galileo SSI','1997-11-05T10:50','1997-11-05T11:00',None),('Callisto','Galileo SSI','1997-04-02T16:40','1997-04-02T16:45',None),
('Callisto','Voyager ISS','1979-03-05T20:15','1979-03-05T20:35',None),('Callisto','Voyager ISS','1979-07-07T09:30','1979-07-07T09:50',None),
('Callisto','Voyager ISS','1979-07-08T03:50','1979-07-08T04:20',None),('Callisto','Voyager ISS','1979-07-05T08:00','1979-07-05T08:20',None),
('Ganymede','Galileo SSI','1996-06-26T08:40','1996-06-26T09:00',None),('Ganymede','Galileo SSI','1997-02-21T01:20','1997-02-21T01:40',None),
('Ganymede','Galileo SSI','1998-03-30T00:00','1998-03-30T00:20',None),('Ganymede','Galileo SSI','1997-02-21T11:40','1997-02-21T11:50',None),
('Ganymede','Voyager ISS','1979-03-04T09:55','1979-03-04T10:15',None),('Ganymede','Voyager ISS','1979-07-07T09:05','1979-07-07T09:25',None),
('Ganymede','Voyager ISS','1979-07-08T05:20','1979-07-08T06:00',None),('Ganymede','Voyager ISS','1979-07-08T23:30','1979-07-09T00:10',None),('Ganymede','Voyager ISS','1979-03-03T22:20','1979-03-03T22:40',None),
('Callisto','Voyager ISS','1979-02-27T14:53','1979-02-27T15:05',None),('Io','Voyager ISS','1979-03-05T00:50','1979-03-05T01:20',None),('Io','Galileo SSI','1996-12-18T12:10','1996-12-18T12:20',None),('Io','Galileo SSI','1997-02-20T06:10','1997-02-20T06:25',None),('Io','Galileo SSI','2000-12-30T08:15','2000-12-30T08:30',None),('Io','Galileo SSI','1999-07-02T20:00','1999-07-02T20:10',None),('Io','Galileo SSI','2000-12-30T18:50','2000-12-30T19:05',None),('Io','Galileo SSI','2001-08-07T12:55','2001-08-07T13:10',None),('Io','Galileo SSI','1996-06-27T03:55','1996-06-27T04:05',None),('Io','Galileo SSI','1997-09-18T07:30','1997-09-18T07:42',None),('Io','Galileo SSI','1997-02-19T21:05','1997-02-19T21:15',None),('Io','Galileo SSI','1999-10-11T18:03','1999-10-11T18:12',None),('Io','Galileo SSI','1996-09-07T01:35','1996-09-07T01:50',None),('Io','Galileo SSI','1997-11-06T20:30','1997-11-06T20:45',None),('Io','Galileo SSI','1997-06-27T06:00','1997-06-27T06:10',None),('Io','Galileo SSI','1997-02-20T23:40','1997-02-20T23:50',None)]
old={r['id']:r for r in json.load(open(sys.argv[1]+'/index.json'))} if os.path.exists(sys.argv[1]+'/index.json') else {}
get=lambda u:urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'generic'}),timeout=120).read()
out=sys.argv[1]; os.makedirs(out,exist_ok=True); rows=[]
for moon,ins,t0,t1,_ in WANT:
    g='SURFACEGEO'+moon.lower()+'_'
    cols=['opusid','time1','VGISSfilter' if ins[0]=='V' else 'GOSSIfilter']+[g+c for c in ('centerdistance1','centerresolution1','centerphaseangle1','subobserverIAUlongitude1','subobserverplanetocentriclatitude1','subsolarIAUlongitude1','subsolarplanetocentriclatitude1')]+(['VGISScamera'] if ins[0]=='V' else [])
    d=json.loads(get(OPUS+'data.json?'+urllib.parse.urlencode({'target':moon,'instrument':ins,'time1':t0,'time2':t1,'limit':200,'cols':','.join(cols)})))
    for p in d['page']:
        if p[3]=='N/A' or p[2]=='UV': continue
        if p[0] in old: rows.append(old[p[0]]); continue
        f=json.loads(get(OPUS+f'files/{p[0]}.json'))['data'][p[0]]
        us=sorted(u for u in f['gossi_raw' if ins[0]=='G' else 'vgiss_geomed'] if u.endswith(('.IMG','.LBL')))
        rec=dict(moon=moon,ins=ins,id=p[0],time=p[1],filter=p[2],dist=float(p[3]),res=float(p[4]),phase=float(p[5]),olonW=float(p[6]),olat=float(p[7]),slonW=float(p[8]),slat=float(p[9]),cam=p[10] if len(p)>10 else 'SSI',files=[])
        for u in us:
            q=os.path.join(out,os.path.basename(u))
            if not os.path.exists(q): open(q,'wb').write(get(u))
            rec['files'].append(dict(url=u,file=os.path.basename(u),sha256=hashlib.sha256(open(q,'rb').read()).hexdigest()))
        rows.append(rec); print(moon,ins[:3],p[0],p[1][5:19],p[2],rec['cam'],p[4],p[5],p[6],p[8],flush=True)
json.dump(rows,open(out+'/index.json','w'),indent=1)
