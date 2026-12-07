"""Build the Gyeonggi Korean-clinic revenue and floor rent references from official releases."""
import csv
import io
import json
import math
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
import re
import sys
import tempfile
from xml.etree import ElementTree as XML
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
sys.path.extend(str(ROOT / 'work' / folder) for folder in ('geo-deps', 'clinic-footfall-runtime'))
import shapefile
from shapely.geometry import Point, shape

STUDY = ROOT / 'src/clinic-location-study'
CACHE = ROOT / 'work/clinic-location-finance-input'
PERIOD = '2026.3Q'
REPORT = 'https://www.reb.or.kr/r-one/portal/bbs/rpt/selectBulletinPage.do?bbsCd=RPT&seq='
FLOORS = ['1층', '2층', '3층']


def industry_records():
    files = sorted((ROOT / 'work/regional-institution-input').glob('101_DT_3KB9001_Y_*.bin'), reverse=True)[:2]
    results = []
    for file in files:
        year = int(file.stem[-4:])
        with ZipFile(file) as archive:
            raw = archive.read(file.stem + '.csv')
        try:
            lines = raw.decode('utf-8-sig').splitlines()
        except UnicodeDecodeError:
            lines = raw.decode('cp949').splitlines()
        header = next(i for i, line in enumerate(lines) if '사업체수 (개)' in line and '매출액 (백만원)' in line)
        [row] = [r for r in csv.DictReader(lines[header:]) if r['시도별'] == '경기도'
                 and r['C산업별'].strip("'") == '86203' and r['산업별'].strip() == '한의원' and r['시점'] == str(year)]
        businesses = Decimal(row['사업체수 (개)'])
        millions = Decimal(row['매출액 (백만원)'])
        if businesses <= 0 or millions < 0 or any(n != int(n) for n in (businesses, millions)):
            raise ValueError('사업체수·통계단위 확인 필요')
        results.append(dict(year=year, businesses=int(businesses), salesMillionWon=int(millions)))
    if len(results) != 2 or results[0]['year'] - results[1]['year'] != 1:
        raise ValueError('연속된 두 해의 시도별 서비스업 원표가 필요합니다.')
    return results


def rent_records():
    with ZipFile(CACHE / 'reb-retail-2026q3.xlsx') as book:
        strings = [''.join(i.itertext()).strip() for i in XML.fromstring(book.read('xl/sharedStrings.xml')).findall('{*}si')]
        sheet = next(s for s in XML.fromstring(book.read('xl/workbook.xml')).findall('.//{*}sheet') if s.get('name') == '405')
        rid = sheet.get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id')
        target = next(r.get('Target') for r in XML.fromstring(book.read('xl/_rels/workbook.xml.rels')) if r.get('Id') == rid)
        ref_col = None
        regions = {}
        with book.open('xl/' + target) as stream:
            for _, row in XML.iterparse(stream, events=('end',)):
                if not row.tag.endswith('}row'):
                    continue
                cells = {}
                for elem in row.findall('{*}c'):
                    text = elem.findtext('{*}v')
                    if text is not None:
                        col = re.match(r'[A-Z]+', elem.get('r'))[0]
                        cells[col] = strings[int(text)] if elem.get('t') == 's' else text
                if row.get('r') == '1' and '집합 상가' not in cells.get('A', ''):
                    raise ValueError('집합상가 원표 확인 필요')
                if cells.get('A') == '지역구분(1)':
                    [ref_col] = [col for col, value in cells.items() if value == PERIOD]
                if cells.get('A') == '경기' and cells.get('C') in FLOORS:
                    if cells.get('D') != '층별임대료(천원/㎡)' or not ref_col:
                        raise ValueError('임대료 열·단위 확인 필요')
                    levels = regions.setdefault(cells['B'], {})
                    raw = cells.get(ref_col)
                    if raw not in (None, '-', '…'):
                        # The published workbook displays tenths of a thousand won per square meter.
                        unit = Decimal(raw).quantize(Decimal('0.1'), rounding=ROUND_HALF_UP)
                        if unit <= 0 or cells['C'] in levels:
                            raise ValueError('층 자료 중복 또는 비양수 임대료')
                        levels[cells['C']] = int(unit * 1000)
                row.clear()
        if set(regions.get('계', {})) != set(FLOORS):
            raise ValueError('경기 집합상가 층별 자료가 필요합니다.')
        return regions


def rent_market_matches(rates, clinics):
    with ZipFile(CACHE / 'reb-markets-2026q3.zip') as z:
        pieces = {n.rsplit('.', 1)[-1]: z.read(n) for n in z.namelist()}
    if b'WGS_1984_Web_Mercator_Auxiliary_Sphere' not in pieces['prj'] or pieces['cpg'].strip().upper() != b'UTF-8':
        raise ValueError('좌표계 또는 속성 인코딩 변경')
    matches = {}
    polygons = []
    with shapefile.Reader(**{ext: io.BytesIO(pieces[ext]) for ext in ('shp', 'shx', 'dbf')}, encoding='utf-8') as reader:
        for item in reader.iterShapeRecords():
            attr = item.record.as_dict()
            if attr['시도'] != '41' or attr['집합'] != 'O':
                continue
            area = attr['상권명']
            geometry = shape(item.shape.__geo_interface__)
            if geometry.geom_type not in ('Polygon', 'MultiPolygon') or geometry.is_empty or not geometry.is_valid:
                raise ValueError(f'상권 도형 확인 필요: {area}')
            polygons.append((area, geometry))
    for clinic in clinics:
        lon, lat = clinic['coordinate']
        # The source identifies WGS84 Web Mercator. Keep source polygons in the native CRS.
        point = Point(6378137 * math.radians(lon), 6378137 * math.asinh(math.tan(math.radians(lat))))
        hits = [(area, poly) for area, poly in polygons if poly.intersects(point)]
        if len(hits) == 1:
            area, poly = hits[0]
            if poly.contains(point) and rates.get(area):
                matches[clinic['id']] = [lon, lat, area]
    return matches


if __name__ == '__main__':
    clinics = json.loads((STUDY / 'study.json').read_bytes())['clinics']
    rates = rent_records()
    by_clinic = rent_market_matches(rates, clinics)
    used = sorted({'계', *(row[2] for row in by_clinic.values())})
    data = dict(industry=industry_records(), rent=dict(period='2026년 3분기', sourceUrl=REPORT + '3996',
                boundariesUrl=REPORT + '3516', byArea={key: rates[key] for key in used}, byClinic=by_clinic))
    with tempfile.NamedTemporaryFile('w', encoding='utf-8', dir=STUDY, delete=False, newline='\n') as temp:
        json.dump(data, temp, ensure_ascii=False, separators=(',', ':'))
        temp.write('\n')
    Path(temp.name).replace(STUDY / 'finance-data.json')
    print(len(clinics), 'clinics;', len(by_clinic), 'in a published rent market;', ', '.join(used))
