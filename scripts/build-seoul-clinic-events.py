"""Extract dated Korean-clinic licences within 1.5 km of the opening-guide sites."""
import argparse
import csv
import hashlib
import json
from collections import Counter
from datetime import date
from math import asin, cos, radians, sin, sqrt
from pathlib import Path
from runpy import run_path

from pyproj import Transformer

ROOT = Path(__file__).resolve().parents[1]
LEGACY = run_path(str(ROOT / 'scripts/clinic-licensing.py'))
URL = 'https://data.seoul.go.kr/dataList/OA-16480/S/1/datasetView.do'
SOURCE = '서울 열린데이터광장 의원 인허가'


def distance(p, q):
    lon, lat, x, y = map(radians, [*p, *q])
    return 12742017.6 * asin(sqrt(sin((y-lat)/2)**2 + cos(lat)*cos(y)*sin((x-lon)/2)**2))


def extract(path, checked):
    guide = json.loads((ROOT / 'src/opening-guide-data.json').read_text('utf-8'))
    centers = [s['coordinate'] for s in guide['sites'] + guide['comparisonSites']]
    transform = Transformer.from_crs('EPSG:5174', 'EPSG:4326', always_xy=True)
    with path.open(encoding='cp949', newline='') as f:
        rows = list(LEGACY['distinct_rows'](csv.DictReader(f), 'seoul', Counter()))
    through = max(row['데이터갱신일자'].strip()[:10] for row in rows)
    if not (checked.year == date.fromisoformat(through).year and through <= str(checked)):
        raise ValueError('원천 갱신일과 조사일을 확인하세요.')
    events = []
    unlocated = Counter()
    for row in rows:
        if row['의료기관종별명'].strip() != '한의원':
            continue
        state = row['상세영업상태명'].strip()
        closed = state in {'폐업', '직권폐업'}
        if not closed and state != '영업중':
            continue
        opened = LEGACY['event_date'](row['인허가일자'])
        end = LEGACY['event_date'](row['폐업일자']) if closed else None
        event_day = end if closed else opened
        if not event_day or event_day.year != checked.year or str(event_day) > through:
            continue
        if closed and opened and end < opened:
            raise ValueError('폐업일이 인허가일보다 이릅니다.')
        address = row['도로명주소'].strip() or row['지번주소'].strip()
        try:
            lon, lat = transform.transform(float(row['좌표정보(X)']), float(row['좌표정보(Y)']), errcheck=True)
            if not (126 < lon < 128 and 37 < lat < 38):
                raise ValueError('서울 좌표 범위 밖')
        except (ValueError, RuntimeError):
            unlocated['closed' if closed else 'active'] += 1
            continue
        point = [round(lon,7), round(lat,7)]
        if not any(distance(center,point) <= 1500 for center in centers):
            continue
        uid = row['개방자치단체코드'].strip() + '/' + row['관리번호'].strip()
        record = {'id':'seoul-permit-' + hashlib.sha256(uid.encode()).hexdigest()[:20],
                  'name':row['사업장명'].strip(), 'kind':'koreanClinic','typeLabel':'한의원',
                  'coordinate':point, 'address':address, 'openedOn':str(opened) if opened else None,
                  'supplemental':{'dateKind':'permit','sourceUrl':URL,'sourceLabel':SOURCE,'checkedOn':str(checked)}}
        if end:
            record['closedOn'] = str(end)
        events.append(record)
    if not events:
        raise ValueError('후보지 반경의 인허가 행을 찾지 못했습니다.')
    return {'asOf':str(checked), 'coverage':[{'area':'서울','through':through,'sourceLabel':SOURCE,
             'sourceUrl':URL,'unlocatedCitywide':dict(unlocated)}],
            'events':sorted(events,key=lambda r:r['id'])}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input',type=Path)
    parser.add_argument('--checked-on',required=True,type=date.fromisoformat)
    parser.add_argument('--output',type=Path,default=ROOT / 'src/opening-guide/seoul-clinic-events.json')
    args = parser.parse_args()
    data = extract(args.input,args.checked_on)
    tmp = args.output.with_suffix('.tmp')
    tmp.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n','utf-8',newline='\n')
    tmp.replace(args.output)
    print(data['coverage'], Counter('closed' if r.get('closedOn') else 'active' for r in data['events']))
