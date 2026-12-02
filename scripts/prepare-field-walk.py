"""Prepare station-labelled OSM entrances and cached Terrarium elevation for field walk builds."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from io import BytesIO
import json
import math
from pathlib import Path
import re
from urllib.request import urlopen

import osmium
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
BOUNDS = (126.99, 37.265, 127.16, 37.542)
ZOOM = 12


def station_name(label):
    label = re.sub(r'\([^)]*\)', '', label or '').strip()
    label = re.sub(r'^(수인분당선|신분당선|경강선|GTX-A|\d+호선)\s+', '', label)
    return label.removesuffix('역')


def entrances(pbf, sites, bounds=BOUNDS):
    west, south, east, north = bounds
    found = {}
    nodes = osmium.FileProcessor(str(pbf), osmium.osm.NODE)
    for n in nodes.with_filter(osmium.filter.TagFilter(('railway', 'subway_entrance'))):
        if not (west <= n.lon <= east and south <= n.lat <= north):
            continue
        number = n.tags.get('ref', '').strip()
        if not re.fullmatch(r'\d{1,2}(?:-\d+)?', number):
            continue
        found[n.id] = {
            'node': n.id, 'ref': number, 'coordinate': [n.lon, n.lat], 'stations': set(),
            'label': ' '.join(n.tags.get(k, '') for k in ('name:ko','name','description:ko','description')),
        }
    rels = osmium.FileProcessor(str(pbf), osmium.osm.RELATION)
    for rel in rels.with_filter(osmium.filter.TagFilter(('public_transport','stop_area'))):
        station = station_name(rel.tags.get('name:ko') or rel.tags.get('name'))
        for member in rel.members:
            if member.type == 'n' and member.ref in found:
                found[member.ref]['stations'].add(station)
    result = {}
    for site in sites:
        lon, lat = site['coordinate']
        rows = []
        for row in found.values():
            x, y = row['coordinate']
            if math.hypot((x-lon)*111195*math.cos(math.radians(lat)), (y-lat)*111195)>350:
                continue
            exact = station_name(site['name']) in row['stations']
            labelled = re.search(r'(?:^|\s)'+re.escape(site['name'])+r'(?=\s|\d|$)', row['label'])
            if site['anchorType'] == 'station' and (exact or labelled):
                rows.append({key:row[key] for key in ('node','ref','coordinate')})
        result[site['id']] = sorted(rows, key=lambda v:v['node'])
    return result


def tile_xy(lon, lat):
    n = 2**ZOOM
    return math.floor((lon+180)/360*n), math.floor((1-math.asinh(math.tan(math.radians(lat)))/math.pi)*n/2)


def cache_tile(item):
    cache, x, y = item
    output = cache/f'{ZOOM}-{x}-{y}.rgba'
    if output.exists() and output.stat().st_size == 256*256*4:
        return
    with urlopen(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{ZOOM}/{x}/{y}.png', timeout=30) as response:
        image = Image.open(BytesIO(response.read())).convert('RGBA')
    if image.size != (256,256):
        raise ValueError('Terrain tile format changed')
    tmp = output.with_suffix('.tmp')
    tmp.write_bytes(image.tobytes())
    tmp.replace(output)


if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pbf',type=Path)
    parser.add_argument('--cache',type=Path,default=ROOT/'work/route-input/field')
    args=parser.parse_args()
    args.cache.mkdir(parents=True,exist_ok=True)
    guide=json.loads((ROOT/'src/opening-guide-data.json').read_text(encoding='utf-8'))
    sites=guide['sites']+guide['comparisonSites']
    with osmium.io.Reader(str(args.pbf)) as reader:
        timestamp=reader.header().get('osmosis_replication_timestamp')
    if not timestamp:
        raise ValueError('PBF timestamp missing')
    items=entrances(args.pbf,sites)
    print('OSM:',timestamp,'Numbered entrances:',sum(map(len,items.values())),flush=True)
    tiles=set()
    for site in sites:
        x,y=site['coordinate']
        left,bottom=tile_xy(x-.02,y-.016)
        right,top=tile_xy(x+.02,y+.016)
        tiles.update((a,b) for a in range(left,right+1) for b in range(top,bottom+1))
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(cache_tile, [(args.cache,a,b) for a,b in sorted(tiles)]))
    (args.cache/'inputs.json').write_text(json.dumps({
        'entrances':items,'osmTimestamp':timestamp,'demZoom':ZOOM,
        'demChecked':date.today().isoformat()},ensure_ascii=False),encoding='utf-8')
    print('Validated terrain tiles:',len(tiles))
