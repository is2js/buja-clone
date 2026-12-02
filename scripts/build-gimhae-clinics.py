"""Build Gimhae HIRA inventory, NHIS checks and dated MOIS permit events. Requires pyproj."""
import argparse
import csv
import hashlib
import io
import json
import re
import runpy
import http.cookiejar
import tempfile
from urllib import request
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / 'scripts'
staffing = runpy.run_path(str(SCRIPTS / 'build-clinic-staffing.py'))
roster = runpy.run_path(str(SCRIPTS / 'check-opening-clinic-rosters.py'))

DEPARTMENTS = {'정형외과', '마취통증의학과'}
DIRECTORY_URL = 'https://www.nhis.or.kr/nhis/healthin/retrieveMdcAdminSknsClinic.do'
LICENSING_URL = 'https://www.data.go.kr/data/15045024/fileData.do'
PERMIT_PORTAL = 'https://file.localdata.go.kr'


def rows(archive, prefix, as_of):
    name, = (n for n in archive.namelist() if n.startswith(prefix + '.') and n.endswith('.csv'))
    if not re.search(rf'\({as_of.year}\.0?{as_of.month}\.\)', name):
        raise ValueError('심평원 ZIP 내부 날짜와 메타데이터 불일치')
    with io.TextIOWrapper(archive.open(name), encoding='cp949', newline='') as stream:
        yield from csv.DictReader(stream)


def read_facilities(folder):
    meta = json.loads((folder / 'hira.meta.json').read_bytes())
    as_of = date.fromisoformat(meta['name'].rsplit('_',1)[1])
    if meta['url'] != staffing['SOURCE']:
        raise ValueError('심평원 메타데이터의 출처를 확인하세요.')
    source = {'label':'건강보험심사평가원 전국 병의원 및 약국 현황', 'asOf':as_of.isoformat(),
              'url':meta['url'], 'license':'공공누리 제1유형'}
    city = roster['district_rings'](['48250'])['48250']
    selected = {}
    kinds = {'한의원': 'koreanClinic', '의원': 'clinic'}
    with ZipFile(folder / 'hira.bin') as archive:
        for row in rows(archive, '1', as_of):
            kind = kinds.get(row['종별코드명'])
            if (row['시도코드명'], row['시군구코드명']) != ('경남', '김해시') or not kind:
                continue
            key = row['암호화요양기호']
            if not key or key in selected:
                raise ValueError('중복 또는 누락된 기관키')
            try:
                coord = [float(row['좌표(X)']), float(row['좌표(Y)'])]
            except ValueError:
                coord = None
            if coord and not roster['in_district'](coord, city):
                coord = None
            opened = row['개설일자'].strip()
            try:
                opening = date.fromisoformat(opened)
            except ValueError:
                opening = None
            selected[key] = dict(id=hashlib.sha256(key.encode()).hexdigest()[:20],
                kind=kind, name=row['요양기관명'].strip(), address=row['주소'].strip(),
                coordinate=list(coord) if coord else None,
                openedOn=opening.isoformat() if opening and opening <= as_of else None,
                staff=staffing['counts'](row, '한방' if kind == 'koreanClinic' else '의과'),
                departments=set())
        for row in rows(archive, '5', as_of):
            item = selected.get(row['암호화요양기호'])
            if item and row['진료과목코드명'].strip():
                item['departments'].add(row['진료과목코드명'].strip())

    quality = Counter()
    facilities = []
    for item in selected.values():
        if item['kind'] == 'clinic':
            if not item['departments']:
                quality['unknownClinicDepartments'] += 1
            if not item['departments'] & DEPARTMENTS:
                continue
        item['departments'] = sorted(item['departments'] & DEPARTMENTS)
        if not item['coordinate']:
            quality['missingCoordinates'] += 1
            continue
        facilities.append(item)
    if {item['kind'] for item in facilities} != set(kinds.values()):
        raise ValueError('한의원 또는 정형·통증 의원 원천 수록 누락')
    return source, sorted(facilities, key=lambda f: f['id']), quality


def crosscheck(directory, facilities, checked_on):
    cache = directory / checked_on.isoformat()
    summary = cache / 'nhis-gimhae.json'
    if summary.exists():
        records = json.loads(summary.read_bytes())
    else:
        if checked_on != datetime.now(timezone(timedelta(hours=9))).date():
            raise ValueError('과거 확인일에는 해당 날짜에 수집한 캐시가 필요합니다.')
        cache.mkdir(parents=True, exist_ok=True)
        # Same paging, total-count and uniqueness checks as the existing corridor.
        records = roster['nhis_rows'](cache, ['48250'])
        if not records:
            raise ValueError('공단 김해시 한의원 명부 없음')
        staffing['save'](summary, records)
    if not records or any(r.get('SI_DO_CD') != '48' or r.get('SI_GUN_GU_CD') != '250'
                          or r.get('CLSFC_CD_DESC') != '한의원' for r in records.values()):
        raise ValueError('공단 응답 지역 또는 종별 변경')

    def identity(name, address):
        return (roster['normalized'](name), roster['road'](address))

    by_address = defaultdict(list)
    for row in records.values():
        by_address[identity(row['HP_NAME'], row['HP_ADDR'])].append(row)
    # Two HIRA identifiers may describe one physical practice. Consolidate only
    # an exact registration with one staffed row and one independently matched office.
    groups = defaultdict(list)
    for item in facilities:
        if item['kind'] == 'koreanClinic' and item['openedOn'] and item['address']:
            groups[(item['name'], item['address'], item['openedOn'], tuple(item['coordinate']))].append(item)
    superseded = set()
    for (name, address, _, coordinate), items in groups.items():
        if len(items) < 2 or len(by_address[identity(name,address)]) != 1:
            continue
        other = by_address[identity(name,address)][0]
        try:
            separation = roster['dist'](coordinate,[float(other['LNG']),float(other['LAT'])])
        except (TypeError,ValueError):
            continue
        staffed = [item for item in items if (item['staff'] or 0) > 0]
        if separation <= 50 and len(staffed) == 1 and all(i['staff'] is not None for i in items):
            superseded.update(i['id'] for i in items if i['staff'] == 0)
    facilities[:] = [f for f in facilities if f['id'] not in superseded]
    by_hira = Counter(identity(f['name'], f['address']) for f in facilities if f['kind'] == 'koreanClinic')
    matched = 0
    for item in facilities:
        key = identity(item['name'], item['address'])
        if item['kind'] != 'koreanClinic' or not key[1] or by_hira[key] != 1 or len(by_address[key]) != 1:
            continue
        row = by_address[key][0]
        try:
            coord = [float(row['LNG']),float(row['LAT'])]
        except (TypeError,ValueError):
            coord = None
        if coord and roster['dist'](item['coordinate'], coord) <= 1000:
            item['nhisMatched'] = True
            matched += 1
    if not matched:
        raise ValueError('공단과 심평원 한의원 명부 주소 대조 실패')
    return {'label': '국민건강보험공단 병(의)원 찾기 · 김해시 한의원', 'url': DIRECTORY_URL,
            'checkedOn': checked_on.isoformat(), 'listed': len(records), 'matched': matched,
            'mergedDuplicateRows':len(superseded)}


def permit_events(directory, facilities, checked_on):
    from pyproj import Transformer
    path = directory / checked_on.isoformat() / 'permits.bin'
    if not path.exists():
        if checked_on != datetime.now(timezone(timedelta(hours=9))).date():
            raise ValueError('과거 인허가 조사는 해당 날짜의 김해시 파일을 준비하세요.')
        op = request.build_opener(request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        op.addheaders = [('User-Agent','Mozilla/5.0'), ('Referer','https://www.data.go.kr/')]
        form = PERMIT_PORTAL + '/file/clinics/info'
        with op.open(form, timeout=30) as res:
            if 'value="5350000">경남김해시' not in res.read().decode('utf-8'):
                raise ValueError('의원 지역 선택 목록에서 김해시를 찾지 못했습니다.')
        op.addheaders = [('User-Agent','Mozilla/5.0'),('Referer',form)]
        with op.open(PERMIT_PORTAL + '/file/validate/download-count',timeout=20):
            pass
        with op.open(PERMIT_PORTAL + '/file/download/clinics/info?orgCode=5350000',timeout=45) as res:
            if res.headers.get_content_type() != 'text/csv':
                raise ValueError('김해시 의원 CSV 대신 다른 응답이 반환되었습니다.')
            raw = res.read()
        if not raw.decode('cp949').startswith('개방자치단체코드,관리번호,'):
            raise ValueError('인허가 CSV 형식을 확인하세요.')
        path.parent.mkdir(parents=True,exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=path.parent,delete=False) as cache:
            cache.write(raw)
        Path(cache.name).replace(path)
    with path.open(encoding='cp949',newline='') as f:
        rows = list(csv.DictReader(f))
    if not rows or {row['개방자치단체코드'] for row in rows} != {'5350000'}:
        raise ValueError('김해시 인허가 원본 지역코드 변경')
    through = max(date.fromisoformat(r['데이터갱신시점'][:10]) for r in rows)
    if through > checked_on:
        raise ValueError('조회일 이후 원본이 있어 처리할 수 없습니다.')
    city = roster['district_rings'](['48250'])['48250']
    transform = Transformer.from_crs('EPSG:5174','EPSG:4326',always_xy=True)
    index = defaultdict(list)
    for item in facilities:
        index[(item['kind'],item['name'],roster['road'](item['address']),item['openedOn'])].append(item)
    events = []
    seen = set()
    year = through.year
    missing = 0
    for row in rows:
        korean = row['의료기관종별명'] == '한의원'
        departments = sorted(DEPARTMENTS & set(s.strip() for s in row['진료과목내용명'].split(',')))
        if not korean and not (row['의료기관종별명'] == '의원' and departments):
            continue
        opened = date.fromisoformat(row['인허가일자'])
        closed = None
        if row['상세영업상태명'] in {'폐업','직권폐업'} and row['폐업일자']:
            closed = date.fromisoformat(row['폐업일자'])
        if not (opened.year == year and opened <= through or closed and closed.year == year and closed <= through):
            continue
        if (closed and closed < opened) or row['상세영업상태명'] not in {'영업중','폐업','직권폐업'}:
            continue
        if not row['관리번호'] or row['관리번호'] in seen:
            raise ValueError('김해 개폐업 회차 관리번호 결측 또는 중복')
        seen.add(row['관리번호'])
        kind = 'koreanClinic' if korean else 'clinic'
        name, address = row['사업장명'].strip(), row['도로명주소'].strip()
        matches = index[(kind,name,roster['road'](address),opened.isoformat())] if roster['road'](address) else []
        match = matches[0] if len(matches) == 1 else None
        try:
            coord = list(transform.transform(float(row['좌표정보(X)']),float(row['좌표정보(Y)'])))
        except ValueError:
            coord = None
        if coord and not roster['in_district'](coord,city):
            coord = None
        geometry = '행정안전부 의원 인허가 좌표'
        if match and (not coord or roster['dist'](coord,match['coordinate']) <= 150):
            coord,geometry = match['coordinate'],'동일 개설회차·주소의 심평원 대표점'
        elif match:
            raise ValueError('주소와 개설일이 일치하지만 인허가·심평원 좌표가 충돌합니다: '+name)
        if not coord:
            missing += 1
            continue
        events.append(dict(id='permit-'+hashlib.sha256(row['관리번호'].encode()).hexdigest()[:20],
            matchedId=match['id'] if match else None, kind=kind,name=name,address=address,
            coordinate=coord,coordinateSource=geometry,departments=departments,openedOn=opened.isoformat(),
            closedOn=closed.isoformat() if closed and closed <= through else None))
    source = {'label':'행정안전부 건강_의원 · 김해시 인허가', 'url':LICENSING_URL,
              'asOf':through.isoformat(),'checkedOn':checked_on.isoformat(),'license':'이용허락범위 제한 없음'}
    return ({'source':source,'year':year,'unlocated':missing,'records':len(rows)},
            sorted(events,key=lambda e:e['id']))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--input', type=Path, default=ROOT / 'work/clinic-input')
    p.add_argument('--cache', type=Path, default=ROOT / 'work/gimhae-clinic-rosters')
    p.add_argument('--checked-on', required=True, type=date.fromisoformat)
    p.add_argument('--output', type=Path, default=ROOT / 'src/gimhae-clinics.json')
    args = p.parse_args()
    source, facilities, quality = read_facilities(args.input)
    if args.checked_on < date.fromisoformat(source['asOf']):
        raise ValueError('분기 기준일 이전에는 이 명부를 대조할 수 없습니다.')
    nhis = crosscheck(args.cache, facilities, args.checked_on)
    licensing, events = permit_events(args.cache,facilities,args.checked_on)
    counts = Counter(f['kind'] for f in facilities)
    coverage = {'district': '경상남도 김해시', 'koreanClinic': counts['koreanClinic'],
                'clinic': counts['clinic'], 'missingCoordinates': quality['missingCoordinates'],
                'unknownClinicDepartments': quality['unknownClinicDepartments'],
                'nhis': nhis, 'licensingUrl': LICENSING_URL,
                'note': '기관 수는 심평원 분기 등록 기준입니다. 한의원은 공단 명부와 대조하고, 개설·폐업 이력은 김해시 인허가에서 별도 집계합니다. 정형외과·마취통증의학과를 모두 신고한 의원은 한 곳으로 셉니다.'}
    staffing['save'](args.output, {'source':source, 'facilities':facilities, 'coverage':coverage,
                                   'licensing':licensing,'events':events})
    print(source['asOf'], dict(counts), dict(quality), 'NHIS', nhis['matched'], '/', nhis['listed'])


if __name__ == '__main__':
    main()
