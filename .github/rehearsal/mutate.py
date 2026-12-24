# Temporary: changes the live inputs the way a refresh can. A: positions, dates, site lengths. B: status, fee, wording gone. C: records gone.
# D: like A, dated and run as of January 3, 2027. All: rest areas and services lose, rename and redate records.
# usage: mutate.py <root> <A|B|C|D>
import json,glob,re,sys,os
root,mode=sys.argv[1:]; os.chdir(root)
pat=re.compile(r"(?:ridb:\d+|usfs:\d+|osm:(?:node|way|relation):\d+|blm:[0-9a-f-]+)\b")
refs=set()
for p in glob.glob('tests/**/*.js',recursive=True)+glob.glob('scripts/tests/*'):
    if os.path.isfile(p) and 'fixtures' not in p: refs|=set(pat.findall(open(p).read()))
for p in glob.glob('tests/fixtures/*catalogue.json')+['tests/fixtures/identity-cases.json','tests/fixtures/stoney-records.json','tests/fixtures/geo-anomaly-inputs.json','tests/fixtures/south-lake-tahoe-inventory.json']: refs|=set(pat.findall(open(p).read()))
for m in re.findall(r"\b\d{6}\b",open('tests/plan-stay.test.js').read()): refs.add('ridb:'+m)
led=json.load(open('data/campsites/identity-merges.json'))['merges']; ledger={x for r in led for x in (r['absorbed'],r['host'])}
dest=json.load(open('docs/destinations/ledger.json'))['entries']
ledger|=set(dest)
hostof={x:r['id'] for r in json.load(open('data/campsites/search-index.json'))['sites'] for x in [r['id'],*r.get('legacy_ids',[])]}
members={}
for x,h in hostof.items(): members.setdefault(h,set()).add(x)
for d in dest: ledger|=members.get(hostof.get(d),set())   # restricted listings: removal stops the build for review by design
for p in glob.glob('scripts/*-access.js')+['data/hikes/hikes.json','plan-stay.js','data/record-overrides.json']:
    for i in pat.findall(open(p).read()): ledger|={i}|members.get(hostof.get(i),set())   # base camps the planner features by name
if mode=='D': mode,D='A','2027-01-03'
else: D='2026-12-27'
def date(o):
    if isinstance(o,dict):
        for k,v in o.items():
            if k in('retrieved_at','source_retrieved_at','fee_checked') and isinstance(v,str): o[k]=D+v[10:]
            else: date(v)
    elif isinstance(o,list):
        for v in o: date(v)
n=0
def feature(x):
    global n
    p=x['properties']; date(p)
    import zlib
    if mode=='A' and x.get('geometry') and (p['id'] in refs or zlib.crc32(p['id'].encode())%50==0):
        n+=1
        x['geometry']['coordinates'][0]=round(x['geometry']['coordinates'][0]+1e-5,7)
    if mode=='B' and p['id'] in refs:
        n+=1
        p['open_status']='none'; p.pop('season',None); p.pop('restrictions',None)
        if p.get('fee_status') not in (None,'unknown'):
            p['fee_status']='unknown';p['cost']=None
            for k in('fee_text','fee_source','fee_source_field','fee_checked','fee_evidence_records','fee_source_record_id'): p.pop(k,None)
        for k in list(p):
            if k in('toilets','drinking_water','shower','fee','website','description'): p.pop(k)
files=glob.glob('data/campsites/??_merged.geojson')+glob.glob('data/campsites/??.geojson')+glob.glob('data/campsites/??(1).geojson')+glob.glob('data/campsites/agency/??.geojson')+glob.glob('data/opencampingmap/??.geojson')+['data/sources/usfs.json','data/sources/blm.json','data/sources/blm-sites.json']
for f in files:
    raw=open(f).read(); d=json.loads(raw)
    if mode=='C':
        k=len(d['features']); d['features']=[x for x in d['features'] if not(x['properties']['id'] in refs and x['properties']['id'] not in ledger)]; n+=k-len(d['features'])
    for x in d['features']: feature(x)
    if f.endswith('blm-sites.json') or '/sources/' in f:
        pass
    open(f,'w').write(json.dumps(d,ensure_ascii=f.startswith('data/sources'))+'\n')
f='data/campsites/ridb-sites.json'; d=json.load(open(f))
for i,v in d['facilities'].items():
    for g in v.get('g') or []:
        if isinstance(g[0],(int,float)) and g[0]>12: g[0]-=1
    for g in v.get('v') or []:
        if g[1][0]>12: g[1][0]-=1
        for z in (2,3):
            if g[z]>12: g[z]-=1
    if v.get('L'): v['L']-=1
open(f,'w').write(json.dumps(d,ensure_ascii=f.startswith('data/sources'),separators=(',',':')))
f='data/campsites/agency/index.json'; d=json.load(open(f))
for c in d.get('counts',{}): d['counts'][c]=len(json.load(open('data/campsites/agency/%s.geojson'%c))['features'])
open(f,'w').write(json.dumps(d)+'\n')
print(mode,'refs',len(refs),'touched',n)
ix='data/rest-areas/index.json'; index=json.load(open(ix))
for row in index['regions']:
    f='data/rest-areas/'+row['file']; d=json.load(open(f))
    if len(d['records'])>5: d['records'].pop(); d['records'].pop(0); d['records'][-1]['name']+=' North'
    d['source']['retrieved_at']=D+d['source']['retrieved_at'][10:]; row['retrieved_at']=d['source']['retrieved_at']; row['records']=len(d['records'])
    open(f,'w').write(json.dumps(d)+'\n')
open(ix,'w').write(json.dumps(index)+'\n')
for f in glob.glob('data/sources/services/??.json'):
    d=json.load(open(f)); d['items']=[x for i,x in enumerate(d['items']) if i%40 or len(d['items'])<100]
    for k in('extract_timestamp','retrieved_at'): d['source'][k]=D+d['source'][k][10:]
    if d['source']['retrieved_at']<d['source']['extract_timestamp']: d['source']['extract_timestamp']=D+'T00:00:00Z'
    open(f,'w').write(json.dumps(d,ensure_ascii=False)+'\n')
print('refs',len(refs),'touched',n)
