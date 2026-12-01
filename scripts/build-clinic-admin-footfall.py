"""Join published healthcare facility coordinates to full-resolution administrative polygons and population snapshots."""
import csv
import hashlib
import json
import math
import re
import sys
from collections import defaultdict
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
INPUT = ROOT / 'work/clinic-context-input'
DEPS = ROOT / 'work/geo-deps'
if DEPS.exists():
    sys.path.insert(0, str(DEPS))
from shapely import Point, STRtree, make_valid
from shapely.geometry import shape

BOUNDARY = DEPS / 'admin-geo-input/HangJeongDong_ver20261001.geojson'
BOUNDARY_SHA = '843ece3a0b3429742cd4a1b699cc13987a88b5e5401f382e7fdaaa194ea5e605'
SEOUL_BANDS = ['00_06','06_11','11_14','14_17','17_21','21_24']
GG_BANDS = [f'TZ{i:02}' for i in range(1, 11)]
KINDS = {'clinic','koreanClinic','hospital','koreanHospital'}


def read(path):
    return json.loads(path.read_bytes())


def rows(path):
    with path.open('rb') as file:
        head = file.readline()
    try:
        head.decode('utf-8-sig')
        encoding = 'utf-8-sig'
    except UnicodeDecodeError:
        encoding = 'cp949'
    with path.open(encoding=encoding, newline='') as file:
        yield from csv.DictReader(file)


def number(text):
    if text is None or not text.strip():
        return None
    value = Decimal(text)
    if not value.is_finite() or value < 0:
        raise ValueError('음수 또는 유효하지 않은 유동인구')
    return int(value) if value == int(value) else float(value)


def observations():
    seoul = list(rows(INPUT/'seoulflow'))
    quarter = max(r['기준_년분기_코드'] for r in seoul)
    if not re.fullmatch(r'\d{4}[1-4]',quarter):
        raise ValueError('서울 원천 분기 확인 필요')
    profiles = {}
    for row in seoul:
        if row['기준_년분기_코드'] != quarter:
            continue
        raw = row['행정동_코드']
        if not re.fullmatch(r'11\d{6}', raw) or raw+'00' in profiles:
            raise ValueError('서울 행정동 중복 또는 형식 변경')
        values = [number(row['총_유동인구_수'])] + [number(row[f'시간대_{b}_유동인구_수']) for b in SEOUL_BANDS]
        profiles[raw+'00'] = (raw+'00', values)
    latest, raw_gg = '', {}
    for row in rows(INPUT/'ggflow'):
        month = row['기준년월']
        if not re.fullmatch(r'\d{4}(?:0[1-9]|1[0-2])', month):
            raise ValueError('경기 원천 기준월 확인 필요')
        if month > latest:
            latest, raw_gg = month, {}
        if month < latest:
            continue
        code, band = row['행정동코드'], row['시간대코드']
        values = raw_gg.setdefault(code,{})
        if not re.fullmatch(r'41\d{8}',code) or band in values or band not in ['TOT', *GG_BANDS]:
            raise ValueError('경기 시간대 또는 동 코드 중복·변경')
        values[band] = number(row['유동인구수'])
    grouped = defaultdict(dict)
    for code, values in raw_gg.items():
        grouped[code[:5]][code] = tuple(values.get(b) for b in ['TOT', *GG_BANDS])
    # A filing under a dong code does not prove a dong-specific estimate.
    # Fail closed for later source revisions until changed geographic meaning is checked.
    for district, by_code in grouped.items():
        signatures = set(by_code.values())
        if len(by_code) < 2 or len(signatures) != 1 or any(v is None for v in next(iter(signatures))):
            raise ValueError(f'{district}: 구 내 반복 관측 규칙 변경, 원천 범위 재확인 필요')
        for code, values in by_code.items():
            profiles[code] = (district, values)
    print('경기 원천 행정동',len(raw_gg),'개, 동일 구 내 전 구간·TOT 일치',len(grouped),'개 시군구')
    return profiles, [f'{quarter[:4]}년 {quarter[4]}분기', latest[:4]+'-'+latest[4:]]


def facility_positions():
    # Record explicit memberships previously assigned to published HIRA coordinates.
    positions = defaultdict(set)
    core = ROOT/'public/data/clinic/core'
    manifest = read(core/'index.json')
    shard_values = manifest['shards'].values() if isinstance(manifest['shards'],dict) else manifest['shards']
    def add(row):
        point = row.get('coordinate')
        if row['kind'] not in KINDS or not isinstance(point,list) or len(point)!=2 or not all(math.isfinite(v) for v in point):
            return
        # Both feeds publish positions to 6 decimal places. Never snap a nearby building.
        key = tuple(round(v*1_000_000) for v in point)
        if any(abs(v*1_000_000-i)>1e-5 for v,i in zip(point,key)):
            raise ValueError('의료기관 좌표 정밀도 변경')
        existing = positions[key]
        if row.get('adminCode'):
            existing.add(row['adminCode'])
    for shard in shard_values:
        for row in read(core/shard['file']):
            add(row)
    guide = read(ROOT/'src/opening-guide-data.json')
    for site in guide['sites'] + guide['comparisonSites']:
        for row in site['nearby']:
            add(row)
    return positions


def build():
    raw = BOUNDARY.read_bytes()
    if hashlib.sha256(raw).hexdigest() != BOUNDARY_SHA:
        raise ValueError('행정경계 해시가 변경되었습니다.')
    features = [f for f in json.loads(raw)['features'] if f['properties']['sido'] in ['11','41']]
    props = [f['properties'] for f in features]
    geoms = [shape(f['geometry']) for f in features]
    tree = STRtree([g if g.is_valid else make_valid(g) for g in geoms])
    profiles, periods = observations()
    districts = {area: (area, values) for area, values in profiles.values() if len(area)==5}
    codes, areas, points = [], [], []
    code_indexes, area_indexes = {}, {}
    positions = facility_positions()
    for pair, previous_codes in sorted(positions.items()):
        point = Point(*(v/1_000_000 for v in pair))
        hits = tree.query(point, predicate='intersects')
        if len(hits) != 1:
            continue
        hit = hits[0]
        if not tree.geometries[hit].contains(point):
            continue
        prop = props[hit]
        code = prop['adm_cd2']
        profile = profiles.get(code) or districts.get(code[:5])
        if (previous_codes and previous_codes != {code}) or profile is None:
            continue
        if code not in code_indexes:
            key, values = profile
            # The source writes e.g. 성남시분당구 as one token.
            admin_name = re.sub(r'시([^\s]+구)(?=\s|$)',r'시 \1',prop['adm_nm'])
            if key not in area_indexes:
                area_indexes[key] = len(areas)
                title = admin_name if key==code else admin_name.rsplit(' ',1)[0]
                areas.append([title, list(values)])
            code_indexes[code] = len(codes)
            row = [code, admin_name, area_indexes[key]]
            if code not in profiles:
                row.append(False)
            codes.append(row)
        points.append([*pair,code_indexes[code]])
    if not points or not any(row[0].startswith('11') for row in codes) or not any(row[0].startswith('41') for row in codes):
        raise ValueError('필수 원천 연결 실패')
    print(f'고유 좌표 {len(positions)}개 중 {len(points)}개 연결, 행정동 {len(codes)}개, 표시 범위 {len(areas)}개')
    return {'periods':periods,'codes':codes,'areas':areas,'points':points}


if __name__ == '__main__':
    target = ROOT/'src/clinic-admin-footfall-data.json'
    temp = target.with_suffix('.json.tmp')
    temp.write_bytes((json.dumps(build(),ensure_ascii=False,separators=(',',':'),allow_nan=False)+'\n').encode())
    temp.replace(target)
