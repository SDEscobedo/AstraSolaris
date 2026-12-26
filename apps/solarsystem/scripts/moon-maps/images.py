"""Read the PDS images: Galileo SSI REDR (8-bit DN, dark level taken from the sky) and Voyager ISS GEOMED (I/F x 10000)."""
import re,numpy as np
def label(p):
    t=open(p,errors='ignore').read(); return lambda k,d=None:(re.search(r'^\s*'+re.escape(k)+r'\s*=\s*"?([^"\r\n<]+)',t,re.M) or [0,d])[1]
def load(rec,root='dl/opus'):
    img=root+'/'+rec['files'][0]['file']; g=label(root+'/'+rec['files'][1]['file']); b=open(img,'rb').read()
    if rec['ins'][0]=='V':
        rb=int(g('RECORD_BYTES')); a=np.frombuffer(b,'<i2',1000*1000,offset=rb).reshape(1000,1000).astype(np.float32)*float(g('REFLECTANCE_SCALING_FACTOR'))
        return a,float(g('HORIZONTAL_PIXEL_FOV'))*np.pi/180
    t=open(root+'/'+rec['files'][1]['file'],errors='ignore').read(); rb=int(g('RECORD_BYTES')); at=int(re.search(r'\^IMAGE\s*=\s*\([^,]+,\s*(\d+)',t)[1])
    blk=t[t.index('OBJECT = IMAGE\n') if 'OBJECT = IMAGE\n' in t else re.search(r'OBJECT\s*=\s*IMAGE\s*$',t,re.M).start():]
    v=lambda k:int(re.search(r'^\s*'+k+r'\s*=\s*(\d+)',blk,re.M)[1]); nl,ns=v('LINES'),v('LINE_SAMPLES'); pre=int((re.search(r'LINE_PREFIX_BYTES\s*=\s*(\d+)',blk) or [0,0])[1]); suf=int((re.search(r'LINE_SUFFIX_BYTES\s*=\s*(\d+)',blk) or [0,0])[1])
    a=np.frombuffer(b,np.uint8,rb*nl,offset=(at-1)*rb).reshape(nl,rb)[:,pre:pre+ns].astype(np.float32)
    return a,rec['res']/rec['dist']          # DN with the dark level still in; 0 = not transmitted
