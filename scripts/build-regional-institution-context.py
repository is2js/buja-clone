"""Publish regional comparison statistics for the Gimhae and Namhae facility cards."""
import argparse
import calendar
import csv
import hashlib
import io
import json
import re
import runpy
import sys
from collections import defaultdict
from datetime import date
from pathlib import Path
from urllib import parse, request
from xml.etree import ElementTree
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / 'work/regional-institution-input'
GEODIR = ROOT / 'work/geo-deps'
sys.path.insert(0, str(GEODIR))
from shapely.geometry import Point, shape
from shapely.prepared import prep

download = runpy.run_path(str(ROOT / 'scripts/clinic-core-download.py'))
save = runpy.run_path(str(ROOT / 'scripts/build-clinic-staffing.py'))['save']
distance = runpy.run_path(str(ROOT / 'scripts/check-opening-clinic-rosters.py'))['dist']
KOSIS = 'https://kosis.kr'
TABLES = ('DT_3KB9001', 'DT_2KB9001')  # KSIC 11th and 10th revision respectively
MOIS = 'https://www.mois.go.kr/frt/bbs/type010/commonSelectBoardArticle.do?bbsId=BBSMSTR_000000000008&nttId=130601'
MOIS_FILE = 'https://www.mois.go.kr/cmm/fms/FileDown.do?atchFileId=FILE_00150118haRPwzN&fileSn=2'
BOUNDARY = GEODIR / 'admin-geo-input/HangJeongDong_ver20261001.geojson'
BOUNDARY_SHA = '843ece3a0b3429742cd4a1b699cc13987a88b5e5401f382e7fdaaa194ea5e605'


def fetch_kosis():
    files = {}
    for table in TABLES:
        page = KOSIS + '/statisticsList/mass/mass_list.jsp?' + parse.urlencode({'org_id':'101','tbl_id':table})
        with request.urlopen(page, timeout=35) as response:
            html = response.read().decode()
        for no, name, year in re.findall(r'name="file_data_\d+" value="(\d+)/(101_'+table+r'_Y_(\d{4}))"', html):
            files.setdefault(int(year), (table, page, no, name))
    years = sorted(files, reverse=True)[:2]
    if len(years)!=2 or years[0]-years[1] != 1:
        raise ValueError('연속된 두 연도의 KOSIS 통계표 필요')
    for year in years:
        table,page,no,name = files[year]
        form = dict(org_id='101', tbl_id=table, file_type='ONE', file_no=no, filename=name, down_cnt='1',
                    use_no='0', vw_cd='MT_ZTITLE', lang_mode='ko')
        def post(path):
            req = request.Request(KOSIS + path, parse.urlencode(form).encode(), {'Referer':page})
            with request.urlopen(req, timeout=45) as response:
                return response.read()
        ticket = re.search(rb"setDownNo\('(\d+)'\)", post('/statisticsList/mass/mass_down_seq.jsp'))
        if not ticket:
            raise ValueError('통계포털 공개 다운로드 회차 확인 필요')
        form['use_no'] = ticket[1].decode()
        raw = post('/file_mass/file_down.jsp')
        with ZipFile(io.BytesIO(raw)) as archive:
            if archive.namelist()!=[name+'.csv']:
                raise ValueError('KOSIS ZIP 표 구성 변경')
        (CACHE / (name+'.bin')).write_bytes(raw)


def csv_text(blob):
    try:
        return blob.decode('utf-8-sig')
    except UnicodeDecodeError:
        return blob.decode('cp949')


def sales():
    result = {}
    codes = {'86203':('koreanClinic','한의원'), '86201':('clinic','일반의원')}
    for file in sorted(CACHE.glob('101_DT_*_Y_*.bin')):
        matches = re.fullmatch(r'101_(DT_[23]KB9001)_Y_(\d{4})', file.stem)
        if not matches or matches[1] not in TABLES:
            continue
        table, year = matches.groups()
        with ZipFile(file) as archive:
            raw = csv_text(archive.read(file.stem+'.csv')).splitlines()
        header = next(i for i,line in enumerate(raw) if '매출액 (백만원)' in line and '사업체수 (개)' in line)
        values = {}
        for row in csv.DictReader(raw[header:]):
            code = row['C산업별'].strip("'")
            if row['시도별']!='경상남도' or code not in codes:
                continue
            kind,label = codes[code]
            if row['시점']!=year or row['산업별'].strip().replace(' ','')!=label or kind in values:
                raise ValueError('업종·시점·코드 충돌')
            count = float(row['사업체수 (개)'])
            millions = float(row['매출액 (백만원)'])
            if not count.is_integer() or count<=0 or not millions.is_integer() or millions<0:
                raise ValueError('업종별 월평균 매출 환산 단위 확인 필요')
            values[kind] = {'businesses':int(count), 'salesMillionWon':int(millions)}
        if set(values)!={'koreanClinic','clinic'}:
            raise ValueError('양쪽 의료업종이 모두 있는 통계표 필요')
        result[year] = {'url':KOSIS+'/statHtml/statHtml.do?orgId=101&tblId='+table,'kinds':values}
    years = sorted(result, reverse=True)[:2]
    if len(years)!=2 or int(years[0])-int(years[1])!=1:
        raise ValueError('2개 연도의 매출 원본을 먼저 받으세요')
    return {y:result[y] for y in years}


def positions(region):
    data = json.loads((ROOT/('src/'+region+'-clinics.json')).read_bytes())
    return {tuple(row['coordinate']) for row in data['facilities']+data['events'] if row.get('coordinate')}


def coord_key(coord):
    return ','.join(str(v).removesuffix('.0') for v in coord)


def gimhae_flow():
    source = CACHE / 'gimhae-flow.bin'
    raw = list(csv.DictReader(io.StringIO(csv_text(source.read_bytes()))))
    dates = {}
    for row in raw:
        if row['시군구_코드'] != '48250':
            raise ValueError('김해시 관할 외 원본')
        day = date(*(int(row['기준_'+unit]) for unit in ('년','월','일')))
        key = day, row['행정동_코드']
        if key in dates:
            raise ValueError('일별·행정동 중복')
        dates[key] = (row['행정동_명'], float(row['방문인구']))
    last = max(day for day,_ in dates)
    groups = defaultdict(list)
    for (day,code), (name,count) in dates.items():
        if day.replace(day=1) == last.replace(day=1):
            groups[code,name].append(count)
    days = calendar.monthrange(last.year,last.month)[1]
    if len(groups)!=19 or any(len(values)!=days or min(values)<0 for values in groups.values()):
        raise ValueError('같은 달 19개 행정동 전일 관측 필요')
    areas = {code:{'name':name,'dailyVisitors':round(sum(v)/len(v))} for (code,name),v in groups.items()}
    blob = BOUNDARY.read_bytes()
    if hashlib.sha256(blob).hexdigest()!=BOUNDARY_SHA:
        raise ValueError('새 행정경계를 확인한 후 해시를 변경하세요')
    shapes = [(p['properties']['adm_cd2'],p['properties']['adm_nm'].split()[-1],prep(shape(p['geometry'])))
              for p in json.loads(blob)['features'] if p['properties']['sgg']=='48250']
    by_point = {}
    for coord in sorted(positions('gimhae')):
        point = Point(coord)
        codes = [c for c,name,polygon in shapes if c in areas and areas[c]['name']==name and polygon.contains(point)]
        if len(codes)==1:
            by_point[coord_key(coord)] = codes[0]
    return {'month':last.strftime('%Y-%m'),'days':days,'areas':areas,'byPoint':by_point,
            'boundaryDate':'2026-10-01',
            'url':'https://www.data.go.kr/data/15109694/fileData.do',
            'boundaryUrl':'https://github.com/vuski/admdongkor/blob/3bc00489b76696db864bdbea4b19985cdfa8b403/LICENSE-DATA'}


def namhae_flow():
    with ZipFile(CACHE/'living-2026q2.hwpx') as archive:
        doc = ElementTree.fromstring(archive.read('Contents/section2.xml'))
    result = {}
    period = None
    for para in doc:
        header = ''.join(node.text or '' for node in para.findall('./{*}run/{*}t')).replace(' ','')
        match = re.search(r"시군구별생활인구현황\('(\d{2})\.(\d{1,2})월기준\)",header)
        if match:
            period = '20'+match[1]+'-'+match[2].zfill(2)
        for table in para.findall('.//{*}tbl'):
            rows = [[''.join(cell.itertext()).replace(' ','') for cell in row.findall('./{*}tc')]
                    for row in table.findall('./{*}tr')]
            for i,row in enumerate(rows):
                if row[:2] == ['경남남해군','계'] and rows[i+2][0]=='체류인구':
                    if not period or period in result:
                        raise ValueError('남해군 시군구 월별 자료의 중복·결측')
                    result[period] = int(rows[i+2][1].replace(',',''))
    if sorted(result)!=['2026-04','2026-05','2026-06']:
        raise ValueError('남해군 분기·월별 표의 기준일 변경 확인 필요')
    return {'url':MOIS,'months':result}


def namhae_stops():
    rows = list(csv.DictReader(io.StringIO(csv_text((ROOT/'work/clinic-context-input/bus').read_bytes()))))
    stops = [(row['정류장명'],row['정보수집일'],(float(row['경도']),float(row['위도'])))
             for row in rows if row['도시명']=='경상남도 남해군']
    if not stops or any(not name or not (126<x<129 and 34<y<36) for name,_,(x,y) in stops):
        raise ValueError('남해군 버스 정류장 위치 재확인 필요')
    near = {}
    for coord in sorted(positions('namhae')):
        meters,name,point = min((distance(coord,point),name,point) for name,_,point in stops)
        near[coord_key(coord)] = {'name':name,'meters':round(meters),'coordinate':point}
    days = {date.fromisoformat(day).isoformat() for _,day,_ in stops}
    if len(days)!=1:
        raise ValueError('남해군 정류장 수집 날짜 변경')
    return {'url':'https://www.data.go.kr/data/15067528/fileData.do','asOf':days.pop(),'count':len(stops),'byPoint':near}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--refresh',action='store_true')
    if parser.parse_args().refresh:
        CACHE.mkdir(parents=True,exist_ok=True)
        fetch_kosis()
        download['SOURCES']['gimhae-flow']='15109694'
        download['download']('gimhae-flow', CACHE)
        with request.urlopen(MOIS_FILE,timeout=120) as response:
            (CACHE/'living-2026q2.hwpx').write_bytes(response.read())
    result = {'provinceSales':sales(),'gimhaeFlow':gimhae_flow(),'namhaeFlow':namhae_flow(),'namhaeStops':namhae_stops()}
    save(ROOT/'src/regional-guide/institution-data.json',result)
    print('KOSIS',sorted(result['provinceSales']), '김해 행정동',len(result['gimhaeFlow']['areas']),
          '남해', result['namhaeFlow']['months'],'남해 정류장',result['namhaeStops']['count'])
