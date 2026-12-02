"""Prepare the small registered brokerage directory used by the opening guide."""
import argparse
import csv
import hashlib
import io
import json
import math
import re
import runpy
import tempfile
from collections import Counter
from datetime import date
from pathlib import Path
from urllib.parse import urljoin

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT/'work/guide-broker-input'
SEOUL = 'https://data.seoul.go.kr/dataList/OA-23037/S/1/datasetView.do'
PORTAL = 'https://www.data.go.kr'
STANDARD = PORTAL+'/data/15107745/standard.do'
CITIES = {'yongin':'용인시','seongnam':'성남시','suwon':'수원시'}
YONGIN_OPEN='https://www.yongin.go.kr/user/bbs/BD_selectBbs.do?q_bbsCode=1001&q_bbscttSn=20230817163739889&q_clCode=1'
YONGIN_RECENT='https://youth.yongin.go.kr/web/main/youthPolicy/view?bizId=A2026021000000000000055001'


def read_csv(blob):
    try:
        content = blob.decode('utf-8-sig')
    except UnicodeDecodeError:
        content = blob.decode('cp949')
    return list(csv.DictReader(io.StringIO(content)))


def fetch_city(session, city, province='경기도'):
    from bs4 import BeautifulSoup
    # The national preview is capped. Download each custodian's registered full file.
    params = {'publicDataPk':'15107745','searchKeyword2':city,'pageIndex':1}
    listing = session.get(PORTAL+'/tcs/dss/stdFileList.do', params=params, timeout=25)
    listing.raise_for_status()
    options = BeautifulSoup(listing.content,'html.parser').find_all('a',class_='openFileDetailPopup')
    office, = [a for a in options if f'{province}_{city}_공인중개사사무소' in a.get_text(strip=True)]
    pk = office['data-public-pk']
    detail = session.post(PORTAL+'/tcs/dss/selectDpkDetailInfo.do', data={'publicDataDetailPk':pk}, timeout=25)
    detail.raise_for_status()
    if '이용허락범위 제한 없음' not in BeautifulSoup(detail.content,'html.parser').get_text(' ',strip=True):
        raise ValueError(f'{city} 이용 조건을 재확인하세요')
    grant = re.search(r"fn_fileDataDown\('15107745',\s*'([^']+)',\s*'([^']+)',\s*'(\d+)'", detail.text)
    if not grant or grant[1] != pk:
        raise ValueError(f'{city} CSV 다운로드 항목 없음')
    token = {'atchFileId':grant[2],'fileDetailSn':grant[3]}
    meta = session.get(PORTAL+'/tcs/dss/selectFileDataDownload.do', params={**token,
                       'publicDataDetailPk':pk,'publicDataPk':'15107745','publicDataTyCode':'PR0051'},timeout=25)
    meta.raise_for_status()
    if not meta.json().get('status'):
        raise ValueError(f'{city} 파일 미확인')
    token = {k:meta.json()[k] for k in token}
    check = session.post(PORTAL+'/cmm/cmm/check-limit.json',data=token,timeout=25)
    check.raise_for_status()
    if check.json().get('needCaptcha'):
        raise ValueError('포털의 다운로드 화면에서 확인이 필요합니다')
    response = session.get(PORTAL+'/cmm/cmm/fileDownload.do',params={**token,'dataNm':'broker'},timeout=60)
    response.raise_for_status()
    rows = read_csv(response.content)
    if not rows or '중개사무소명' not in rows[0]:
        raise ValueError(f'{city} CSV 응답 누락')
    return response.content


def fetch_yongin_contacts(session,cache):
    from bs4 import BeautifulSoup
    for key,url in [('open',YONGIN_OPEN),('current',YONGIN_RECENT)]:
        page=session.get(url,timeout=35)
        page.raise_for_status()
        doc=BeautifulSoup(page.content,'html.parser')
        if key=='open' and not doc.select_one('img[alt*="제1유형"]'):
            raise ValueError('용인시 공개 연락처 이용조건 재확인 필요')
        link,=[a for a in doc.select('a[href]') if '중개사무소 목록' in a.get_text(strip=True) and '.xlsx' in a.get_text(strip=True)]
        file=session.get(urljoin(url,link['href']),timeout=35)
        file.raise_for_status()
        if not file.content.startswith(b'PK'):
            raise ValueError('용인시 중개사무소 XLSX 다운로드 실패')
        (cache/('yongin-'+key+'.xlsx')).write_bytes(file.content)
        if key=='current':
            stamp=re.search(r'(\d{2})\.\s*(\d{1,2})\.\s*(\d{1,2})\.',link.get_text(strip=True))
            noted=date(2000+int(stamp[1]),int(stamp[2]),int(stamp[3]))
            (cache/'yongin-phone-date.txt').write_text(noted.isoformat(),encoding='utf-8')


def download(cache):
    import requests
    from bs4 import BeautifulSoup
    helper = runpy.run_path(str(ROOT/'scripts/context-clinic-fetch.py'))
    cache.mkdir(parents=True,exist_ok=True)
    with requests.Session() as session:
        session.headers.update({'User-Agent':'Mozilla/5.0','Accept-Language':'ko-KR'})
        for key,city in CITIES.items():
            (cache/(key+'.csv')).write_bytes(fetch_city(session,city))
        blob = helper['download_seoul'](session,'OA-23037')
        if '사업자상호' not in read_csv(blob)[0]:
            raise ValueError('서울시 CSV 응답 누락')
        (cache/'seoul.csv').write_bytes(blob)
        page=session.get(SEOUL,timeout=30)
        page.raise_for_status()
        labels=BeautifulSoup(page.content,'html.parser').select('th,dt')
        metadata={x.get_text(strip=True):x.find_next_sibling().get_text(' ',strip=True)
                  for x in labels if x.find_next_sibling()}
        if metadata.get('이용허락범위')!='이용허락범위 제한 없음':
            raise ValueError('서울시 중개업소 자료 이용 허락 범위 재확인 필요')
        stamp=date.fromisoformat(metadata['데이터 갱신일'].strip('.').replace('.','-'))
        (cache/'seoul-date.txt').write_text(stamp.isoformat(),encoding='utf-8')
        fetch_yongin_contacts(session,cache)


def phone(value):
    # A full single official office number. Do not infer area codes or unmask omitted digits.
    text=(value or '').strip()
    if not re.fullmatch(r'[0-9\s().-]+',text):
        return None
    digits=re.sub(r'\D','',text)
    match=re.fullmatch(r'(02|0(?:31|32|33|4[1-4]|5[1-5]|6[1-4]|70|10))([2-9]\d{2,3})(\d{4})',digits)
    if match:
        return '-'.join(match.groups())
    service=re.fullmatch(r'(1[568]\d{2})(\d{4})',digits)
    return '-'.join(service.groups()) if service else None


def local_office_key(name,address):
    # The unique name and road-building number must agree in both municipal lists and the registry.
    place=re.search(r'(수지구|기흥구|처인구)\s+([가-힣A-Za-z0-9·.]+(?:대로|로|길))\s*(\d+(?:-\d+)?)',address or '')
    if not place:
        return None
    return re.sub(r'\s+','',name or '').casefold(),*place.groups()


def yongin_contacts(cache,offices,asof):
    from openpyxl import load_workbook
    confirmed=date.fromisoformat((cache/'yongin-phone-date.txt').read_text().strip())
    if not 0<=(asof-confirmed).days<=365:
        return {}
    snapshots=[]
    for label in ('open','current'):
        book=load_workbook(cache/('yongin-'+label+'.xlsx'),read_only=True,data_only=True)
        try:
            rows=book.active.values
            next(rows)
            headers=[str(c or '').replace(' ','') for c in next(rows)]
            columns=[headers.index(h) for h in ['사무소명','주소','전화번호']]
            records={}
            for row in rows:
                name,address,number=[row[i] for i in columns]
                key=local_office_key(name,address)
                published=phone(str(number or ''))
                if key and published and published.startswith('031-'):
                    records[key]=published if key not in records else None
            snapshots.append(records)
        finally:
            book.close()
    licensed,recent=snapshots
    keys={o['id']:local_office_key(o['name'],o['address']) for o in offices if o['source']=='yongin'}
    uses=Counter(keys.values())
    return {ident:{'phone':licensed[k],'phoneAsOf':confirmed.isoformat(),'phoneSourceUrl':YONGIN_OPEN}
            for ident,k in keys.items() if k and uses[k]==1 and licensed.get(k) and licensed[k]==recent.get(k)}


def apply_contacts(offices,cache,asof):
    by_id={o['id']:o for o in offices}
    extra=yongin_contacts(cache,offices,asof)
    manual={}
    for path in sorted((ROOT/'scripts/data').glob('clinic-broker-contacts-*.json')):
        for r in json.loads(path.read_text(encoding='utf-8')):
            office=by_id.get(r['id'])
            if not office or r['name']!=office['name'] or r['address']!=office['address']:
                continue
            published=phone(r['phone'])
            if not published or not published.startswith(('02-','031-')) or not r['phoneSourceUrl'].startswith('https://'):
                raise ValueError(f'{path.name}: 공개 대표 유선 및 출처 URL을 확인하세요')
            if not 0<=(asof-date.fromisoformat(r['phoneAsOf'])).days<=365:
                continue
            evidence={k:r[k] for k in ['phoneSourceUrl','phoneAsOf']}
            if r['id'] in manual and manual[r['id']]['phone']!=published:
                raise ValueError(f'{path.name}: 같은 기관의 수동 확인 전화가 다릅니다')
            manual[r['id']]={**evidence,'phone':published}
    for ident,proof in {**extra,**manual}.items():
        if not by_id[ident]['phone']:
            by_id[ident].update(proof)


def read_offices(cache):
    from pyproj import Transformer
    transform=Transformer.from_crs(5179,4326,always_xy=True)
    seoul_date=date.fromisoformat((cache/'seoul-date.txt').read_text().strip()).isoformat()
    for key in [*CITIES,'seoul']:
        for r in read_csv((cache/(key+'.csv')).read_bytes()):
            try:
                if key=='seoul':
                    if r['상태구분']!='영업중':
                        continue
                    name,addr,reg=r['사업자상호'],r['주소'],r['중개업등록번호']
                    lon,lat=transform.transform(float(r['X좌표']),float(r['Y좌표']))
                    asof=seoul_date
                else:
                    name,reg=r['중개사무소명'],r['개설등록번호']
                    addr=r['소재지도로명주소'] or r['소재지지번주소']
                    lon,lat=float(r['경도']),float(r['위도'])
                    asof=date.fromisoformat(r['데이터기준일자']).isoformat()
            except (TypeError,ValueError):
                continue
            if not name.strip() or not addr.strip() or not reg.strip() or not (126.8<lon<127.4 and 37.1<lat<37.7):
                continue
            ident=hashlib.sha256((key+'|'+reg.strip()).encode()).hexdigest()[:20]
            yield {'id':'broker-'+ident,'name':name.strip(),'address':addr.strip(),
                   'coordinate':[round(lon,6),round(lat,6)],'phone':phone(r['전화번호']),'asOf':asof,'source':key}


def distance(a,b):
    lon1,lat1,lon2,lat2=map(math.radians,[*a,*b])
    h=math.sin((lat2-lat1)/2)**2+math.cos(lat1)*math.cos(lat2)*math.sin((lon2-lon1)/2)**2
    return 6371008.8*2*math.asin(math.sqrt(h))


def build(cache,out,asof):
    sites=json.loads((ROOT/'src/opening-guide-data.json').read_text(encoding='utf-8'))
    groups={}
    conflicts=set()
    for office in read_offices(cache):
        old=groups.get(office['id'])
        if old and old!=office:
            conflicts.add(office['id'])
        groups[office['id']]=office
    offices=[r for k,r in groups.items() if k not in conflicts]
    loaded={r['source'] for r in offices}
    missing=set(CITIES).union({'seoul'})-loaded
    if missing:
        raise ValueError(f'좌표가 있는 등록 자료를 확인하세요: {", ".join(sorted(missing))}')
    apply_contacts(offices,cache,asof)
    out.mkdir(parents=True,exist_ok=True)
    selected={}
    for site in sites['sites']+sites['comparisonSites']:
        center=site['coordinate']
        rows=[]
        for office in offices:
            meters=distance(center,office['coordinate'])
            if meters<=1500:
                rows.append({**office,'meters':math.ceil(meters)})
        rows.sort(key=lambda r:(r['meters'],r['name'],r['id']))
        selected[site['id']]=rows
    for site_id,rows in selected.items():
        with tempfile.NamedTemporaryFile(dir=out,mode='w',encoding='utf-8',newline='\n',delete=False) as f:
            json.dump(rows,f,ensure_ascii=False,separators=(',',':'),allow_nan=False)
            f.write('\n')
        Path(f.name).replace(out/(site_id+'.json'))
        print(f"{site_id}: {len(rows)} offices; {sum(bool(r['phone']) for r in rows)} with published numbers")


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--download',action='store_true')
    parser.add_argument('--cache',type=Path,default=CACHE)
    parser.add_argument('--out',type=Path,default=ROOT/'src/opening-guide/broker-data')
    parser.add_argument('--as-of',type=date.fromisoformat,default=date.today())
    args=parser.parse_args()
    if args.download:
        download(args.cache)
    build(args.cache,args.out,args.as_of)
