"""Rank Class 1 buildings for pain-focused Korean medicine field visits."""
import argparse
import csv
import io
import json
import math
import re
import tempfile
from collections import defaultdict
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
GUIDE = ROOT / 'src/opening-guide'
RAW = ROOT / 'work/clinic-input'
OUTPUT = GUIDE / 'recommended-building-data.json'
RADII = (500, 1000, 1500)
CELL = .005
NON_CLINIC = re.compile(r'공중화장실|공공화장실|파출소|지구대|치안센터|소방서|119안전센터|우체국|주민센터|행정복지센터|보건소|보건지소|변전소|정수장|펌프장|주유소|경로당|지역자활센터|노인복지관|어린이집|유치원|장례식장')
MATCH_ADDRESS = re.compile(r'^(.*?(?:대로|로|길))\s*(\d+(?:-\d+)?)(?=[,\s(]|$)')


def read(path):
    return json.loads(path.read_bytes())


def address_key(address):
    match = MATCH_ADDRESS.match(' '.join(address.split()))
    return (match[1].replace(' ', ''), match[2]) if match else None


def distance(a, b):
    x, y, lon, lat = map(math.radians, (*a, *b))
    h = math.sin((lat-y)/2)**2 + math.cos(y)*math.cos(lat)*math.sin((lon-x)/2)**2
    return 12_742_017.6 * math.asin(math.sqrt(min(h, 1)))


def cell(p):
    return math.floor(p[0] / CELL), math.floor(p[1] / CELL)


def cells(p, meters):
    # Conservative guard for the full Seoul–Gyeonggi study area. Final inclusion uses great-circle distance.
    x, y = p
    dx, dy = meters / 80_000, meters / 110_000
    left, bottom = cell((x-dx, y-dy))
    right, top = cell((x+dx, y+dy))
    for i in range(left, right+1):
        for j in range(bottom, top+1):
            yield i, j


def nearby(index, center, meters):
    for key in cells(center, meters):
        for point, item in index.get(key, ()):
            if distance(center, point) <= meters:
                yield item


def records(archive, member, encoding):
    with io.TextIOWrapper(archive.open(member), encoding=encoding, newline='') as stream:
        yield from csv.DictReader(stream)


def point(row, lon, lat):
    try:
        p = float(row[lon]), float(row[lat])
    except ValueError:
        return None
    return p if 124 <= p[0] <= 132 and 32 <= p[1] <= 39 else None


def shops_index(wanted):
    index = defaultdict(list)
    seen = set()
    with ZipFile(RAW / 'shops.bin') as archive:
        for province in ('서울', '경기'):
            member, = [n for n in archive.namelist() if '_'+province+'_' in n and n.endswith('.csv')]
            for row in records(archive, member, 'utf-8-sig'):
                p = point(row, '경도', '위도')
                if not p or cell(p) not in wanted:
                    continue
                uid = row['상가업소번호'].strip()
                if not uid:
                    raise ValueError('등록 업소 식별자 누락')
                if uid not in seen:
                    seen.add(uid)
                    index[cell(p)].append((p, 1))
    if not seen:
        raise ValueError('상가 원본 확인 필요')
    return index


def medical_index(wanted):
    providers, occupied = {}, set()
    with ZipFile(RAW / 'hira.bin') as archive:
        member, = [n for n in archive.namelist() if n.startswith('1.') and n.endswith('.csv')]
        for row in records(archive, member, 'cp949'):
            kind = row['종별코드명'].strip()
            if kind not in ('의원', '한의원', '한방병원') or row['시도코드명'] not in ('경기', '서울'):
                continue
            if kind in ('한의원', '한방병원'):
                address = address_key(row['주소'])
                if address:
                    occupied.add(address)
            p = point(row, '좌표(X)', '좌표(Y)')
            if p and cell(p) in wanted:
                uid = row['암호화요양기호']
                if not uid or uid in providers:
                    raise ValueError('기관 식별자 누락 또는 중복')
                providers[uid] = p, kind, set()
        subject, = [n for n in archive.namelist() if n.startswith('5.') and '진료과목' in n]
        for row in records(archive, subject, 'cp949'):
            record = providers.get(row['암호화요양기호'])
            if record and row['진료과목코드명'].strip():
                record[2].add(row['진료과목코드명'].strip())
    if not providers or not occupied:
        raise ValueError('의료기관 원본 확인 필요')
    index = defaultdict(list)
    for p, kind, subjects in providers.values():
        category = None
        if kind == '한의원':
            category = 'korean'
        elif kind == '의원' and subjects & {'정형외과', '마취통증의학과'}:
            category = 'pain'
        elif kind == '의원' and not subjects:
            category = 'unknown'
        if category:
            index[cell(p)].append((p, category))
    return index, occupied


def local_metrics(building, apartments, medical, shops):
    p = building['coordinate']
    homes = list(nearby(apartments, p, 500))
    known = [units for units, _ in homes if isinstance(units, int) and units > 0]
    facilities = list(nearby(medical, p, 500))
    if not known:
        return 'housing', None
    if 'unknown' in facilities:
        return 'departments', None
    return None, dict(households=sum(known), complexCount=len(homes), knownComplexes=len(known),
                housingSources=sorted({source for _, source in homes}),
                koreanClinics=facilities.count('korean'), painClinics=facilities.count('pain'),
                shops=sum(nearby(shops, p, 250)))


def ledger_details(ids, period):
    archive_path = ROOT / 'work/building-use-input' / f'ledger-{period}.zip'
    fields = read(archive_path.with_suffix('.json'))['fields']
    if fields[0] != '관리_건축물대장_PK':
        raise ValueError('표제부 관리번호 열 변경')
    columns = [fields.index(key) for key in ('동_명', '기타_용도', '지상_층_수')]
    wanted = {uid.removeprefix('title-').encode(): uid for uid in ids}
    found = {}
    with ZipFile(archive_path) as archive:
        member, = archive.namelist()
        with archive.open(member) as stream:
            for line in stream:
                uid = wanted.pop(line.partition(b'|')[0], None)
                if uid is None:
                    continue
                row = line.rstrip(b'\r\n').split(b'|')
                wing, use, floors = (row[i].decode().strip() for i in columns)
                found[uid] = dict(wing=wing, otherUse=use,
                                  floors=int(floors) if floors.isdigit() and int(floors)>0 else None)
                if not wanted:
                    break
    if wanted:
        raise ValueError('후보 건물의 원본 표제부를 찾을 수 없습니다.')
    return found


def grade(row):
    # Round each component before summation so the visible points always add up.
    def points(value):
        return math.floor(value + .5)
    return dict(housing=points(35*min(row['households']/3000, 1)),
                competition=points(25/(1+row['koreanClinics']/4)),
                pain=points(15/(1+row['painClinics']/6)),
                shops=points(15*min(row['shops']/150, 1)),
                access=points(10*max(0, 1-row['meters']/1500)))


def build():
    guide = read(ROOT / 'src/opening-guide-data.json')
    sources = {s['id']: s for s in guide['sources']}
    for key, name in [('hira','medical'), ('shops','shops')]:
        meta = read(RAW / (key+'.meta.json'))
        if sources[key]['asOf'].replace('-', '') not in meta['name'] or meta['url'] != sources[key]['url']:
            raise ValueError(f'{name} 원천 자료 기준을 갱신하세요.')
    site_ids = [s['id'] for s in guide['sites']+guide['comparisonSites']]
    files = {site:read(GUIDE/'building-use-data'/(site+'.json')) for site in site_ids}
    buildings = {}
    ledger_dates = {(file['asOf'], file['sourceUrl']) for file in files.values()}
    (ledger_date, ledger_url), = ledger_dates
    for site, file in files.items():
        if file['siteId'] != site or file['coordinateDate'] != sources['shops']['asOf']:
            raise ValueError('건물 스냅샷 후보 또는 주소점 기준 불일치')
        for row in file['items']:
            if row['status'] == 'first':
                buildings[row['id']] = row
    ledger = ledger_details(buildings, ledger_date)
    wanted = {c for row in buildings.values() for c in cells(row['coordinate'], 500)}
    medical, occupied = medical_index(wanted)
    shops = shops_index(wanted)
    dataset = read(ROOT / 'public/data/real/apartments/catchment.json')
    apartments, seen = defaultdict(list), set()
    for uid, _, x, y, units, source in dataset['items']:
        if uid and uid not in seen and cell((x,y)) in wanted:
            seen.add(uid)
            apartments[cell((x,y))].append(((x,y), (units,source)))
    measurements, withheld = {}, {}
    for uid, b in buildings.items():
        key = address_key(b['address'])
        if NON_CLINIC.search(b['name']) or NON_CLINIC.fullmatch(ledger[uid]['otherUse']):
            withheld[uid] = 'dedicated'
        elif not key:
            withheld[uid] = 'unmatchedAddress'
        elif key in occupied:
            withheld[uid] = 'occupied'
        else:
            reason, result = local_metrics(b, apartments, medical, shops)
            if reason:
                withheld[uid] = reason
            else:
                measurements[uid] = result
    output = {}
    used_sources = set()
    for site, file in files.items():
        pool = []
        first = [row for row in file['items'] if row['status']=='first']
        for b in first:
            measured = measurements.get(b['id'])
            if measured is None:
                continue
            row = {**b, **measured, 'ledgerDetails':ledger[b['id']]}
            row['components'] = grade(row)
            row['score'] = sum(row['components'].values())
            pool.append(row)
        pool.sort(key=lambda r:(-r['score'], -r['households'], r['koreanClinics'], r['meters'], r['id']))
        rings = {}
        for radius in RADII:
            compared = [r for r in pool if r['meters'] <= radius]
            items = [dict(row, rank=i+1) for i,row in enumerate(compared[:3])]
            for item in items:
                used_sources.update(item['housingSources'])
            within = [r for r in first if r['meters'] <= radius]
            exclusions = dict.fromkeys(('dedicated','occupied','unmatchedAddress','housing','departments'), 0)
            for r in within:
                if r['id'] in withheld:
                    exclusions[withheld[r['id']]] += 1
            rings[str(radius)] = dict(eligibleCount=len(within), comparedCount=len(compared),
                                      exclusions=exclusions, items=items)
        output[site] = rings
    if not measurements or not seen:
        raise ValueError('추천 근거 원자료가 비어 있습니다.')
    return dict(sites=output, sources=dict(ledger=dict(label='국토교통부 건축물대장 표제부',asOf=ledger_date,url=ledger_url),
                medical=sources['hira'], shops=sources['shops'],
                housing=[dict(key=k,**dataset['sources'][k]) for k in sorted(used_sources)]))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    data = build()
    if args.check:
        if data != read(OUTPUT):
            raise SystemExit('추천 자료 재생성 필요')
    else:
        with tempfile.NamedTemporaryFile(mode='w', dir=OUTPUT.parent, encoding='utf-8', newline='\n', delete=False) as out:
            json.dump(data, out, ensure_ascii=False, separators=(',', ':'), allow_nan=False)
            out.write('\n')
        Path(out.name).replace(OUTPUT)
    print('추천 후보지', len(data['sites']))
