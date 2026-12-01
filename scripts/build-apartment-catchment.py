"""Build the clinic map's compact public apartment household point index.

Inputs are public apartment snapshots, the Suwon apartment CSV and Gyeonggi's
residential-playground CSV. See docs/apartment-catchment.md for downloads.
"""
import argparse
import csv
import importlib.util
import json
import math
import re
import sys
import tempfile
from collections import Counter, defaultdict
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'public/data'
APTS = DATA / 'real/apartments'
sys.path.insert(0, str(ROOT / 'work/geo-deps'))
from shapely.geometry import Point

spec = importlib.util.spec_from_file_location('clinic_core', ROOT / 'scripts/clinic-core-build.py')
core = importlib.util.module_from_spec(spec)
spec.loader.exec_module(core)

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--playgrounds', type=Path, default=ROOT / 'work/apartment-input/playgrounds.csv')
parser.add_argument('--playgrounds-collected', required=True)
parser.add_argument('--suwon', type=Path, default=ROOT / 'work/apartment-input/suwon.bin')
parser.add_argument('--output', type=Path, default=APTS / 'catchment.json')
args = parser.parse_args()
if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', args.playgrounds_collected):
    parser.error('공식 놀이시설 자료 수집일을 YYYY-MM-DD로 지정하세요.')


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def csv_rows(path, expected):
    raw = path.read_bytes()
    try:
        content = raw.decode('utf-8-sig')
    except UnicodeDecodeError:
        content = raw.decode('cp949')
    from io import StringIO
    reader = csv.DictReader(StringIO(content, newline=''))
    if not expected <= set(reader.fieldnames or []):
        raise ValueError(f'{path.name}: 공식 CSV 열 변경')
    return list(reader)


def valid_count(value):
    if isinstance(value, int):
        return value if value > 0 else None
    digits = str(value or '').strip().replace(',', '')
    return int(digits) if digits.isdecimal() and int(digits) > 0 else None


def position(lon, lat):
    try:
        x, y = float(lon), float(lat)
        if 124 < x < 132 and 33 < y < 39:
            return (round(x, 7), round(y, 7))
    except (ValueError, TypeError):
        pass
    return None


def norm(value):
    return ''.join(value.split())


def parse_lot(value):
    # Older portal addresses can spell 123-4 as "123번지 4호".
    text = re.sub(r'(\d+)번지\s+(\d+)호\b', r'\1-\2', value.strip())
    match = re.match(r'^(경기도\s+.+?(?:동\d*가|동|리|가))\s+(산\s*)?(\d+)(?:-(\d+))?(?=번지|번|\s|$)', text)
    if not match:
        return None
    district, mountain, main, sub = match.groups()
    return norm(district), bool(mountain), int(main), int(sub or 0)


def street(value):
    match = re.match(r'^(경기도\s+.+?(?:로|길))\s+(\d+(?:-\d+)?)(?=[\s,(]|$)', (value or '').strip())
    return norm(match[1]) + ':' + match[2] if match else None


def add(id_, name, pt, count, source):
    if id_ in seen:
        raise ValueError('중복 단지 ID: ' + id_)
    seen.add(id_)
    items.append([id_, name, *pt, valid_count(count), source])


items, sources, seen, diagnostics = [], {}, set(), Counter()
for key in ('seoul', 'hanam', 'dalseo'):
    snap = read(APTS / f'{key}-locations.json')
    source = snap['source']
    sources[key] = {'label':source['label'], 'asOf':source.get('asOf') or source['collectedAt'],
                    'url':source['url'], 'license':source['license'], 'point':'지자체 제공 단지 대표점'}
    eligible = [r for r in snap['items'] if r.get('locationVerified') and not r.get('sample') and
                (r['complexType'] == '도시형 생활주택(아파트)' or re.match(r'^아파트(?:\(|$)', r['complexType']))]
    # Same location under multiple complex IDs is unresolved in these municipal
    # snapshots. Excluding all such rows avoids assigning the wrong households.
    points = Counter(position(*r['coordinate']) for r in eligible)
    for row in eligible:
        pt = position(*row['coordinate'])
        if not pt or points[pt] != 1:
            diagnostics[key+'AmbiguousPosition'] += 1
            continue
        add(row['id'], row['name'], pt, row['households'], key)

legal = {r['code']:r for r in read(DATA/'legal.json')['regions'] if r['area'] == '41'}
national = read(APTS/'41.json')
by_lot, by_street = defaultdict(list), defaultdict(list)
for row in national['items']:
    area = legal.get(row['sourceLegalCode'])
    if row['kind'] != 'apartment' or not area:
        continue
    pnu = row['sourceParcelCode']
    by_lot[(norm(area['full']), pnu[10] == '2', int(pnu[11:15]), int(pnu[15:19]))].append(row)
    prefix = area['full'].rsplit(' ', 1)[0]
    key = street(prefix + ' ' + (row['roadAddress'] or ''))
    if key:
        by_street[key].append(row)


@lru_cache(maxsize=None)
def legal_shape(code):
    path = legal[code].get('path')
    return core.outline(path) if path else None


def match_apartment(lot_address, road_address, pt, expected_city):
    if not pt:
        return None
    # Require a single REB apartment at this exact full legal parcel. When both
    # sources supply a road address, the road + building number must agree too.
    candidates = by_lot.get(parse_lot(lot_address), [])
    if len(candidates) != 1:
        return None
    apt = candidates[0]
    region = legal[apt['sourceLegalCode']]
    if region['full'].split()[1] != expected_city:
        return None
    road = street(road_address)
    if road and apt.get('roadAddress') and all(a['id'] != apt['id'] for a in by_street.get(road, [])):
        return None
    shape = legal_shape(apt['sourceLegalCode'])
    if shape is None or not shape.covers(Point(pt)):
        return None
    return apt


reb_url = national['source']['basicUrl']
reb_date = national['source']['asOf']
suwon = csv_rows(args.suwon, {'아파트명','소재지지번주소','소재지도로명주소','위도','경도','세대수','데이터기준일자'})
dates = {r['데이터기준일자'].strip() for r in suwon if r['데이터기준일자'].strip()}
if len(dates) != 1:
    raise ValueError('수원시 파일 기준일을 확인할 수 없습니다.')
sources['suwon'] = {'label':'수원시 공동주택현황', 'url':'https://www.data.go.kr/data/15068914/fileData.do',
                    'asOf':dates.pop(), 'license':'이용허락범위 제한 없음', 'point':'수원시 제공 좌표 · 한국부동산원 필지·아파트 분류 대조',
                    'validationUrl':reb_url}
suwon_by_id = defaultdict(list)
for row in suwon:
    pt = position(row['경도'], row['위도'])
    apt = match_apartment(row['소재지지번주소'], row['소재지도로명주소'], pt, '수원시')
    if apt and row['아파트명'].strip():
        suwon_by_id[apt['id']].append((row, pt))
for id_, records in suwon_by_id.items():
    if len(records) != 1:
        continue
    row, pt = records[0]
    add('reb:'+id_, row['아파트명'].strip(), pt, row['세대수'], 'suwon')

pg = csv_rows(args.playgrounds, {'설치장소','시군명','시설번호','소재지지번주소','소재지도로명주소','WGS84위도','WGS84경도'})
pg_url = 'https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=I6Y5W00421151P0RPW7Y12521845&infSeq=1'
sources['gg'] = {'label':'한국부동산원 단지 세대수 · 경기데이터드림 단지 내 놀이시설 위치',
                 'url':reb_url, 'pointUrl':pg_url, 'asOf':reb_date, 'pointCollectedAt':args.playgrounds_collected,
                 'point':'같은 필지 주소로 등록된 주택단지 놀이시설 참조점',
                 'license':'한국부동산원·경기도 이용허락범위 제한 없음',
                 'licenseUrl':'https://www.data.go.kr/data/15058732/openapi.do'}
pg_groups = defaultdict(set)
apt_by_id = {}
for row in pg:
    if row['설치장소'] != '주택단지' or row['시군명'] == '하남시':
        continue
    pt = position(row['WGS84경도'], row['WGS84위도'])
    apt = match_apartment(row['소재지지번주소'], row['소재지도로명주소'], pt, row['시군명'])
    if apt and 'reb:'+apt['id'] not in seen:
        pg_groups[apt['id']].add(pt)
        apt_by_id[apt['id']] = apt
for id_, points in pg_groups.items():
    apt = apt_by_id[id_]
    # Use an observed facility location nearest the mean of UNIQUE locations.
    # Widely dispersed places leave the position of the complex uncertain.
    x = sum(p[0] for p in points) / len(points)
    y = sum(p[1] for p in points) / len(points)
    def distance(pt):
        return math.hypot((pt[0]-x)*111320*math.cos(math.radians(y)), (pt[1]-y)*111320)
    if max(map(distance, points)) > 250:
        diagnostics['ggDispersed'] += 1
        continue
    pt = min(points, key=lambda p: (distance(p), p))
    add('reb:'+id_, apt['name'], pt, apt['households'], 'gg')

counts = Counter(r[-1] for r in items)
if counts['suwon'] < 100 or counts['gg'] < 250 or counts['seoul'] < 1000:
    raise ValueError(f'원천/매칭 건수 부족. 기존 색인 보존 {counts}')
output = {'version':1, 'sources':sources, 'counts':dict(counts), 'diagnostics':dict(diagnostics),
          'items':sorted(items, key=lambda r:r[0])}
with tempfile.NamedTemporaryFile(mode='w', dir=args.output.parent, encoding='utf-8', newline='\n', delete=False) as f:
    temp = Path(f.name)
    try:
        json.dump(output, f, ensure_ascii=False, separators=(',',':'), allow_nan=False)
        f.write('\n')
    except BaseException:
        temp.unlink(missing_ok=True)
        raise
try:
    temp.replace(args.output)
finally:
    temp.unlink(missing_ok=True)
print(dict(counts), dict(diagnostics))
