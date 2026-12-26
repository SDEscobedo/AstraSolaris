"""Step 1: USGS mosaics, disk spectra, IAU constants, and the item lists of the USGS controlled images of Europa.
No account; every file is checked against its SHA-256 where recorded in sources.json."""
import json,os,urllib.request,hashlib,zipfile
S='https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/'      # planetarymaps.usgs.gov/mosaic/ redirects here
F={'dl/usgs_io':S+'Io_GalileoSSI-Voyager_Global_Mosaic_ClrMerge_1km.tif','dl/usgs_europa':S+'Europa_Voyager_GalileoSSI_global_mosaic_500m.tif','dl/usgs_ganymede':S+'Ganymede_Voyager_GalileoSSI_global_mosaic_1km.tif','dl/usgs_callisto':S+'Callisto_Voyager_GalileoSSI_global_mosaic_1km.tif','dl/naif':'https://naif.jpl.nasa.gov/pub/naif/generic_kernels/pck/pck00011.tpc','dl/zenodo':'https://zenodo.org/api/records/3930987/files/CatalogofSolarSystemObjects.zip/content'}
get=lambda u:urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'generic'}),timeout=900).read()
known={x['file']:x['sha256'] for x in json.load(open('sources.json'))['files']} if os.path.exists('sources.json') else {}
for d,u in F.items():
    os.makedirs(d,exist_ok=True); p=d+'/'+('cat.zip' if 'zenodo' in d else os.path.basename(u))
    if not os.path.exists(p): open(p,'wb').write(get(u))
    h=hashlib.sha256(open(p,'rb').read()).hexdigest(); print(p,h,'OK' if known.get(p,h)==h else 'CHANGED')
if not os.path.exists('dl/zenodo/CatalogofSolarSystemObjects'): zipfile.ZipFile('dl/zenodo/cat.zip').extractall('dl/zenodo')
os.makedirs('dl/pages',exist_ok=True)
for s in ('galileo','voyager'):
    if os.path.exists(f'dl/pages/{s}_items.json'): continue
    u,o=f'https://stac.astrogeology.usgs.gov/api/collections/{s}_usgs_photogrammetrically_controlled_observations/items?limit=100',[]
    while u: d=json.loads(get(u)); o+=d['features']; u=next((l['href'] for l in d['links'] if l['rel']=='next'),None)
    json.dump(o,open(f'dl/pages/{s}_items.json','w'))
