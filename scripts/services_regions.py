"""Pinned public Geofabrik index projection, shared by importer and orchestration."""
import datetime as dt
import json
import re
from pathlib import Path
from build_agency_states import STATES

REGISTRY_PATH = Path(__file__).with_name('services-regions.json')
REGISTRY = json.loads(REGISTRY_PATH.read_bytes())
URLS = {state: row['url'] for state, row in REGISTRY['regions'].items()}
if set(URLS) != STATES or len(set(URLS.values())) != 50:
    raise ValueError('Geofabrik registry must bind exactly 50 Census states')
for state, row in REGISTRY['regions'].items():
    if row['iso3166_2'] != 'US-' + state or not re.fullmatch(r'https://download\.geofabrik\.de/north-america/us/[a-z-]+-latest\.osm\.pbf', row['url']):
        raise ValueError('Invalid pinned public region registry')


class QueryRedirect(ValueError):
    """The requested state's own file, but with a query string added. Never followed; the download may be asked for again."""


def query_names(query):
    """Parameter names for the log, never their values."""
    names = [re.sub(r'[^A-Za-z0-9_.-]', '_', part.partition('=')[0])[:40] if '=' in part else 'unnamed'
             for part in query.split('&') if part]
    return ', '.join(names[:8]) or 'none'


def validate_resolved_url(region, url):
    """Only requested canonical extract, or its valid same-region dated variant."""
    canonical = URLS[region]
    directory, filename = canonical.rsplit('/', 1)
    slug = filename.removesuffix('-latest.osm.pbf')
    # Geofabrik moved each public PBF into its own region directory in Nov 2026.
    # Older receipts still use the flat layout. Both paths bind the same origin and state.
    for parent in (directory, f'{directory}/{slug}'):
        if url == f'{parent}/{filename}':
            return None
        match = re.fullmatch(re.escape(f'{parent}/{slug}-') + r'([0-9]{6})\.osm\.pbf', url)
        if match:
            break
    else:
        # Name the refused address, without any query string: on December 6, 2026 the log did not say where it pointed.
        address, mark, query = url.partition('?')
        if mark:
            # On December 27, 2026 one request was sent to Virginia's own file with a query string.
            validate_resolved_url(region, address)  # Any other address is refused as before.
            raise QueryRedirect(f'PBF redirect added a query string to {address} (parameters: {query_names(query)})')
        raise ValueError(f'PBF redirect outside fixed same-state public extract: {address[:200]}')
    try:
        day = dt.datetime.strptime(match[1], '%y%m%d').date()
    except ValueError as exc:
        raise ValueError('Invalid dated extract redirect') from exc
    if day > dt.datetime.now(dt.timezone.utc).date():
        raise ValueError('Future dated extract redirect')
    return day
