#!/usr/bin/env python3
"""Gate 1 evidence: every campsite behind a campground's documented match count, by agency campsite ID.

Uses the builder's own site reader, length merge and class function, then asks the shared JavaScript engine to judge
each site alone. Usage: site_ids.py EXPORT.zip OUT.csv FACILITY_ID... [--rig fifth_wheel:35] [--hookups electric]"""
import argparse, csv, json, subprocess, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import build_ridb_sites as B  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument('source'); ap.add_argument('out'); ap.add_argument('facilities', nargs='+')
ap.add_argument('--rig', default='fifth_wheel:35'); ap.add_argument('--hookups', default='')
a = ap.parse_args()
wanted = set(a.facilities)
sites = B.read_sites(a.source, wanted)
lengths = json.loads((B.ROOT / 'data/sources/ridb-site-lengths.json').read_text())
B.apply_lengths(sites, lengths)
status = B.fresh_status(json.loads((B.ROOT / 'data/sources/ridb-site-status.json').read_text()) if (B.ROOT / 'data/sources/ridb-site-status.json').exists() else None, B.dt.datetime.now(B.dt.timezone.utc))
rows = []
for s in sites.values():
    if B.role(s, status or {})[0] != 'visitor':
        continue
    eq, veh, drv, e, w, sw, flags = B.site_class(s)
    rows.append({'facility_id': s['f'], 'campsite_id': s['id'], 'site': s['name'], 'type': s['type'], 'class': [1, list(eq), veh, drv, e, w, sw, flags]})
rig, length = a.rig.split(':')
js = """const DQ=require(process.argv[1]);const rows=JSON.parse(require('fs').readFileSync(0,'utf8'));const c=DQ.rigCriteria(JSON.parse(process.argv[2]));
process.stdout.write(JSON.stringify(rows.map(r=>{const x=DQ.suitability({site_classes:[r.class]},c);return x.state;})));"""
crit = json.dumps({'rigSize': rig, 'rigLength': float(length), 'hookups': [h for h in a.hookups.split(',') if h]})
states = json.loads(subprocess.run(['node', '-e', js, str(B.ROOT / 'data-quality.js'), crit], input=json.dumps(rows), capture_output=True, text=True, check=True).stdout)
with open(a.out, 'w', newline='') as f:
    w = csv.writer(f); w.writerow(['facility_id', 'campsite_id', 'site', 'type', 'state', 'counted', 'equipment_rv_trailer_fifth_motorhome_truck_popup_van', 'vehicle_ft', 'driveway_ft', 'electric', 'water', 'sewer'])
    for r, st in sorted(zip(rows, states), key=lambda x: (x[0]['facility_id'], x[0]['site'])):
        c = r['class']; w.writerow([r['facility_id'], r['campsite_id'], r['site'], r['type'], st, int(st in ('fits', 'caveat')), ' '.join(map(str, c[1])), c[2], c[3], c[4], c[5], c[6]])
counts = {}
for r, st in zip(rows, states):
    counts.setdefault(r['facility_id'], {}).setdefault(st, 0); counts[r['facility_id']][st] += 1
print(json.dumps(counts))
