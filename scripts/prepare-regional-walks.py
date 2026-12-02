"""Prepare regional OSM graphs and Terrarium tiles for the Gimhae/Namhae guides."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import date
import json
from pathlib import Path
import runpy
import subprocess
import sys

import osmium

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / 'work/route-input/regional'
BOUNDS = {'gimhae': (128.68, 35.14, 129.02, 35.40), 'namhae': (127.68, 34.65, 128.20, 35.07)}
terrain = runpy.run_path(str(ROOT / 'scripts/prepare-field-walk.py'))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pbf', type=Path)
    args = parser.parse_args()
    with osmium.io.Reader(str(args.pbf)) as reader:
        stamp = reader.header().get('osmosis_replication_timestamp')
    if not stamp:
        parser.error('PBF 원본 기준일이 없습니다.')
    CACHE.mkdir(exist_ok=True, parents=True)
    for region, bounds in BOUNDS.items():
        graph = CACHE / (region + '.json')
        # Cache filenames include the full replication timestamp to distinguish same-day extracts.
        key = graph.with_suffix('.stamp')
        graph_version = stamp + ' ' + repr(bounds)
        if not graph.exists() or not key.exists() or key.read_text() != graph_version:
            subprocess.run([sys.executable, str(ROOT / 'scripts/build-walking-graph.py'), str(args.pbf),
                            '--as-of', stamp[:10], '--output', str(graph), '--bounds', *map(str,bounds)], check=True)
            key.write_text(graph_version)

    stations = json.loads((ROOT / 'src/gimhae-transit.json').read_bytes())['stations']
    hall = json.loads((ROOT / 'src/namhae-regions.json').read_bytes())['hall']
    anchors = [(s['lng'],s['lat']) for s in stations] + [hall['coordinate']]
    tiles = set()
    for lon,lat in anchors:
        left,bottom = terrain['tile_xy'](lon-0.045, lat-0.035)
        right,top = terrain['tile_xy'](lon+0.045, lat+0.035)
        tiles.update((x,y) for x in range(left,right+1) for y in range(top,bottom+1))
    with ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(terrain['cache_tile'], [(CACHE,x,y) for x,y in sorted(tiles)]))
    entrances = terrain['entrances'](args.pbf, [dict(id=s['id'], name=s['name'], anchorType='station',
        coordinate=[s['lng'],s['lat']]) for s in stations], BOUNDS['gimhae'])
    (CACHE/'inputs.json').write_text(json.dumps({'asOf':stamp, 'entrances':entrances, 'demChecked':date.today().isoformat(),
                                                  'demZoom':terrain['ZOOM']}))
    print(stamp, len(tiles), 'terrain tiles checked')


if __name__ == '__main__':
    main()
