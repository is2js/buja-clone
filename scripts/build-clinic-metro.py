"""Build station markers and service diagrams from KRIC's two public XLSX snapshots."""
import argparse
from collections import defaultdict
import csv
from datetime import date, timedelta
import hashlib
import json
import math
from pathlib import Path
import re
from uuid import uuid4
import xml.etree.ElementTree as ET
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
# Names on public-facing maps. The source workbooks sometimes use infrastructure names.
LINES = {
    'seoul-1': ('1호선','#0052A4','1호선|경부선|경인선|경원선|장항선|수도권 광역철도 1호선'),
    'seoul-2': ('2호선','#008447','2호선|수도권 도시철도 2호선'),
    'seoul-3': ('3호선','#EF7C1C','3호선|일산선|수도권 광역철도 3호선'),
    'seoul-4': ('4호선','#00A4E3','4호선|안산과천선|안산·과천선|진접선|수도권 광역철도 4호선'),
    'seoul-5': ('5호선','#996CAC','5호선|수도권 도시철도 5호선'),
    'seoul-6': ('6호선','#CD7C2F','6호선|수도권 도시철도 6호선'),
    'seoul-7': ('7호선','#747F00','7호선|도시철도 7호선|수도권 도시철도 7호선'),
    'seoul-8': ('8호선','#E6186C','8호선|수도권 광역철도 8호선|수도권 도시철도 8호선|수도권 전철 8호선'),
    'seoul-9': ('9호선','#B49B62','서울 도시철도 9호선|수도권 도시철도 9호선'),
    'suin-bundang': ('수인분당선','#EBA900','분당선|수인선'),
    'shinbundang': ('신분당선','#D4003B','신분당선'),
    'gyeonggang': ('경강선','#145DA8','경강선'),
    'gyeongui-jungang': ('경의중앙선','#4BAE97','경의중앙선|경의·중앙선'),
    'gyeongchun': ('경춘선','#148F82','경춘선'),
    'arex': ('공항철도','#0090D2','인천국제공항선'),
    'seohae': ('서해선','#80A566','서해선'),
    'sillim': ('신림선','#6789CA','수도권 경량도시철도 신림선'),
    'ui': ('우이신설선','#9DAE32','우이신설선|수도권 경량도시철도 우이신설선'),
    'everline': ('에버라인','#4C9862','에버라인|수도권 경량도시철도 에버라인'),
    'uijeongbu': ('의정부경전철','#F0A023','의정부'),
    'gimpo': ('김포골드라인','#AD8700','김포도시철도'),
    'incheon-1': ('인천1호선','#749ABC','인천지하철 1호선'),
    'incheon-2': ('인천2호선','#E58A1F','인천지하철 2호선')
}
SOURCE_LINE = {alias: key for key, (_, _, aliases) in LINES.items() for alias in aliases.split('|')}

# KRIC lists some operators, branches, loops and shared tracks consecutively.
# These station sequences resolve those cases against the public Seoul metropolitan map.
# Other routes use the workbook's explicit 정거장구성 order; never sort stations by ID or proximity.
CORRIDORS = {
 'seoul-1': ['연천 전곡 청산 소요산 동두천 보산 동두천중앙 지행 덕정 덕계 양주 녹양 가능 의정부 회룡 망월사 도봉산 도봉 방학 창동 녹천 월계 광운대 석계 신이문 외대앞 회기 청량리 제기동 신설동 동묘앞 동대문 종로5가 종로3가 종각 시청 서울역 남영 용산 노량진 대방 신길 영등포 신도림 구로 가산디지털단지 독산 금천구청 석수 관악 안양 명학 금정 군포 당정 의왕 성균관대 화서 수원 세류 병점 세마 오산대 오산 진위 송탄 서정리 평택지제 평택 성환 직산 두정 천안 봉명 쌍용 아산 탕정 배방 온양온천 신창',
             '구로 구일 개봉 오류동 온수 역곡 소사 부천 중동 송내 부개 부평 백운 동암 간석 주안 도화 제물포 도원 동인천 인천','금천구청 광명','병점 서동탄'],
 'seoul-2': ['시청 을지로입구 을지로3가 을지로4가 동대문역사문화공원 신당 상왕십리 왕십리 한양대 뚝섬 성수 건대입구 구의 강변 잠실나루 잠실 잠실새내 종합운동장 삼성 선릉 역삼 강남 교대 서초 방배 사당 낙성대 서울대입구 봉천 신림 신대방 구로디지털단지 대림 신도림 문래 영등포구청 당산 합정 홍대입구 신촌 이대 아현 충정로 시청','성수 용답 신답 용두 신설동','신도림 도림천 양천구청 신정네거리 까치산'],
 'seoul-5': ['방화 개화산 김포공항 송정 마곡 발산 우장산 화곡 까치산 신정 목동 오목교 양평 영등포구청 영등포시장 신길 여의도 여의나루 마포 공덕 애오개 충정로 서대문 광화문 종로3가 을지로4가 동대문역사문화공원 청구 신금호 행당 왕십리 마장 답십리 장한평 군자 아차산 광나루 천호 강동 길동 굽은다리 명일 고덕 상일동 강일 미사 하남풍산 하남시청 하남검단산','강동 둔촌동 올림픽공원 방이 오금 개롱 거여 마천'],
 'seoul-6': ['응암 역촌 불광 독바위 연신내 구산 응암 새절 증산 디지털미디어시티 월드컵경기장 마포구청 망원 합정 상수 광흥창 대흥 공덕 효창공원앞 삼각지 녹사평 이태원 한강진 버티고개 약수 청구 신당 동묘앞 창신 보문 안암 고려대 월곡 상월곡 돌곶이 석계 태릉입구 화랑대 봉화산 신내'],
 'suin-bundang': ['청량리 왕십리 서울숲 압구정로데오 강남구청 선정릉 선릉 한티 도곡 구룡 개포동 대모산입구 수서 복정 가천대 태평 모란 야탑 이매 서현 수내 정자 미금 오리 죽전 보정 구성 신갈 기흥 상갈 청명 영통 망포 매탄권선 수원시청 매교 수원 고색 오목천 어천 야목 사리 한대앞 중앙 고잔 초지 안산 능길 정왕 오이도 달월 월곶 소래포구 인천논현 호구포 남동인더스파크 원인재 연수 송도 인하대 숭의 신포 인천'],
 'gyeongui-jungang': ['임진강 운천 문산 파주 월롱 금촌 금릉 운정 야당 탄현 일산 풍산 백마 곡산 대곡 능곡 행신 강매 한국항공대 수색 디지털미디어시티 가좌 홍대입구 서강대 공덕 효창공원앞 용산 이촌 서빙고 한남 옥수 응봉 왕십리 청량리 회기 중랑 상봉 망우 양원 구리 도농 양정 덕소 도심 팔당 운길산 양수 신원 국수 아신 오빈 양평 원덕 용문 지평','가좌 신촌 서울역'],
 'gyeongchun':['청량리 회기 중랑 상봉 망우 신내 갈매 별내 퇴계원 사릉 금곡 평내호평 천마산 마석 대성리 청평 상천 가평 굴봉산 백양리 강촌 김유정 남춘천 춘천','광운대 상봉'],
 'seohae':['일산 풍산 백마 곡산 대곡 능곡 김포공항 원종 부천종합운동장 소사 소새울 시흥대야 신천 신현 시흥시청 시흥능곡 달미 선부 초지 시우 원시']
}
CONNECT = {
 'seoul-4':['별내별가람 불암산','남태령 선바위'],
 'seoul-7':['온수 까치울'],
 'seoul-8':['다산 동구릉 구리 장자호수공원 암사역사공원'],
 'seoul-9':['신논현 언주 선정릉 삼성중앙 봉은사 종합운동장 삼전 석촌고분 석촌 송파나루 한성백제 올림픽공원 둔촌오륜 중앙보훈병원'],
 'incheon-1':['검단호수공원 신검단중앙 아라 계양']
}
ALIASES = {'서울':'서울역','총신대입구':'이수','신길온천':'능길','당고개':'불암산','뚝섬유원지':'자양','디엠시':'디지털미디어시티','송도달비축제공원':'송도달빛축제공원','공항화물청사':'공항화물청사'}
BRANCH_GYEONGWON = set('용산 이촌 서빙고 한남 옥수 응봉 왕십리'.split())


def sheet(path):
    with ZipFile(path) as z:
        strings=[''.join(t.itertext()) for t in ET.fromstring(z.read('xl/sharedStrings.xml'))]
        xml=ET.fromstring(z.read('xl/worksheets/sheet1.xml'))
    head={}
    for row in xml.findall('.//{*}row'):
        values={}
        for c in row.findall('{*}c'):
            value=c.findtext('{*}v')
            if value is None: continue
            key=re.sub(r'\d+','',c.get('r'))
            values[key]=strings[int(value)] if c.get('t')=='s' else value
        if not head:
            head=values
        else:
            yield {head[k]:v for k,v in values.items() if k in head}


def clean(name):
    # Strip station suffixes and operator-specific parenthetical descriptions.
    name=re.sub(r'\([^)]*\)','',name).strip().strip('"').replace(' ','')
    if name.endswith('역') and name!='서울역': name=name[:-1]
    return ALIASES.get(name,name)


def metres(a,b):
    lat=math.radians((a[1]+b[1])/2)
    return math.hypot((a[0]-b[0])*math.cos(lat),a[1]-b[1])*111200


def source_date(value):
    if value and value.isdigit() and 35000<int(value)<70000:
        return (date(1899,12,30)+timedelta(days=int(value))).isoformat()
    return value if value and re.fullmatch(r'20\d\d-\d\d-\d\d',value) else None


def checked_seoul_locations(path):
    # The original KRIC entry for Yangwon is in Bonghwa. Its Ichon line 4
    # point is about 1 km from the same-identity TAIMS and transfer records.
    fixes={('1204','양원','중앙선'),('0430','이촌','4호선')}
    found={}
    with path.open(encoding='utf-8-sig',newline='') as f:
        for r in csv.DictReader(f):
            key=(r['외구간_역_수'],clean(r['역한글명칭']),r['호선명칭'])
            if key in fixes:
                if key in found:raise ValueError('중복된 서울시 역사 식별자')
                found[key]=[float(r['환승역X좌표']),float(r['환승역Y좌표'])]
    if found.keys()!=fixes:raise ValueError('서울시 검증 역사 누락')
    return {(code,name):xy for (code,name,line),xy in found.items()}


def diagram(station_file, order_file, seoul_file, checked):
    grouped=defaultdict(list)
    reviewed=checked_seoul_locations(seoul_file)
    dates={'coordinates':set(),'order':set()}
    for r in sheet(station_file):
        raw=' '.join(r['노선명'].split())
        line=SOURCE_LINE.get(raw)
        name=clean(r['역사명'])
        if not line or not name: continue
        try: xy=[round(float(r[k]),6) for k in ('역경도','역위도')]
        except (ValueError,TypeError,KeyError): continue
        checked_xy=reviewed.get((r['역번호'],name))
        if checked_xy and metres(xy,checked_xy)>500: xy=checked_xy
        if not (126.2<xy[0]<128.1 and 36.65<xy[1]<38.25):continue
        stamp=source_date(r.get('데이터기준일자'))
        if stamp:dates['coordinates'].add(stamp)
        services={line}
        if raw=='경원선' and name in BRANCH_GYEONGWON: services={'gyeongui-jungang'}
        if raw=='경의중앙선' and name=='광운대': continue  # occasional Gyeongchun spur; no Gyeongui-Jungang service
        if raw=='경의중앙선' and name=='청량리': services.update(['suin-bundang','gyeongchun'])
        if raw=='경의중앙선' and name=='회기': services.add('gyeongchun')
        if raw=='경부선' and name=='용산': services.add('gyeongui-jungang')
        if raw=='5호선' and name=='까치산': services.add('seoul-2')
        for group in grouped[name]:
            if all(metres(p,xy)<=450 for p in group['points']): break
        else:
            group={'points':[], 'lines':set()};grouped[name].append(group)
        group['points'].append(xy);group['lines'].update(services)
    stations=[]
    by_key=defaultdict(list)
    for name,groups in sorted(grouped.items()):
        for group in groups:
            coords=sorted(group['points'])
            point=min(coords,key=lambda p:sum(metres(p,q) for q in coords))
            lines=[{'id':k,'name':LINES[k][0],'color':LINES[k][1]} for k in LINES if k in group['lines']]
            uid='s-'+hashlib.sha256((name+'|'+lines[0]['id']).encode()).hexdigest()[:14]
            station={'id':uid,'name':name,'coordinate':point,'lines':lines}
            for line in lines: by_key[line['id'],name].append(station)
            stations.append(station)
    if len({s['id'] for s in stations})!=len(stations):raise ValueError('Conflicting station identity')
    routes=defaultdict(list)
    for r in sheet(order_file):
        line=SOURCE_LINE.get(' '.join(r.get('노선명','').split()))
        if not line:continue
        stamp=source_date(r.get('데이터기준일자'))
        if stamp:dates['order'].add(stamp)
        if line in CORRIDORS:continue
        path=[]
        # Parse separator followed by another station number; keep commas in station descriptions.
        for term in re.split(r'[,＋+]\s*(?=[A-Za-z0-9]+[- ])',r['정거장구성'].strip(' "')):
            match=re.match(r'[A-Za-z0-9]+[- ]+(.+)',term.strip())
            path.append(clean(match[1]) if match else None)
        if line=='seoul-4' and '범계' in path and path[path.index('범계')+1:path.index('범계')+2]==['산본']:
            path.insert(path.index('범계')+1,'금정')
        routes[line].append(path)
    for line,lists in CORRIDORS.items():routes[line]=[p.split() for p in lists]
    for line,lists in CONNECT.items():routes[line].extend(p.split() for p in lists)
    segments=[]
    seen=set()
    for line,paths in routes.items():
        def finish(run):
            if len(run)>1:segments.append({'lineId':line,'name':LINES[line][0],'color':LINES[line][1],
                                           'coordinates':[s['coordinate'] for s in run]})
        for path in paths:
            run=[]
            for name in path:
                hits=by_key[line,name]
                if len(hits)!=1:
                    finish(run);run=[];continue
                s=hits[0]
                if run:
                    a=run[-1]
                    if a==s:continue
                    edge=(line,*sorted([a['id'],s['id']]))
                    if edge in seen or metres(a['coordinate'],s['coordinate'])>25000:
                        finish(run);run=[s];continue
                    seen.add(edge)
                run.append(s)
            finish(run)
    source={'label':'국가철도공단 전국도시철도역사·노선정보, 서울특별시 지하철역 좌표정보·수도권 노선도',
            'url':'https://www.data.go.kr/data/15013205/standard.do','orderUrl':'https://www.data.go.kr/data/15013203/standard.do',
            'mapUrl':'https://english.seoul.go.kr/wp-content/uploads/2025/09/route-map.pdf',
            'coordinateReviewUrl':'https://www.data.go.kr/data/15171250/fileData.do',
            'checkedAt':checked,'license':'국가철도공단 표준데이터 이용허락범위 제한 없음 · 서울특별시 역 좌표 공공누리 제1유형',
            'coordinateDates':[min(dates['coordinates']),max(dates['coordinates'])],
            'orderDates':[min(dates['order']),max(dates['order'])]}
    if len(stations)<500 or not segments:raise ValueError('Unexpected railway coverage')
    return {'version':1,'schematic':True,'stations':stations,'segments':segments,'source':source}


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--stations',type=Path,default=ROOT/'work/clinic-context-input/metro.xlsx')
    parser.add_argument('--lines',type=Path,default=ROOT/'work/clinic-context-input/rail-lines.xlsx')
    parser.add_argument('--seoul',type=Path,default=ROOT/'work/clinic-context-input/seoul-station-coordinates.csv')
    parser.add_argument('--checked-at',type=date.fromisoformat,required=True)
    parser.add_argument('--output',type=Path,default=ROOT/'public/data/clinic-metro.json')
    args=parser.parse_args()
    data=diagram(args.stations,args.lines,args.seoul,args.checked_at.isoformat())
    stage=args.output.with_name('.metro-'+uuid4().hex+'.tmp')
    try:
        stage.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':'),allow_nan=False)+'\n',encoding='utf8')
        stage.replace(args.output)
    finally:stage.unlink(missing_ok=True)
    print(len(data['stations']),'stations',len(data['segments']),'segments')
