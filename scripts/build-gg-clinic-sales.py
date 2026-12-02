"""Match Gyeonggi outpatient industry estimates to unambiguous trade areas."""
import argparse
import csv
import json
import sys
import tempfile
from collections import Counter, defaultdict
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'work/geo-deps'))
from shapely import Point, STRtree, make_valid
from shapely.geometry import shape

PORTAL = 'https://data.gg.go.kr'
DATASETS = {'sales':'B7BIA8NM4VIXSPPQQV0132089283', 'alley':'VC8S8H646TPGS80AKMU630453421',
            'big':'SYPPJE5ZYOU3SYUJ10ZR30445090'}
INDUSTRIES = {'86201': ('clinic', '일반의원'), '86203': ('koreanClinic', '한의원')}


def download(cache):
    import requests
    from bs4 import BeautifulSoup
    cache.mkdir(parents=True, exist_ok=True)
    for name, dataset in DATASETS.items():
        with requests.Session() as session:
            session.headers.update({'User-Agent':'Mozilla/5.0', 'Accept-Language':'ko-KR'})
            page = session.get(PORTAL + '/portal/data/service/selectServicePage.do',
                               params={'infId':dataset, 'infSeq':1}, timeout=40)
            page.raise_for_status()
            form = BeautifulSoup(page.content, 'html.parser').select_one('#sheet-search-form')
            if not form:
                raise ValueError('경기데이터드림 파일 신청 양식을 확인할 수 없습니다.')
            data = {i['name']:i.get('value','') for i in form.select('input[type=hidden][name]')}
            headers = {'Referer':page.url, 'X-CSRF-TOKEN':data['_csrf']}
            session.post(PORTAL + '/portal/data/sheet/saveInfUsePurp.do', headers=headers,
                         data={'infId':dataset,'dsUsePurpsCd':'U04','dsUsePurps':''}, timeout=40).raise_for_status()
            response = session.get(PORTAL + '/portal/data/sheet/downloadSheetData.do', headers=headers,
                                   params={**data, 'downloadType':'C'}, timeout=90)
            response.raise_for_status()
            if '상권명' not in response.content.splitlines()[0].decode('cp949'):
                raise ValueError('CSV 응답 확인 실패')
            with tempfile.NamedTemporaryFile(dir=cache, delete=False) as file:
                file.write(response.content)
            Path(file.name).replace(cache / (name + '.bin'))


def rows(cache, name):
    with (cache / (name+'.bin')).open(encoding='cp949', newline='') as file:
        yield from csv.DictReader(file)


def amount(value):
    n = Decimal(value)
    if not n.is_finite() or n < 0 or n != n.to_integral_value():
        raise ValueError('매출값 단위 또는 형식 변경')
    return int(n)


def matched_sales(cache):
    ids = defaultdict(set)
    clinic = defaultdict(set)
    latest = (0, 0)
    for row in rows(cache, 'sales'):
        period = (int(row['기준연도']), int(row['기준분기']))
        if not 1 <= period[1] <= 4:
            raise ValueError('분기 형식 변경')
        if period < latest:
            continue
        if period > latest:
            latest = period
            ids.clear()
            clinic.clear()
        area = row['상권ID'], row['상권명']
        ids[area[1]].add(area[0])
        industry = INDUSTRIES.get(row['산업분류코드'])
        if industry:
            kind, label = industry
            if row['산업분류코드명'] != label:
                raise ValueError(f'{label} 산업분류코드와 업종명 불일치')
            clinic[(*area, kind)].add(tuple(row.items()))
    areas = {}
    for (area_id, name, kind), records in clinic.items():
        if len(ids[name]) != 1 or len(records) != 1:
            continue
        record = dict(next(iter(records)))
        if record['매출금액'] and record['매출건수']:
            areas[name, kind] = (area_id, amount(record['매출금액']), amount(record['매출건수']))
    return latest, areas


def providers():
    core = ROOT / 'public/data/clinic/core'
    manifest = json.loads((core / 'index.json').read_bytes())
    places = {}
    def add(row):
        if row['kind'] in ('koreanClinic', 'clinic') and row.get('coordinate'):
            place = row['coordinate'], row['kind']
            if places.setdefault(row['id'], place) != place:
                raise ValueError('기관 좌표 또는 종별 불일치')
    for shard in manifest['shards']:
        for row in json.loads((core / shard['file']).read_bytes()):
            if row['address'].startswith('경기도 '):
                add(row)
    guide = json.loads((ROOT / 'src/opening-guide-data.json').read_bytes())
    for site in guide['sites'] + guide['comparisonSites']:
        for row in site['nearby']:
            add(row)
    return places


def build(cache, output):
    period, sales = matched_sales(cache)
    boundaries, names, kinds = [], [], []
    for name, kind in [('alley','골목상권'), ('big','발달상권')]:
        for row in rows(cache, name):
            geom = shape(json.loads(row['다중지역정보']))
            if geom.geom_type not in ('Polygon','MultiPolygon') or geom.is_empty:
                raise ValueError('상권 경계 형식 변경')
            boundaries.append(geom if geom.is_valid else make_valid(geom))
            names.append(row['상권명'])
            kinds.append(kind)
    tree = STRtree(boundaries)
    multiplicity = Counter(names)
    areas, by_id = {}, {}
    for provider_id, (coords, kind) in providers().items():
        point = Point(*coords)
        hits = tree.query(point, predicate='intersects')
        if len(hits) != 1:
            continue
        idx = hits[0]
        name = names[idx]
        if not point.within(boundaries[idx]) or multiplicity[name] != 1 or (name, kind) not in sales:
            continue
        area_id, gross, count = sales[name, kind]
        area = areas.setdefault(area_id, [name, kinds[idx], {}])
        if area[:2] != [name, kinds[idx]]:
            raise ValueError('상권 ID에 연결된 이름·유형 불일치')
        area[2][kind] = [gross, count]
        by_id[provider_id] = [area_id,kind]
    if {pair[1] for pair in by_id.values()} != {kind for kind, _ in INDUSTRIES.values()}:
        raise ValueError('기관 종별 상권 연결 결과를 확인하세요. 기존 자료를 보존합니다.')
    report = {'year':period[0], 'quarter':period[1], 'areas':dict(sorted(areas.items())),
              'byProvider':dict(sorted(by_id.items()))}
    with tempfile.NamedTemporaryFile(dir=output.parent, mode='w', encoding='utf-8', newline='\n', delete=False) as file:
        json.dump(report, file, ensure_ascii=False, separators=(',',':'))
        file.write('\n')
    Path(file.name).replace(output)
    print(f'{period[0]} Q{period[1]}, {len(areas)} markets, {len(by_id)} linked clinics')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, default=ROOT / 'work/gg-clinic-sales')
    parser.add_argument('--output', type=Path, default=ROOT / 'src/gg-clinic-sales-data.json')
    parser.add_argument('--download', action='store_true')
    options = parser.parse_args()
    if options.download:
        download(options.cache)
    build(options.cache, options.output)
