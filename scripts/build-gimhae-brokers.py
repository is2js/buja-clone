"""Find nearby registered offices with published Gimhae landlines. Use --refresh to fetch the municipal CSV."""
import argparse
import hashlib
import json
import runpy
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
directory = runpy.run_path(str(ROOT / 'scripts/build-guide-brokers.py'))
roster = runpy.run_path(str(ROOT / 'scripts/check-opening-clinic-rosters.py'))
atomic_save = runpy.run_path(str(ROOT / 'scripts/build-clinic-staffing.py'))['save']


def main():
    params = argparse.ArgumentParser(description=__doc__)
    params.add_argument('--refresh', action='store_true')
    args = params.parse_args()
    source_file = ROOT / 'work/guide-broker-input/gimhae.csv'
    if args.refresh:
        import requests
        with requests.Session() as session:
            session.headers.update({'User-Agent':'Mozilla/5.0', 'Accept-Language':'ko-KR'})
            # Checks the licence on Gimhae's own file detail before downloading.
            content = directory['fetch_city'](session, '김해시', '경상남도')
        source_file.parent.mkdir(parents=True, exist_ok=True)
        stage = source_file.with_suffix('.tmp')
        stage.write_bytes(content)
        stage.replace(source_file)
    rows = directory['read_csv'](source_file.read_bytes())
    as_of, = {date.fromisoformat(r['데이터기준일자']) for r in rows}
    offices = {}
    missing = 0
    city = roster['district_rings'](['48250'])['48250']
    for row in rows:
        key = row['개설등록번호'].strip()
        address = row['소재지도로명주소'].strip()
        if not key or not address or '김해시' not in address:
            raise ValueError('김해시 등록번호 또는 주소 확인 필요')
        try:
            point = [float(row['경도']),float(row['위도'])]
        except ValueError:
            point = None
        if not point or not roster['in_district'](point,city):
            missing += 1
            continue
        number = directory['phone'](row['전화번호'])
        public_phone = number if number and number.startswith('055-') else None
        office = {'id':hashlib.sha256(key.encode()).hexdigest()[:16], 'name':row['중개사무소명'].strip(),
                  'address':address, 'coordinate':point, 'phone':public_phone}
        if key in offices and offices[key] != office:
            raise ValueError('같은 등록번호의 사무소 기록 충돌')
        offices[key] = office
    if not offices or not any(o['phone'] for o in offices.values()):
        raise ValueError('김해시 등록 사무소 위치와 업무전화 누락')
    stations = json.loads((ROOT / 'src/gimhae-transit.json').read_bytes())['stations']
    sites = {}
    for station in stations:
        origin = [station['lng'], station['lat']]
        ordered = sorted(((roster['dist'](origin,o['coordinate']),o) for o in offices.values()),
                         key=lambda pair:(pair[0],pair[1]['id']))
        rings = {}
        for radius in (500,1000,1500):
            nearby = [(meters,o) for meters,o in ordered if meters <= radius]
            callable_offices = [(meters,o) for meters,o in nearby if o['phone']]
            rings[radius] = {'count':len(nearby),'callable':len(callable_offices),
                             'offices':[{**o,'meters':round(meters)} for meters,o in callable_offices[:3]]}
        sites[station['id']] = rings
    source = {'label':'김해시 공인중개사사무소 등록 명부', 'url':directory['STANDARD'],
              'asOf':as_of.isoformat(), 'license':'이용허락범위 제한 없음',
              'note':'김해시 개별 파일의 등록 사무소입니다. 공개된 055 사무실 전화가 있는 가까운 3곳을 보여줍니다. 방문 전 영업과 매물 취급 여부를 확인하세요.'}
    atomic_save(ROOT / 'src/gimhae-brokers.json',
                {'source':source,'missingCoordinates':missing,'officesLocated':len(offices),
                 'centers':{s['id']:[s['lng'],s['lat']] for s in stations},'sites':sites})
    print(as_of,len(offices),'offices;',missing,'missing;',[(s,rs[1000]['callable']) for s,rs in sites.items()])


if __name__ == '__main__':
    main()
