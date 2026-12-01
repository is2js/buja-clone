"""Join official Seoul trade-area estimates to the published HIRA facility coordinates."""
import argparse
import csv
import hashlib
import io
import json
import re
import runpy
import tempfile
import zipfile
from collections import Counter
from datetime import date
from pathlib import Path

import requests
import shapefile
from bs4 import BeautifulSoup
from pyproj import CRS, Transformer
from shapely import Point, STRtree, make_valid
from shapely.geometry import shape

ROOT = Path(__file__).resolve().parents[1]
FLOW_ID = 'OA-15568'
FLOW_URL = f'https://data.seoul.go.kr/dataList/{FLOW_ID}/S/1/datasetView.do'
AREA_URL = 'https://data.seoul.go.kr/dataList/OA-15560/F/1/datasetView.do'
FACILITY_ROOT = ROOT / 'public/data/clinic/core'
LEGACY_AREA_SHA256 = '38bb8fab4e45a1171af4989cd7fa1275f68e5d644aa770f5431ce7ccc38384dd'


def download(cache):
    fetch = runpy.run_path(str(ROOT / 'scripts/context-clinic-fetch.py'))['download_seoul']
    with requests.Session() as session:
        session.headers.update({'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'ko-KR'})
        csv_bytes = fetch(session, FLOW_ID)
        read_flows(csv_bytes)
        result = session.get(AREA_URL, timeout=30)
        result.raise_for_status()
        page = BeautifulSoup(result.content, 'html.parser')
        form = {node['name']: node.get('value', '') for node in page.select('#frmFile input[name]')}
        link = page.select_one('#frmFile span[title$=".zip"][onclick],span[title$=".zip"][onclick]')
        match = re.fullmatch(r"javascript:downloadFile\('(\d+)'\);?", link['onclick'] if link else '')
        if not match:
            raise ValueError('상권 경계 ZIP 다운로드 항목 미확인')
        date_cells = [c.get_text(strip=True) for c in link.find_parent('tr').select('td')]
        published_dates = [v.rstrip('.').replace('.', '-') for v in date_cells if re.fullmatch(r'\d{4}\.\d{2}\.\d{2}\.?', v)]
        if len(published_dates) != 1:
            raise ValueError('상권 경계 ZIP 수정일 미확인')
        published = date.fromisoformat(published_dates[0]).isoformat()
        form['seq'] = match[1]
        result = session.post('https://datafile.seoul.go.kr/bigfile/iot/inf/nio_download.do?&useCache=false',
                              headers={'Referer': AREA_URL, 'Origin': 'https://data.seoul.go.kr'}, data=form, timeout=60)
        result.raise_for_status()
        with zipfile.ZipFile(io.BytesIO(result.content)) as archive:
            if archive.testzip():
                raise ValueError('상권 경계 ZIP 손상')
        cache.mkdir(parents=True, exist_ok=True)
        metadata = {'sha256': hashlib.sha256(result.content).hexdigest(), 'boundaryPublished': published}
        (cache / 'areas.zip').write_bytes(result.content)
        (cache / 'areas.meta.json').write_text(json.dumps(metadata), encoding='utf-8')
        (cache / 'flows.csv').write_bytes(csv_bytes)


def boundary_published(cache):
    digest = hashlib.sha256((cache / 'areas.zip').read_bytes()).hexdigest()
    metadata = cache / 'areas.meta.json'
    if metadata.exists():
        info = json.loads(metadata.read_text(encoding='utf-8'))
        if digest == info.get('sha256'):
            return date.fromisoformat(info['boundaryPublished']).isoformat()
        raise ValueError('상권 경계 ZIP과 수정일 메타데이터 불일치')
    if digest == LEGACY_AREA_SHA256:
        return '2023-10-23'
    raise ValueError('상권 경계 ZIP 수정일 미확인, --download로 재수집하세요')


def read_flows(raw):
    try:
        text = raw.decode('utf-8-sig')
    except UnicodeDecodeError:
        text = raw.decode('cp949')
    rows = list(csv.DictReader(io.StringIO(text)))
    period = max(row['기준_년분기_코드'] for row in rows)
    if not re.fullmatch(r'20\d{2}[1-4]', period):
        raise ValueError('상권 자료 기준 분기 미확인')
    data = {}
    for row in rows:
        if row['기준_년분기_코드'] != period:
            continue
        code = row['상권_코드']
        count = row['총_유동인구_수']
        if code in data or not count.isdecimal():
            raise ValueError(f'상권 코드 중복 또는 총 유동인구 수 결측 {code}')
        data[code] = (row['상권_코드_명'].strip(), row['상권_구분_코드_명'].strip(), int(count))
    return period, data


def read_areas(cache):
    with zipfile.ZipFile(cache / 'areas.zip') as archive:
        def member(ext):
            names = [name for name in archive.namelist() if name.lower().endswith('.' + ext)]
            if len(names) != 1:
                raise ValueError(f'상권 경계 {ext} 구성 변경')
            return archive.read(names[0])
        crs = CRS.from_wkt(member('prj').decode('utf-8'))
        if crs.to_epsg() != 5181:
            raise ValueError('상권 경계 원본 CRS 불일치')
        reader = shapefile.Reader(shp=io.BytesIO(member('shp')), shx=io.BytesIO(member('shx')),
                                  dbf=io.BytesIO(member('dbf')), encoding=member('cpg').decode().strip())
        shapes, areas = [], []
        for feature in reader.iterShapeRecords():
            rec = feature.record.as_dict()
            geometry = shape(feature.shape.__geo_interface__)
            if not geometry.is_valid:
                geometry = make_valid(geometry)
            if geometry.is_empty or geometry.geom_type not in ('Polygon', 'MultiPolygon'):
                raise ValueError(f"상권 경계 형상 확인 필요 {rec['TRDAR_CD']}")
            shapes.append(geometry)
            areas.append((str(rec['TRDAR_CD']).strip(), rec['TRDAR_CD_N'].strip(), rec['TRDAR_SE_1'].strip()))
        return STRtree(shapes), areas, Transformer.from_crs('EPSG:4326', crs, always_xy=True)


def build(cache):
    period, flows = read_flows((cache / 'flows.csv').read_bytes())
    tree, areas, project = read_areas(cache)
    core = json.loads((FACILITY_ROOT / 'index.json').read_text(encoding='utf-8'))
    by_coordinate, counts = {}, Counter()
    used_areas = set()
    for shard in core['shards']:
        for row in json.loads((FACILITY_ROOT / shard['file']).read_text(encoding='utf-8')):
            if row['kind'] not in ('clinic', 'koreanClinic', 'hospital', 'koreanHospital'):
                continue
            if not (row.get('address') or '').startswith('서울특별시 '):
                continue
            lon, lat = row['coordinate']
            key = f'{lon:.6f},{lat:.6f}'
            if key not in by_coordinate:
                point = Point(*project.transform(lon, lat))
                hits = [areas[i] for i in tree.query(point, predicate='within')]
                # Tourist zones overlap neighbourhood trade areas. Use the finer official area if unique.
                local = [hit for hit in hits if hit[2] != '관광특구']
                candidates = local or hits
                code = None
                if len(candidates) == 1:
                    area_code, name, kind = candidates[0]
                    if area_code in flows and flows[area_code][:2] == (name, kind):
                        code = area_code
                        used_areas.add(code)
                by_coordinate[key] = code
            counts['matched' if by_coordinate[key] else 'unmatched'] += 1
    if not used_areas:
        raise ValueError('공식 상권과 일치하는 의료기관 좌표 없음')
    snapshot = {
        'period': f'{period[:4]}년 {period[4]}분기', 'facilityAsOf': core['sources']['facilities']['asOf'],
        'sourceUrl': FLOW_URL, 'boundaryUrl': AREA_URL, 'boundaryPublished': boundary_published(cache),
        'unit': '명 · 분기 공표 추정치',
        'areas': {code: flows[code] for code in sorted(used_areas)},
        'coordinates': {key: v for key, v in sorted(by_coordinate.items()) if v},
    }
    return snapshot, counts


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--download', action='store_true')
    parser.add_argument('--cache', type=Path, default=ROOT / 'work/clinic-footfall-input')
    parser.add_argument('--output', type=Path, default=ROOT / 'src/clinic-trade-footfall-data.json')
    args = parser.parse_args()
    if args.download:
        download(args.cache)
    result, totals = build(args.cache)
    with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', newline='\n', dir=args.output.parent, delete=False) as dest:
        json.dump(result, dest, ensure_ascii=False, separators=(',', ':'))
        dest.write('\n')
    Path(dest.name).replace(args.output)
    print(totals, len(result['areas']), len(result['coordinates']))
