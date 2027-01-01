#!/usr/bin/env python3
"""Summarize Recreation.gov campsite details per campground for KampTrail.

Input: the public RIDB full export (no API key needed):
  https://ridb.recreation.gov/downloads/RIDBFullExport_V1_CSV.zip
Output: data/campsites/ridb-sites.json, keyed by RIDB facility ID, for campgrounds
already in the KampTrail catalogue, the Army Corps list (data/sources/ridb-corps.json) and the other agencies' list
(data/sources/ridb-agencies.json).

Per facility:
  t  overnight campsites listed
  r  sites that permit an RV-type vehicle (RV, trailer, fifth wheel, camper van, ...)
  L  longest reported RV-type length in feet (0 = not reported)
  g  site signatures: [[length_ft, hookup_bits, site_count], ...] for RV-type sites,
     hookup_bits electric=1, water=2, sewer=4. One signature describes one kind of campsite,
     so a filter for 40 ft + electric only matches a campsite that has both.
  e, w, s  sites reporting electric, water, and sewer hookups (display only)
  f, c     camping fee evidence from the facility's fee text: 'free', 'paid' or 'conditional', and a nightly cost when stated
  fe       'fee_text' (reservability is never fee evidence)
  rs       1 when the facility is reservable on Recreation.gov (information only)
  sl       stay limit text as published

Lengths come from PermittedEquipment.MaxLength for RV-type equipment, falling back
to the site's "Max Vehicle Length" attribute when the site permits RV-type equipment.
Zero means not reported, not unlimited.

The fields above are kept unchanged for one release, for pages cached before 2.61.0.
2.61.0 adds the evidence the shared suitability engine reads (docs/DESIGN_2.61.0_SUITABILITY.md):
  v    site classes, one per kind of visitor RV site:
       [count, [rv, trailer, fifth_wheel, motorhome, truck_camper, pop_up, camper_van],
        vehicle_ft, driveway_ft, electric, water, sewer, flags]
       equipment -1 not named, 0 named with no length, >0 feet
       electric -2 conflict, -1 explicit no, 0 not stated, 1 yes with unknown amperage, >1 amperage
       water and sewer -2, -1, 0, 1
       flags 1 walk-in, 2 boat-in, 4 hike-in, 8 tent-only, 16 group, 32 role unknown
       Host, payment and placeholder rows are left out and listed in the audit report.
       Campsite ids stay in the build audit report (data/sources/ridb-site-audit.json), not in the published file.
  lim  cap (reviewed feet), combined (1 when the reviewed limit includes the tow vehicle),
       warn (1 when the facility text states a campground-wide length or turnaround limit and no reviewed entry exists)
  ar   2.62.1: road or approach size limits quoted from the facility text or a campground notice, kept apart from
       campsite fit: [[sentence, where it was read], ...] (at most two)
The payload carries a generation hash of v and lim. The search index carries the same hash.
"""
import argparse
import csv
import datetime as dt
import hashlib
import io
import json
import re
import sys
import zipfile
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RV_EQUIPMENT = {'rv', 'trailer', 'fifth wheel', 'rv/motorhome', 'caravan/camper van', 'pop up', 'pickup camper', 'motorhome'}
EQUIPMENT = ['rv', 'trailer', 'fifth_wheel', 'motorhome', 'truck_camper', 'pop_up', 'camper_van']
EQUIPMENT_COLUMN = {'rv': 0, 'trailer': 1, 'fifth wheel': 2, 'rv/motorhome': 3, 'motorhome': 3, 'pickup camper': 4, 'pop up': 5, 'caravan/camper van': 6}
FLAG = {'WALK': 1, 'BOAT': 2, 'HIKE': 4, 'TENT ONLY': 8, 'GROUP': 16}
ROLE_UNKNOWN = 32
STATUS_MAX_AGE_DAYS = 90
# Host, payment and placeholder names. "Host" must close the name ("4 Host", "B39 HOST"), so "Host Loop 4" is a campsite.
ADMIN_NAME = re.compile(r"(?<![a-z])(?:hosts?(?:\s*site)?(?:\s*#?\d+)?\s*$|s\s*&\s*p(?![a-z])|scan\s*(?:and|&|n)?\s*pay(?![a-z])|pay\s*station(?![a-z])|fee\s*station(?![a-z])|self[\s-]*pay(?![a-z])|iron\s*ranger(?![a-z]))|^\s*x{3}\s*\d*\s*$", re.I)
RESTRICTION_TEXT = re.compile(r"turn(?:ing)?\s*-?\s*around|(?:rv|trailer|vehicle|motorhome|camper|rig|fifth)s?[^.]{0,60}?\b\d{2}\s*(?:ft|feet|foot)\b|\b\d{2}\s*(?:ft|feet|foot)\b[^.]{0,40}?(?:rv|trailer|vehicle|motorhome|length)", re.I)
NO = {'no', 'n'}
YES = {'yes', 'y', 'water hookup', 'sewer hookup'}
csv.field_size_limit(10_000_000)


def open_table(source, name):
    """Yield dict rows from a CSV inside the export zip or an extracted folder."""
    path = Path(source)
    if path.is_dir():
        handle = open(path / name, encoding='utf-8', errors='replace', newline='')
    else:
        archive = zipfile.ZipFile(path)
        handle = io.TextIOWrapper(archive.open(name), encoding='utf-8', errors='replace', newline='')
    with handle:
        yield from csv.DictReader(handle)


def number(value):
    try:
        n = float(str(value).strip())
    except (TypeError, ValueError):
        return 0
    return int(round(n)) if 0 < n < 200 else 0


def catalogue_facilities(index_path):
    """Retain exact RIDB identities when deduplication gives a place another ID."""
    data = json.loads(Path(index_path).read_text())
    facilities = set()
    for site in data.get('sites', []):
        aliases = site.get('legacy_ids')
        identities = [site.get('id'), *(aliases if isinstance(aliases, list) else [])]
        for identity in identities:
            if isinstance(identity, str) and re.fullmatch(r'ridb:[1-9][0-9]*', identity):
                facilities.add(identity.split(':', 1)[1])
    return facilities


sys.path.insert(0, str(Path(__file__).resolve().parent))
import fee_text  # noqa: E402


def fee_from_text(text, reservable):
    """Camping fee evidence from the published fee wording only. Reservability is recorded separately."""
    status, cost = fee_text.classify(text)
    rec = {}
    if status != 'unknown':
        rec = {'f': status, 'fe': 'fee_text'}
        if status == 'paid' and cost:
            rec['c'] = cost
    if str(reservable).strip().lower() == 'true':
        rec['rs'] = 1
    return rec


AMPERAGES = {15, 20, 30, 50, 100}
_AMP = r'(\d{2,3})\s*(?:a|amps?|amperes?)?'
AMP_SYNTAX = re.compile(r'^\s*' + _AMP + r'(?:\s*(?:/|,|&|and|or)\s*' + _AMP + r')*\s*$', re.I)


def amps(value):
    """The largest amperage named in a value written entirely in recognized amperage syntax ("50", "30 amp",
    "20/30/50", "30A, 50A"), or None when the value proves nothing. Only 15, 20, 30, 50 and 100 count. Any other
    number, voltage ("110 volts") or unfamiliar text proves nothing, so it never becomes an amperage (WO-08 M8)."""
    text = str(value or '')
    if not AMP_SYNTAX.match(text):
        return None
    found = [int(n) for n in re.findall(r'\d+', text)]
    return max(found) if found and all(n in AMPERAGES for n in found) else None


def type_tokens(kind):
    return str(kind or '').strip().upper().split()


def type_flags(kind):
    text = ' '.join(type_tokens(kind))
    return sum(bit for word, bit in FLAG.items() if re.search(r'(?<![A-Z])' + word + r'(?![A-Z])', text))


def combine(positive, negative, value):
    """-2 when both, the positive value, -1 for an explicit no, 0 when nothing was stated."""
    if positive and negative:
        return -2
    if positive:
        return value
    return -1 if negative else 0


def fresh_status(status, now, max_age_days=STATUS_MAX_AGE_DAYS):
    """Cached campsite status entries younger than the age limit, keyed by facility id."""
    out = {}
    if not isinstance(status, dict) or status.get('version') != 1 or not isinstance(status.get('facilities'), dict):
        return out
    for fid, entry in status['facilities'].items():
        try:
            age = (now - dt.datetime.fromisoformat(entry['retrieved_at'])).days
        except (KeyError, TypeError, ValueError):
            continue
        if 0 <= age < max_age_days and isinstance(entry.get('sites'), dict):
            out[str(fid)] = entry['sites']
    return out


def nonvisitor_name(name):
    """A host, payment or placeholder name. Used only on rows the export types MANAGEMENT."""
    return bool(ADMIN_NAME.search(str(name or '')))


def role(site, cached):
    """visitor, nonvisitor or unknown. Status is matched on facility, campsite and type together."""
    if site['type'] != 'MANAGEMENT':
        return 'visitor', ''
    if nonvisitor_name(site['name']):
        return 'nonvisitor', 'name'
    row = cached.get(site['f'], {}).get(site['id'])
    if isinstance(row, list) and len(row) >= 2 and row[0] == 'MANAGEMENT' and row[1] == 'Not Reservable Management':
        return 'nonvisitor', 'status'
    return 'unknown', ('status ' + row[1]) if isinstance(row, list) and len(row) >= 2 and row[0] == 'MANAGEMENT' else 'no status'


def read_sites(source, wanted):
    sites = {}
    for row in open_table(source, 'Campsites_API_v1.csv'):
        if row.get('FacilityID') in wanted and str(row.get('TypeOfUse', '')).strip().lower() == 'overnight':
            sites[row['CampsiteID']] = {'id': str(row['CampsiteID']), 'f': row['FacilityID'], 'name': str(row.get('CampsiteName') or '').strip(),
                                        'type': ' '.join(type_tokens(row.get('CampsiteType'))),
                                        'rv': False, 'len': 0, 'attr_len': 0, 'e': False, 'w': False, 's': False,
                                        'eq': [-1] * len(EQUIPMENT), 'drv': 0,
                                        'ep': [], 'en': False, 'wp': False, 'wn': False, 'sp': False, 'sn': False}
    for row in open_table(source, 'PermittedEquipment_API_v1.csv'):
        site = sites.get(row.get('CampsiteID'))
        name = str(row.get('EquipmentName', '')).strip().lower()
        if site and name in RV_EQUIPMENT:
            site['rv'] = True
            site['len'] = max(site['len'], number(row.get('MaxLength')))
            column = EQUIPMENT_COLUMN[name]
            site['eq'][column] = max(site['eq'][column], number(row.get('MaxLength')))
    for row in open_table(source, 'CampsiteAttributes_API_v1.csv'):
        if row.get('EntityType') != 'Campsite':
            continue
        site = sites.get(row.get('EntityID'))
        if not site:
            continue
        name, value = row.get('AttributeName', ''), str(row.get('AttributeValue', '')).strip()
        low = value.lower()
        if name == 'Max Vehicle Length':
            site['attr_len'] = max(site['attr_len'], number(value))
        elif name == 'Driveway Length':
            site['drv'] = max(site['drv'], number(value))
        elif name == 'Electricity Hookup':
            if re.search(r'\d', value):
                site['e'] = True
            amp = amps(value)
            if amp:
                site['ep'].append(amp)
            elif low in NO:
                site['en'] = True
        elif name == 'Water Hookup':
            if low in YES:
                site['w'] = site['wp'] = True
            elif low in NO:
                site['wn'] = True
        elif name == 'Sewer Hookup':
            if low in YES:
                site['s'] = site['sp'] = True
            elif low in NO:
                site['sn'] = True
        elif name == 'Full Hookup':
            if value and low not in {'no', 'n/a'}:
                site['e'] = site['w'] = site['s'] = True
            amp = amps(value)
            if amp or low in {'full hookup', 'yes', 'y'}:
                site['ep'].append(amp or 1)
                site['wp'] = site['sp'] = True
            elif low in NO:
                site['en'] = site['wn'] = site['sn'] = True
    return sites


LENGTH_MAX_AGE_DAYS = 120


def apply_lengths(sites, lengths, now=None):
    """Merge the campsite API's lengths into the export's, keeping the stricter value (2.62.1).

    The export stays primary. The API can only narrow: it never names equipment the export does not name, and it
    never raises a length. A site whose sources disagree is returned in the conflict list with both values, so the
    disagreement stays visible in the audit report. Entries older than LENGTH_MAX_AGE_DAYS are ignored."""
    conflicts = []
    if not isinstance(lengths, dict) or lengths.get('version') != 1:
        return conflicts
    now = now or dt.datetime.now(dt.timezone.utc)
    for fid, entry in (lengths.get('facilities') or {}).items():
        try:
            if (now - dt.datetime.fromisoformat(entry['retrieved_at'])).days >= LENGTH_MAX_AGE_DAYS:
                continue
        except (KeyError, TypeError, ValueError):
            continue
        for cid, row in (entry.get('sites') or {}).items():
            site = sites.get(cid)
            if not site or site['f'] != fid or not isinstance(row, list) or len(row) != 3:
                continue
            veh, drv, eq = row
            before = {'vehicle_ft': site['attr_len'], 'driveway_ft': site['drv'], 'equipment': list(site['eq'])}
            narrow = lambda a, b: a if not b else (b if not a else min(a, b))
            site['attr_len'], site['drv'] = narrow(site['attr_len'], veh), narrow(site['drv'], drv)
            for i, e in enumerate(site['eq']):
                live = eq[i] if isinstance(eq, list) and i < len(eq) else -1
                if e < 0:
                    continue  # the API never names equipment the export does not
                site['eq'][i] = 0 if live < 0 or e == 0 or live == 0 else min(e, live)
            after = {'vehicle_ft': site['attr_len'], 'driveway_ft': site['drv'], 'equipment': list(site['eq'])}
            if after != before:
                conflicts.append({'facility_id': fid, 'campsite_id': cid, 'name': site['name'], 'export': before,
                                  'api': {'vehicle_ft': veh, 'driveway_ft': drv, 'equipment': eq}, 'used': after,
                                  'api_retrieved_at': entry['retrieved_at']})
    return sorted(conflicts, key=lambda r: (int(r['facility_id']), r['campsite_id']))


def site_class(site):
    tokens = site['type'].split()
    typed_yes, typed_no = 'ELECTRIC' in tokens, 'NONELECTRIC' in tokens
    positive = bool(site['ep']) or typed_yes
    electric = combine(positive, site['en'] or typed_no, max(site['ep']) if site['ep'] else 1)
    return (tuple(site['eq']), site['attr_len'], site['drv'], electric,
            combine(site['wp'], site['wn'], 1), combine(site['sp'], site['sn'], 1), type_flags(site['type']))


# 2.62.1: size-limit sentences about roads beyond the campground (a highway, tunnel, state route, bridge or park
# entrance) are approach restrictions. They are quoted apart from campsite fit and never a suitability caveat
# (Codex, 2026-12-17). Every other size or turnaround sentence keeps the 2.61.0 campground-wide caveat, so no
# campground loses a warning about its own loops, sites or internal roads.
FEET = r"(?:\b\d{2}\s*(?:ft|feet|foot)\b|\b\d{2}\s*['\u2019]\s*-?\s*\d{0,2}\s*[\"\u201d]?)"
SIZE_SENTENCE = re.compile(r"(?:rv|trailer|vehicle|motorhome|camper|rig|fifth)s?[^.]{0,60}?" + FEET + r"|" + FEET + r"[^.]{0,40}?(?:rv|trailer|vehicle|motorhome|length|long|wide|tall|width|height)", re.I)
LIMIT_PHRASE = re.compile(r"(?:vehicles?|rvs?|trailers?|motorhomes?|rigs?)\b[^.]{0,80}?\b(?:over|exceeding|longer than|taller than|wider than|up to|under|limit(?:s|ed)?)\b|\blimits?\b[^.]{0,60}?\b(?:length|height|width)\b", re.I)
SITE_WORDS = re.compile(r"\b(?:sites?|campsites?|loops?|pads?|spurs?|driveways?)\b", re.I)
ROAD_SCOPE = re.compile(r"\b(?:highway|hwy|tunnel|state route|sr[\s-]?\d+|us[\s-]?\d+|interstate|bridge|park entrance|entrance station|(?:north|south|east|west) entrance)\b", re.I)


def restriction_scopes(text):
    """Size-limit sentences in a text: road (beyond the campground) and campground (everything else, as in 2.61.0)."""
    plain = re.sub(r'\s+', ' ', re.sub(r'&nbsp;|&#160;|\u00a0', ' ', re.sub(r'<[^>]+>', ' ', text or ''))).strip()
    out = {'road': [], 'campground': []}
    # Split at sentence ends, not after common abbreviations (Mt., lbs., St., No., ft.).
    for sentence in re.split(r'(?<!\bMt\.)(?<!\blbs\.)(?<!\bSt\.)(?<!\bNo\.)(?<!\bft\.)(?<=[.!?])\s+(?=[A-Z])', plain):
        # A sentence that also speaks of sites, loops or pads stays a campground caveat, even beside a highway name.
        road = SIZE_SENTENCE.search(sentence) and LIMIT_PHRASE.search(sentence) and ROAD_SCOPE.search(sentence) and not SITE_WORDS.search(sentence)
        if road:
            out['road'].append(sentence[:300])
        elif RESTRICTION_TEXT.search(sentence):
            out['campground'].append(sentence[:300])
    return out


def restriction_entry(fid, restrictions, text):
    entry = (restrictions or {}).get('facilities', {}).get(fid) if isinstance(restrictions, dict) else None
    if isinstance(entry, dict):
        lim = {}
        if isinstance(entry.get('cap_ft'), int) and entry['cap_ft'] > 0:
            lim['cap'] = entry['cap_ft']
        if entry.get('combined') is True:
            lim['combined'] = 1
        if lim:
            return lim
    return {'warn': 1} if restriction_scopes(text)['campground'] else None


def generation(facilities):
    """One hash over the decision evidence. The index carries the same value."""
    evidence = {fid: {k: rec[k] for k in ('v', 'lim', 'ar') if k in rec} for fid, rec in sorted(facilities.items())}
    return hashlib.sha256(json.dumps(evidence, sort_keys=True, separators=(',', ':')).encode()).hexdigest()[:16]


def audit_rows(source, wanted, status=None, now=None):
    """Every row left out of visitor inventory or held as role unknown, for the build report."""
    cached = fresh_status(status, now or dt.datetime.now(dt.timezone.utc))
    out = []
    for site in read_sites(source, wanted).values():
        kind, reason = role(site, cached)
        if kind != 'visitor':
            out.append({'facility_id': site['f'], 'campsite_id': site['id'], 'name': site['name'], 'type': site['type'], 'role': kind, 'reason': reason, 'rv_equipment': site['rv']})
    return sorted(out, key=lambda r: (int(r['facility_id']), r['campsite_id']))


def build(source, wanted, status=None, restrictions=None, now=None, lengths=None, conflicts=None, notices=None):
    sites = read_sites(source, wanted)
    found = apply_lengths(sites, lengths, now)
    if conflicts is not None:
        conflicts.extend(found)
    cached = fresh_status(status, now or dt.datetime.now(dt.timezone.utc))
    facility_info, facility_text = {}, {}
    for row in open_table(source, 'Facilities_API_v1.csv'):
        fid = row.get('FacilityID')
        if fid in wanted:
            info = fee_from_text(row.get('FacilityUseFeeDescription'), row.get('Reservable'))
            stay = re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', row.get('StayLimit') or '')).strip()
            if stay:
                info['sl'] = stay[:160]
            if info:
                facility_info[fid] = info
            facility_text[fid] = ' '.join(str(row.get(k) or '') for k in ('FacilityDescription', 'FacilityDirections'))
    out = {}
    agg = defaultdict(lambda: {'t': 0, 'r': 0, 'L': 0, 'g': defaultdict(int), 'e': 0, 'w': 0, 's': 0, 'v': defaultdict(list)})
    for site in sites.values():
        a = agg[site['f']]
        a['t'] += 1
        # A vehicle length on a site with no RV-type equipment may describe a car pad. Do not count it.
        length = site['len'] or (site['attr_len'] if site['rv'] else 0)
        if site['rv']:
            a['r'] += 1
            bits = int(site['e']) | int(site['w']) << 1 | int(site['s']) << 2
            a['g'][(length, bits)] += 1
        if length:
            a['L'] = max(a['L'], length)
        for k in 'ews':
            a[k] += int(site[k])
        kind, _ = role(site, cached)
        if site['rv'] and kind != 'nonvisitor':
            key = site_class(site)
            if kind == 'unknown':
                key = key[:-1] + (key[-1] | ROLE_UNKNOWN,)
            a['v'][key].append(site['id'])
    for fid, a in agg.items():
        rec = {'t': a['t'], 'r': a['r'], 'L': a['L']}
        if a['g']:
            rec['g'] = [[length, bits, n] for (length, bits), n in sorted(a['g'].items())]
        for k in 'ews':
            if a[k]:
                rec[k] = a[k]
        classes = sorted(a['v'].items())
        rec['v'] = [[len(ids), list(key[0]), *key[1:]] for key, ids in classes]
        out[fid] = rec
    for fid, info in facility_info.items():
        out.setdefault(fid, {'t': 0, 'r': 0, 'L': 0, 'v': []}).update(info)
    notice_text = {}
    for fid, entry in ((notices or {}).get('facilities') or {}).items() if isinstance(notices, dict) else []:
        if isinstance(entry, dict) and isinstance(entry.get('notices'), list):
            notice_text[fid] = ' '.join(str(n) for n in entry['notices'])
    for fid, rec in out.items():
        text = facility_text.get(fid, '') + ' ' + notice_text.get(fid, '')
        lim = restriction_entry(fid, restrictions, text)
        if lim:
            rec['lim'] = lim
        # Road and approach limits stay apart from campsite fit. Quoted, at most two, with where they were read.
        road = []
        for sentence in restriction_scopes(facility_text.get(fid, ''))['road']:
            road.append([sentence, 'Recreation.gov facility description'])
        for sentence in restriction_scopes(notice_text.get(fid, ''))['road']:
            if all(sentence != r[0] for r in road):
                road.append([sentence, 'Recreation.gov campground notice'])
        if road:
            rec['ar'] = road[:2]
    return out


def write_conflicts(path, conflicts):
    import csv
    tmp = path.with_suffix('.csv.tmp')
    with tmp.open('w', newline='') as f:
        w = csv.writer(f)
        w.writerow(['facility_id', 'campsite_id', 'site', 'export_vehicle_ft', 'export_driveway_ft', 'export_equipment',
                    'api_vehicle_ft', 'api_driveway_ft', 'api_equipment', 'used_vehicle_ft', 'used_driveway_ft', 'used_equipment', 'api_retrieved_at'])
        for c in sorted(conflicts, key=lambda c: (int(c['facility_id']), str(c['campsite_id']))):
            e, a, u = c['export'], c['api'], c['used']
            w.writerow([c['facility_id'], c['campsite_id'], c['name'], e['vehicle_ft'], e['driveway_ft'], ' '.join(map(str, e['equipment'])),
                        a['vehicle_ft'], a['driveway_ft'], ' '.join(map(str, a['equipment'])), u['vehicle_ft'], u['driveway_ft'],
                        ' '.join(map(str, u['equipment'])), c['api_retrieved_at']])
    tmp.replace(path)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('source', help='RIDBFullExport_V1_CSV.zip or a folder with its CSV files')
    parser.add_argument('--index', default=str(ROOT / 'data' / 'campsites' / 'search-index.json'))
    parser.add_argument('--out', default=str(ROOT / 'data' / 'campsites' / 'ridb-sites.json'))
    parser.add_argument('--status', default=str(ROOT / 'data' / 'sources' / 'ridb-site-status.json'))
    parser.add_argument('--restrictions', default=str(ROOT / 'data' / 'campsites' / 'facility-restrictions.json'))
    parser.add_argument('--audit', default=str(ROOT / 'data' / 'sources' / 'ridb-site-audit.json'))
    parser.add_argument('--lengths', default=str(ROOT / 'data' / 'sources' / 'ridb-site-lengths.json'))
    parser.add_argument('--corps', default=str(ROOT / 'data' / 'sources' / 'ridb-corps.json'))
    parser.add_argument('--agencies', default=str(ROOT / 'data' / 'sources' / 'ridb-agencies.json'))
    parser.add_argument('--notices', default=str(ROOT / 'data' / 'sources' / 'ridb-facility-notices.json'))
    args = parser.parse_args(argv)
    # Listed campgrounds are wanted before they reach the catalogue. A campground whose name and first sentence
    # do not mention camping is only published on its own overnight campsites, and those are counted here.
    from build_ridb_corps import load as load_corps
    from build_ridb_agencies import load as load_agencies
    wanted = (catalogue_facilities(args.index) | set(load_corps(args.corps).get('facilities', {}))
              | set(load_agencies(args.agencies).get('facilities', {})))
    read = lambda path: json.loads(Path(path).read_text()) if path and Path(path).exists() else None
    status, restrictions = read(args.status), read(args.restrictions)
    conflicts = []
    facilities = build(args.source, wanted, status=status, restrictions=restrictions, lengths=read(args.lengths), conflicts=conflicts, notices=read(args.notices))
    previous = 0
    out = Path(args.out)
    if out.exists():
        try:
            previous = len(json.loads(out.read_text()).get('facilities', {}))
        except ValueError:
            previous = 0
    # An unexpectedly small result means a broken export. Keep the saved file.
    if previous and len(facilities) < previous * 0.7:
        print(f'Refusing to replace {previous} facilities with {len(facilities)}; saved data kept.', file=sys.stderr)
        return 1
    payload = {'version': 2, 'evidence': 3, 'generation': generation(facilities), 'source': 'Recreation.gov RIDB full export', 'facilities': facilities}
    tmp = out.with_suffix('.json.tmp')
    tmp.write_text(json.dumps(payload, separators=(',', ':')))
    tmp.replace(out)
    if args.audit:
        rows = audit_rows(args.source, wanted, status=status)
        report = {'version': 1, 'generation': payload['generation'], 'rows': rows,
                  'counts': {**{k: sum(1 for r in rows if r['role'] == k) for k in ('nonvisitor', 'unknown')}, 'length_conflicts': len(conflicts)},
                  'length_conflicts_file': 'ridb-length-conflicts.csv'}
        audit = Path(args.audit)
        audit.parent.mkdir(parents=True, exist_ok=True)
        audit.with_suffix('.json.tmp').write_text(json.dumps(report, indent=1) + '\n')
        audit.with_suffix('.json.tmp').replace(audit)
        # 2.62.1: one row per site where the campsite API and the export disagree. Equipment order:
        # rv, trailer, fifth_wheel, motorhome, truck_camper, pop_up, camper_van (-1 not named, 0 named without length).
        write_conflicts(audit.parent / 'ridb-length-conflicts.csv', conflicts)
    with_len = sum(1 for f in facilities.values() if f['L'])
    fees = {k: sum(1 for f in facilities.values() if f.get('f') == k) for k in ('free', 'conditional', 'paid')}
    print(f'ridb-sites.json: {len(facilities)} of {len(wanted)} wanted campgrounds, {with_len} with a reported RV length, fee text evidence {fees}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
