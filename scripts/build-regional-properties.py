"""Build clinic-centred apartment and first-kind premises evidence for Gimhae and Namhae."""
import argparse
import csv
import io
import json
import re
import runpy
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / 'work'
OUT = ROOT / 'src/regional-guide'
KST = timezone(timedelta(hours=9))
CITIES = {'48250': 'gimhae', '48840': 'namhae'}
TITLE = runpy.run_path(str(ROOT / 'scripts/build-opening-building-uses.py'))
HOUSING = runpy.run_path(str(ROOT / 'scripts/build-gimhae-catchment.py'))
PARCEL_URL = 'https://www.data.go.kr/data/15123899/openapi.do'
ROAD = re.compile(r'^(?:경상남도|경남)\s+(?:김해시|남해군)\s+(?:(\S+[읍면])\s+)?(\S+(?:로|길))\s+(\d+(?:-\d+)?)(?=[,(\s]|$)')


def read(path):
    return json.loads(path.read_bytes())


def save(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, delete=False, mode='w', encoding='utf-8', newline='\n') as tmp:
        json.dump(value, tmp, ensure_ascii=False, separators=(',', ':'), allow_nan=False)
        tmp.write('\n')
    Path(tmp.name).replace(path)


def namhae_plots(apartments, refresh):
    # No live authentication or cadastral geometry is shipped in the public guide.
    geo = runpy.run_path(str(ROOT / 'scripts/build-namhae-regions.py'))
    from shapely.geometry import shape
    cache = WORK / 'regional-properties/namhae-apartment-parcels.json'
    rows = [a for a in apartments if a['kind'] == 'apartment' and a['address'].startswith('경상남도 남해군 ')]
    areas = read(ROOT/'src/namhae-regions.json')['regions']
    ri_codes = {(town['name'],ri['name']):ri['code'] for town in areas for ri in town['ris']}
    parcel_by_id = {}
    for a in rows:
        # Some REB identifiers omit the lot subnumber even though the full printed
        # parcel address includes it. Resolve that complete address against the legal-ri registry.
        lot = re.fullmatch(r'경상남도 남해군 (\S+[읍면]) (\S+리) (산\s*)?(\d+)(?:-(\d+))?',a['address'])
        if not lot:
            continue
        town,ri,mountain,main,sub = lot.groups()
        code = ri_codes.get((town,ri))
        if code and code == a['sourceLegalCode']:
            parcel_by_id[a['id']] = code+('2' if mountain else '1')+main.zfill(4)+(sub or '0').zfill(4)
    codes = sorted(set(parcel_by_id.values()))
    if not rows or not all(re.fullmatch('48840[0-9]{14}', p) for p in codes):
        raise ValueError('부동산원 원본의 남해군 아파트 필지고유번호 확인 필요')
    if refresh:
        confirmed = []
        auth = {'key': geo['read_key'](), 'domain': 'http://127.0.0.1:5189'}
        for i in range(0, len(codes), 5):
            batch = codes[i:i+5]
            tests = ''.join('<PropertyIsEqualTo><PropertyName>pnu</PropertyName><Literal>'+p+
                            '</Literal></PropertyIsEqualTo>' for p in batch)
            ogc = '<Filter xmlns="http://www.opengis.net/ogc">'+('<Or>'+tests+'</Or>' if len(batch)>1 else tests)+'</Filter>'
            raw = geo['fetch']('https://api.vworld.kr/req/wfs',{**auth,'service':'WFS','request':'GetFeature','version':'1.1.0',
                               'typename':'lp_pa_cbnd_bubun','srsname':'EPSG:4326','output':'application/json','maxfeatures':30,'filter':ogc})
            items = json.loads(raw)
            if items.get('type') != 'FeatureCollection' or len(items['features']) != items.get('numberMatched'):
                raise ValueError('연속지적도 응답 누락')
            for f in items['features']:
                pnu = f['properties']['pnu']
                if pnu not in batch:
                    raise ValueError('다른 필지 응답')
                confirmed.append({'pnu':pnu,'geometry':f['geometry']})
        if not confirmed:
            raise ValueError('연속지적도 필지 확인 실패')
        snapshot = {'date':datetime.now(KST).date().isoformat(),'requested':codes,'features':confirmed}
    else:
        snapshot = read(cache)
    if snapshot['requested'] != codes:
        raise ValueError('아파트 원천이 바뀌었습니다. --refresh-parcels로 해당 필지를 다시 대조하세요.')
    by_code = defaultdict(list)
    for f in snapshot['features']:
        by_code[f['pnu']].append(f['geometry'])
    owners = Counter(parcel_by_id.values())
    result = []
    for a in rows:
        code = parcel_by_id.get(a['id'])
        if not code or owners[code]!=1 or len(by_code[code])!=1 or not a['households'] or a['households']<=0:
            continue
        geom = shape(by_code[code][0])
        if geom.geom_type not in ('Polygon','MultiPolygon') or not geom.is_valid or geom.is_empty:
            continue
        # Keep the point inside the exact main parcel, not across the street or at a guessed gate.
        pt = geom.representative_point()
        if not geom.contains(pt) or not (127.7 < pt.x < 128.2 and 34.55 < pt.y < 35.0):
            raise ValueError('남해군 필지 내부 대표점 확인 필요')
        result.append({'id':a['id'],'coordinate':[pt.x,pt.y],'name':a['name'],'households':a['households']})
    if not result:
        raise ValueError('남해군 단지 위치·세대수가 모두 누락됨')
    if refresh:
        save(cache, snapshot)
    return result, snapshot['date'], len(rows)


def shop_points():
    points, collisions = {}, set()
    with ZipFile(WORK/'clinic-input/shops.bin') as z:
        member, = [n for n in z.namelist() if '_경남_' in n and n.endswith('.csv')]
        with io.TextIOWrapper(z.open(member),encoding='utf-8-sig',newline='') as stream:
            for r in csv.DictReader(stream):
                if r['시군구코드'] not in CITIES:
                    continue
                road = (r['도로명코드'],r['건물본번지'],r['건물부번지'] or '0')
                if road in collisions:
                    continue
                try:
                    pt = (round(float(r['경도']),6),round(float(r['위도']),6))
                except (TypeError,ValueError):
                    pt = None
                pnu,bid,addr = r['지번코드'],r['건물관리번호'],r['도로명주소']
                value = (pnu,bid,pt,addr)
                if (not re.fullmatch(r'\d{19}',pnu) or not re.fullmatch(r'\d{25}',bid) or not addr or not pt or
                        not (127.65<pt[0]<129.1 and 34.5<pt[1]<35.5) or points.setdefault(road,value)!=value):
                    points.pop(road,None)
                    collisions.add(road)
    return points


def legal_use(columns):
    main = columns[35].decode().strip()
    norm = lambda s: re.sub(r'\s+','',s).replace('１','1').replace('２','2')
    if columns[34]==b'03000' and re.fullmatch(r'제?1종근린생활시설',norm(main)):
        return main, 'first'
    if TITLE['FIRST'].search(norm(columns[36].decode())):
        return main, 'mixed'
    return main,'other'


def registered_buildings(archive, fields, facilities):
    expected = {0:'관리_건축물대장_PK',6:'도로명_대지_위치',8:'시군구_코드',17:'새주소_도로_코드',23:'주_부속_구분_코드',34:'주_용도_코드',36:'기타_용도'}
    if any(fields[i]!=name for i,name in expected.items()):
        raise ValueError('표제부 필드 순서 변경')
    points = shop_points()
    targets = defaultdict(list)
    for city, rows in facilities.items():
        for row in rows:
            match = ROAD.match(row['address'].strip())
            if match:
                targets[city,match.groups()].append(row['id'])
    candidates, medical = {}, {}
    with ZipFile(archive) as z:
        member, = z.namelist()
        with z.open(member) as stream:
            for raw in stream:
                start = raw.split(b'|',9)
                if start[8] not in (b'48250',b'48840'):
                    continue
                c = raw.rstrip(b'\r\n').split(b'|')
                if len(c)!=len(fields):
                    raise ValueError('표제부 열 수 변경')
                city = CITIES[c[8].decode()]
                address = c[6].decode().strip()
                text_key = ROAD.match(address)
                clinic_key = None
                if text_key:
                    town,road,number = text_key.groups()
                    if town is None:
                        lot = re.match(r'^경상남도 (?:김해시|남해군) (\S+[읍면])\s+',c[5].decode().strip())
                        town = lot.group(1) if lot else None
                    clinic_key = city,(town,road,number)
                key = tuple(c[i].decode() or '0' for i in (17,20,21))
                if key not in points and clinic_key not in targets:
                    continue
                above = c[19]==b'0' and c[23]==b'0'
                main,status = legal_use(c)
                name = c[7].decode().strip()
                record = {'id':'title-'+c[0].decode(),'name':name or address,'address':address,'mainUse':main,'status':status}
                if clinic_key in targets:
                    # Multiple title rows for the same address do not identify a specific building.
                    medical[clinic_key] = record if clinic_key not in medical and above and main else None
                if key in points:
                    pnu,_,pt,_ = points[key]
                    land = {b'0':b'1',b'1':b'2'}.get(c[10])
                    agrees = land and (c[8]+c[9]+land+c[11]+c[12]).decode()==pnu
                    candidate = {**record,'coordinate':pt,'city':city,'legalCode':pnu[:10]} if above and agrees and status in ('first','mixed') else None
                    candidates[key] = candidate if key not in candidates else None
    by_city = {city:{'byClinic':{},'premises':[]} for city in facilities}
    for (city,key),record in medical.items():
        if record:
            for clinic_id in targets[city,key]:
                by_city[city]['byClinic'][clinic_id]=record
    for v in candidates.values():
        if v:
            city = v['city']
            by_city[city]['premises'].append([v['id'],v['name'] if v['name']!=v['address'] else '',v['address'],*v['coordinate'],v['mainUse'],v['status'],v['legalCode']])
    return by_city


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--refresh-parcels',action='store_true')
    args = parser.parse_args()
    reb = read(ROOT/'public/data/real/apartments/48.json')
    gh = read(ROOT/'src/gimhae-catchment.json')
    playgrounds = WORK/'apartment-input/gimhae-playgrounds.csv'
    gh_items, diagnostics = HOUSING['complexes'](reb['items'], playgrounds)
    if diagnostics != gh['diagnostics'] or gh['sources']['households']['asOf']!=reb['source']['asOf']:
        raise ValueError('김해 역과 의료기관의 단지 대조 결과가 다릅니다. 김해 후보역 세대수 자료를 먼저 갱신하세요.')
    nh_items, cadastral_day, nh_total = namhae_plots(reb['items'], args.refresh_parcels)
    ledger = max((WORK/'building-use-input').glob('ledger-????-??.zip'))
    meta = read(ledger.with_suffix('.json'))
    shops = read(WORK/'clinic-input/shops.meta.json')
    shop_date = re.search(r'(\d{4})(\d\d)(\d\d)$',shops['name'])
    if not shop_date or ledger.stem[7:]!=meta['period']:
        raise ValueError('사용 기준월 확인 필요')
    facilities = {}
    outputs = {}
    for city in CITIES.values():
        clinics = read(ROOT/f'src/{city}-clinics.json')
        facilities[city] = clinics['facilities']+clinics['events']
    contexts = registered_buildings(ledger,meta['fields'],facilities)
    for city in CITIES.values():
        housing, total = (gh_items, diagnostics['cityRebApartments']) if city=='gimhae' else (nh_items,nh_total)
        sources = {'housing':gh['sources']['households'],
                   'points':gh['sources']['points'] if city=='gimhae' else {'label':'국토교통부 연속지적도형정보 · 주 필지 내부 대표점 (조회일)','asOf':cadastral_day,'url':PARCEL_URL},
                   'ledger':{'label':'국토교통부 건축물대장 표제부','asOf':meta['period'],'url':TITLE['SOURCE']},
                   'shops':{'label':'소상공인시장진흥공단 상가(상권)정보 · 건물 주소점','asOf':'-'.join(shop_date.groups()),'url':TITLE['SHOPS']}}
        rows = [[a['id'],a['name'],*a['coordinate'],a['households'],'points'] for a in sorted(housing,key=lambda a:a['id'])]
        current = contexts[city]
        if not rows or not current['byClinic'] or not current['premises']:
            raise ValueError(f'{city} 집계 실패. 배포 파일은 교체하지 않습니다.')
        out = {'sources':sources,'totalApartments':total,'items':rows,'premises':sorted(current['premises']),'byClinic':current['byClinic']}
        outputs[city] = out
        print(city,len(rows),'complexes;',len(current['byClinic']),'matched clinic registrations;',len(current['premises']),'eligible address points')
    for city,out in outputs.items():
        save(OUT/f'{city}-properties.json',out)


if __name__=='__main__':
    main()
