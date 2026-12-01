"""Match active title registers to a single official shop address point near each candidate."""
import csv
import io
import json
import math
import re
from collections import defaultdict
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT/'work/building-use-input'
OUT = ROOT/'src/opening-guide/building-use-data'
FIRST = re.compile(r'(?:제?1종|제?1[,·ㆍ및]제?2종|제?1종[,·ㆍ및]제?2종)근린생활시설')
SOURCE = 'https://www.data.go.kr/data/15044720/fileData.do'
SHOPS = 'https://www.data.go.kr/data/15083033/fileData.do'
MAX_RADIUS = 1500


def haversine(a, b):
    lon1,lat1,lon2,lat2=map(math.radians,(*a,*b))
    h=math.sin((lat2-lat1)/2)**2 + math.cos(lat1)*math.cos(lat2)*math.sin((lon2-lon1)/2)**2
    return 12742017.6*math.asin(math.sqrt(min(1,h)))


def shop_points(sites):
    # One road address must identify one building-management number, parcel and point.
    indexes=defaultdict(list)
    for site in sites:
        x,y=site['coordinate']
        angle=MAX_RADIUS/6371008.8
        dy=math.degrees(angle)
        dx=math.degrees(math.asin(math.sin(angle)/math.cos(math.radians(y))))
        for i in range(int((x-dx)*100),int((x+dx)*100)+1):
            for j in range(int((y-dy)*100),int((y+dy)*100)+1):
                indexes[i,j].append(site)
    points={}
    conflicts=set()
    with ZipFile(ROOT/'work/clinic-input/shops.bin') as archive:
        for area in ('서울','경기'):
            member,=(n for n in archive.namelist() if f'_{area}_' in n and n.endswith('.csv'))
            with io.TextIOWrapper(archive.open(member),encoding='utf-8-sig',newline='') as stream:
                for row in csv.DictReader(stream):
                    try: p=tuple(round(float(row[f]),6) for f in ('경도','위도'))
                    except (ValueError,TypeError): continue
                    candidates=indexes.get((int(p[0]*100),int(p[1]*100)),())
                    if not candidates or not any(haversine(p,s['coordinate'])<=MAX_RADIUS for s in candidates): continue
                    road=row['도로명코드'],row['건물본번지'],row['건물부번지'] or '0'
                    if road in conflicts: continue
                    entry=(row['지번코드'],row['건물관리번호'],p,row['도로명주소'])
                    if not re.fullmatch(r'\d{19}',entry[0]) or not re.fullmatch(r'\d{25}',entry[1]) or not entry[3]: continue
                    if points.setdefault(road,entry)!=entry:
                        conflicts.add(road)
                        del points[road]
        # A record outside the search circle can still claim the same road address.
        # Check the complete source for every retained key before assigning any point.
        for area in ('서울','경기'):
            member,=(n for n in archive.namelist() if f'_{area}_' in n and n.endswith('.csv'))
            with io.TextIOWrapper(archive.open(member),encoding='utf-8-sig',newline='') as stream:
                for row in csv.DictReader(stream):
                    road=row['도로명코드'],row['건물본번지'],row['건물부번지'] or '0'
                    if road not in points: continue
                    try: coord=tuple(round(float(row[f]),6) for f in ('경도','위도'))
                    except (TypeError,ValueError): coord=None
                    if (row['지번코드'],row['건물관리번호'],coord,row['도로명주소'])!=points[road]:
                        del points[road]
    return points


def build():
    archive=sorted(CACHE.glob('ledger-*.zip'))[-1]
    monthly=json.loads(archive.with_suffix('.json').read_text('utf-8'))
    fields=monthly['fields']
    expected={'관리_건축물대장_PK':0,'시군구_코드':8,'대지_구분_코드':10,'새주소_도로_코드':17,
              '새주소_지상지하_코드':19,'새주소_본_번':20,'주_부속_구분_코드':23,'주_용도_코드':34,'기타_용도':36}
    if any(fields.index(name)!=index for name,index in expected.items()): raise ValueError('표제부 열 순서 변경')
    guide=json.loads((ROOT/'src/opening-guide-data.json').read_bytes())
    sites=guide['sites']+guide['comparisonSites']
    points=shop_points(sites)
    matches={}
    conflicts=set()
    with ZipFile(archive) as z:
        member,=z.namelist()
        with z.open(member) as stream:
            for raw in stream:
                cols=raw.rstrip(b'\r\n').split(b'|')
                if len(cols)!=len(fields): raise ValueError('표제부 행 형식 변경')
                if cols[8][:2] not in (b'11',b'41'): continue
                road=tuple((cols[i].decode() or '0') for i in (17,20,21))
                if road not in points or road in conflicts: continue
                if road in matches:
                    del matches[road]
                    conflicts.add(road)
                    continue
                matches[road]=None
                pnu,bldg_id,coord,address=points[road]
                land={b'0':b'1',b'1':b'2'}.get(cols[10])
                if not land or b''.join((cols[8],cols[9],land,cols[11],cols[12])).decode()!=pnu: continue
                if cols[23]!=b'0' or cols[19]!=b'0': continue
                main=cols[35].decode().strip()
                norm=lambda text:re.sub(r'\s+','',text).replace('１','1').replace('２','2')
                if re.fullmatch(r'제?1종근린생활시설',norm(main)) and cols[34]==b'03000': status='first'
                elif FIRST.search(norm(cols[36].decode())): status='mixed'
                else: continue
                name=cols[7].decode().strip()
                matches[road]={'id':'title-'+cols[0].decode(),'name':name or address.split(' ',2)[-1],'address':address,
                               'coordinate':list(coord),'mainUse':main or '주용도 미기재','status':status}
    rows=[v for v in matches.values() if v]
    print(len(points),'address keys;',len(rows),'confirmed buildings',flush=True)
    if not rows: raise ValueError('일치한 제1종 건물이 없습니다. 기존 자료를 보존합니다.')
    shopmeta=json.loads((ROOT/'work/clinic-input/shops.meta.json').read_bytes())
    shopdate=re.search(r'(\d{4})(\d\d)(\d\d)$',shopmeta['name'])
    OUT.mkdir(exist_ok=True)
    for site in sites:
        result=[]
        for row in rows:
            d=haversine(row['coordinate'],site['coordinate'])
            if d<=MAX_RADIUS: result.append({**row,'meters':round(d,3)})
        result.sort(key=lambda r:(r['meters'],r['id']))
        obj={'siteId':site['id'],'asOf':monthly['period'],'sourceUrl':SOURCE,'coordinateSource':SHOPS,
             'coordinateDate':'-'.join(shopdate.groups()),'items':result}
        with NamedTemporaryFile(dir=OUT,mode='w',encoding='utf-8',newline='\n',delete=False) as f:
            json.dump(obj,f,ensure_ascii=False,separators=(',',':')); f.write('\n')
        Path(f.name).replace(OUT/(site['id']+'.json'))
        print(site['name'],len(result),sum(r['meters']<=500 for r in result))


if __name__=='__main__':
    build()
