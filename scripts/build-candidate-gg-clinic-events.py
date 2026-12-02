"""Build candidate-radius licensing records from the published Gyeonggi bulk file."""
import argparse
import csv
import hashlib
import json
import math
import os
import tempfile
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PORTAL = 'https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=CD7VWRMULOS3BCNVZ89H28804964&infSeq=1'
SOURCE = '경기도 의원 현황 인허가'

# Each later notice identifies one license by name, permit date and registered
# building. The old provincial file supplies its coordinates, not its current status.
CLOSURE_NOTICES = [
    ('삼평동의한의원', '2010-04-15', '성남시 분당구 판교로 372,', '2026-05-28', '2026-12-02',
     '오픈체크 · 지방행정 인허가 재게시', 'https://inhu.kr/permits/52493482'),
    ('형한의원', '2014-07-18', '성남시 분당구 성남대로 385,', '2026-06-04', '2026-12-02',
     'DB114 · 지방행정 인허가 재게시', 'https://db114.kr/place/health/view/H12_3780000_PHMA120143780064041100030'),
    ('빛과소리하성한의원', '2014-10-02', '성남시 분당구 분당내곡로 151,', '2026-07-15', '2026-12-02',
     '오픈체크 · 지방행정 인허가 재게시', 'https://inhu.kr/permits/52493430'),
    ('자강한의원', '2016-06-13', '성남시 분당구 돌마로 86,', '2026-07-25', '2026-12-02',
     '오픈체크 · 지방행정 인허가 재게시', 'https://inhu.kr/permits/52492928'),
    ('서진한의원', '2025-02-26', '성남시 분당구 황새울로200번길 40,', '2026-08-31', '2026-12-02',
     '오픈체크 · 지방행정 인허가 재게시', 'https://inhu.kr/permits/52492489'),
    ('강남한의원', '2018-04-30', '성남시 분당구 서현로210번길 17,', '2026-12-01', '2026-12-02',
     '오픈체크 · 지방행정 인허가 재게시', 'https://inhu.kr/permits/52493444'),
]


def parse_day(text):
    if not text:
        return None
    if len(text) == 8 and text.isdigit():
        text = text[:4] + '-' + text[4:6] + '-' + text[6:]
    return date.fromisoformat(text).isoformat()


def distance(a, b):
    dlon, dlat = (math.radians(y - x) for x, y in zip(a, b))
    h = math.sin(dlat/2)**2 + math.cos(math.radians(a[1])) * math.cos(math.radians(b[1])) * math.sin(dlon/2)**2
    return 12742017.6 * math.asin(math.sqrt(min(h, 1)))


def make_snapshot(folder, through, checked):
    year_start = checked[:4] + '-01-01'
    if through > checked:
        raise ValueError('원자료 기준일이 조사일보다 늦습니다.')
    guide = json.loads((ROOT/'src/opening-guide-data.json').read_text(encoding='utf8'))
    sites = guide['sites'] + guide.get('comparisonSites', [])
    hira = {row['id']: row for site in sites for row in site['nearby'] if row['kind'] == 'koreanClinic'}
    snapshot_day = next(source['asOf'] for source in guide['sources'] if source['id'] == 'hira')
    events = {}
    applied = set()
    notices = []
    for name, permit, road, end, verified_on, label, url in CLOSURE_NOTICES:
        if parse_day(end) > parse_day(verified_on):
            raise ValueError(name + ' 폐업 확인일이 발생일보다 이릅니다.')
        if year_start <= end and through < end and verified_on <= checked:
            notices.append((name, permit, road, end, verified_on, label, url))
    with (folder/'gglicensing').open(encoding='cp949', newline='') as handle:
        reader = csv.DictReader(handle)
        required = {'사업장명', '의료기관종별명', '인허가일자', '영업상태명', '폐업일자', '위도', '경도', '소재지도로명주소', '소재지지번주소'}
        if not required.issubset(reader.fieldnames or []):
            raise ValueError('경기도 인허가 파일의 열을 확인하세요.')
        for row in reader:
            if row['의료기관종별명'].strip() != '한의원':
                continue
            name = row['사업장명'].strip()
            address = (row['소재지도로명주소'] or row['소재지지번주소']).strip()
            opened = parse_day(row['인허가일자'])
            closed = parse_day(row['폐업일자'])
            status = row['영업상태명'].strip()
            source_label, url, source_checked = SOURCE, PORTAL, checked
            for clinic, permit, road, end, verified_on, label, source in notices:
                if clinic == name and permit == opened and road in address:
                    if closed and closed != end:
                        raise ValueError(name + ' 폐업일 충돌')
                    closed, status, source_label, url, source_checked = end, '폐업', label, source, verified_on
                    applied.add((name, opened, road))
            if closed:
                if status not in ('폐업', '직권폐업') or not year_start <= closed <= checked:
                    continue
            elif status not in ('영업중', '영업/정상') or not opened or not year_start <= opened <= through:
                continue
            if not opened or (closed and opened > closed) or not (row['경도'] and row['위도']):
                continue
            point = [float(row['경도']), float(row['위도'])]
            if not all(math.isfinite(n) for n in point) or not any(distance(point, site['coordinate']) <= 1500 for site in sites):
                continue
            matches = [item['id'] for item in hira.values() if item['name'] == name and
                       item['openedOn'] == opened and distance(point, item['coordinate']) <= 80]
            # An older operating permit alone cannot add a practice missing from a newer roster.
            if not closed and through < snapshot_day and len(matches) != 1:
                continue
            digest = hashlib.sha256('|'.join([name, opened, address]).encode()).hexdigest()[:20]
            key = 'gg-permit-' + digest
            event = {'id': key, 'name': name, 'kind': 'koreanClinic', 'typeLabel': '한의원',
                     'coordinate': point, 'address': address, 'openedOn': opened}
            if closed:
                event['closedOn'] = closed
            if len(matches) == 1:
                event['matchedId'] = matches[0]
            event['supplemental'] = {'dateKind': 'permit', 'checkedOn': source_checked, 'sourceLabel': source_label,
                                     'sourceUrl': url, 'mapSourceUrl': PORTAL}
            if key in events and events[key] != event:
                raise ValueError(name + ' 인허가 건 식별 충돌')
            events[key] = event
    if applied != {(name, permit, road) for name, permit, road, *_ in notices}:
        raise ValueError('개별 폐업 증빙과 일치하는 경기도 원자료 행이 없습니다.')
    if not events:
        raise ValueError('유효한 등록 이력이 없습니다. 기존 결과를 보존합니다.')
    return {'asOf': checked, 'coverage': [{'area': '경기도', 'through': through,
            'sourceLabel': SOURCE, 'sourceUrl': PORTAL, 'license': '상업적 이용·콘텐츠 변경 허용'}],
            'events': sorted(events.values(), key=lambda row: (row.get('closedOn', row['openedOn']), row['id']))}


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--folder', type=Path, default=ROOT/'work/clinic-context-input')
    cli.add_argument('--through', type=parse_day, required=True, help='경기도 원본 공표일')
    cli.add_argument('--checked', type=parse_day, required=True, help='실제 조사일')
    cli.add_argument('--output', type=Path, default=ROOT/'src/opening-guide/clinic-license-events.json')
    args = cli.parse_args()
    result = make_snapshot(args.folder, args.through, args.checked)
    with tempfile.NamedTemporaryFile('w', encoding='utf8', newline='\n', dir=args.output.parent, delete=False) as tmp:
        json.dump(result, tmp, ensure_ascii=False, indent=2)
        tmp.write('\n')
    try:
        os.replace(tmp.name, args.output)
    finally:
        Path(tmp.name).unlink(missing_ok=True)
    print(len(result['events']), 'candidate-radius licensing records')
