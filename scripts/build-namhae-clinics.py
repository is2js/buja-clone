"""Build Namhae's medical roster. Prepare the title register and Namhae boundaries first."""
import hashlib
import json
import re
import runpy
from collections import defaultdict
from pathlib import Path
from zipfile import ZipFile

builder = runpy.run_path(str(Path(__file__).with_name('build-gimhae-clinics.py')))
LEDGER_SOURCE = 'https://www.data.go.kr/data/15044720/fileData.do'


def check_points(items, checked_on):
    from pyproj import Transformer
    geography = runpy.run_path(str(Path(__file__).with_name('build-namhae-regions.py')))
    from shapely.geometry import Point
    from shapely.ops import transform

    index = json.loads((builder['ROOT'] / 'src/namhae-regions.json').read_bytes())
    raw = {k: (geography['CACHE'] / 'raw' / k).read_bytes() for k in ('codes.zip', 'adri.json')}
    if (index['asOf'] > checked_on.isoformat() or
            any(hashlib.sha256(data).hexdigest() != index['sources']['sha256'][k] for k, data in raw.items())):
        raise ValueError('법정리 경계 원본과 검증된 지도 스냅샷의 시점/해시 불일치')
    names = {k: v for k, v in geography['legal_codes'](raw['codes.zip']).items() if not k.endswith('00')}
    shapes = geography['boundaries'](raw, 'adri', names)
    projection = Transformer.from_crs('EPSG:4326', 'EPSG:5179', always_xy=True).transform
    checked = mismatched = unresolved = 0
    for item in items:
        if not item.get('coordinate'):
            unresolved += 1
            item['pointCheck'] = '대표점 좌표 미확인'
            continue
        point = Point(*item['coordinate'])
        matches = [code for code, polygon in shapes.items() if polygon.covers(point)]
        if len(matches) != 1:
            unresolved += 1
            item['pointCheck'] = '경계선 또는 단일 경계 소속 미확인'
            continue
        code, = matches
        point_town, point_ri = names[code].rsplit(' ', 2)[-2:]
        checked += 1
        if (item['town'], item['ri']) == (point_town, point_ri):
            continue
        # Keep the regulatory address intact when a facility's point lies across a boundary.
        mismatched += 1
        distance = transform(projection, shapes[code].boundary).distance(transform(projection, point))
        item.update(pointTown=point_town, pointRi=point_ri, pointRiCode=code, boundaryDistanceM=round(distance, 1))
    return {'label': '국토교통부·브이월드 원본 법정리 경계와 기관 대표점 대조',
            'url': index['sources']['boundaries'], 'asOf': index['asOf'], 'sha256': index['sources']['sha256']['adri.json'],
            'checked': checked, 'mismatched': mismatched, 'unresolved': unresolved}


def refine_areas(facilities, events, checked_on):
    cache = builder['ROOT'] / 'work/building-use-input'
    available = [p for p in cache.glob('ledger-????-??.zip')
                 if p.stem[7:] <= checked_on.strftime('%Y-%m')]
    if not available:
        raise ValueError('건축물대장 표제부가 필요합니다. scripts/fetch-opening-building-ledger.py로 준비하세요.')
    path = max(available)
    metadata = json.loads(path.with_suffix('.json').read_bytes())
    month = metadata['period']
    fields = metadata['fields']
    if (month != path.stem[7:] or fields[5:7] != ['대지_위치', '도로명_대지_위치']
            or fields[8:10] != ['시군구_코드', '법정동_코드']):
        raise ValueError('건축물대장 날짜 또는 주소 열 변경')
    road = builder['roster']['road']
    target = {(item['town'], road(item['address'])) for item in facilities + events}
    parcels = defaultdict(set)
    by_building = defaultdict(lambda: defaultdict(set))
    with ZipFile(path) as archive:
        member, = archive.namelist()
        with archive.open(member) as stream:
            for raw in stream:
                columns = raw.split(b'|', 10)
                if columns[8] != b'48840':
                    continue
                town, ri = builder['namhae_area'](columns[5].decode())
                street = road(columns[6].decode())
                key = (town, street)
                if key in target and town and street:
                    parcel = (ri, '48840' + columns[9].decode())
                    parcels[key].add(parcel)
                    building = columns[7].decode().strip()
                    if building:
                        by_building[key][building].add(parcel)
    if not parcels:
        raise ValueError('남해군 표제부의 도로명주소 대조 실패')
    for item in facilities + events:
        key = (item['town'], road(item['address']))
        matches = parcels[key]
        candidates = sorted({ri for ri, _ in matches if ri})
        basis = '동일 읍면·도로명·건물번호의 건축물대장 대표 대지'
        if len(matches) > 1:
            matches = {lot for name, lots in by_building[key].items()
                       if re.search(r'(?:^|[\s,(])' + re.escape(name) + r'(?=[\s,)]|$)', item['address'])
                       for lot in lots}
            basis = '동일 읍면·도로명·건물번호·건물명의 건축물대장 대표 대지'
        if len(matches) != 1:
            if not item.get('ri') and candidates:
                item['riCandidates'] = candidates
            continue
        ri, code = next(iter(matches))
        if not ri or len(code) != 10 or not code.isdigit():
            continue
        if item.get('ri') and item['ri'] != ri:
            # A permit identifies the registered office. The title register identifies
            # the building's main parcel. Conflicting legal ri need local verification.
            item['riConflict'] = {'permitRi': item['ri'], 'buildingRi': ri}
            item['riCandidates'] = sorted({item['ri'], ri})
            item['ri'] = None
            item['riBasis'] = '인허가 지번·건축물대장 대표 대지 불일치'
            continue
        item['ri'], item['riCode'] = ri, code
        item['riBasis'] = '인허가 지번·건축물대장 일치' if item.get('riBasis') else basis
    return {'label': '국토교통부 건축물대장 표제부', 'url': LEDGER_SOURCE, 'asOf': month,
            'matched': sum(bool(item['ri']) for item in facilities), 'total': len(facilities),
            'conflicts': sum('riConflict' in item for item in facilities),
            'pointCheck': check_points(facilities + events, checked_on)}

if __name__ == '__main__':
    builder['main'](builder['NAMHAE'], refine_areas)
