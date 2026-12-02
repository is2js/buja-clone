"""Cross-check candidate clinics against official public facility rosters.

Run from the repo with --checked-on YYYY-MM-DD. Cached responses are private
to work/ and isolated by date; publication is atomic after all pages validate.
"""
import argparse
import csv
import hashlib
import io
import json
import math
import os
import re
import subprocess
import time
from collections import defaultdict
from datetime import date
from html import unescape
from pathlib import Path
from urllib.parse import urlencode
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
NHIS = 'https://www.nhis.or.kr/nhis/healthin/retrieveMdcAdminInq.do'
SEONGNAM = 'https://www.seongnam.go.kr/health/ht-pm030101'
YONGIN = 'https://www.yongin.go.kr/health/wtjrcMdlcIstt/BD_selectWtjrcMdlcIsttList.do'
SUWON_MAP = 'https://www.suwon.go.kr/web/tour/map/'
DISTRICTS = ['11650','11680','11170','11200','41135','41131','41465','41463','41117','41111','41115','41290']
BOARDS = {
    'seongnam': {'label':'성남시 보건소 기관 목록','url':SEONGNAM},
    'yongin-su': {'label':'용인시 수지구 보건소 기관 목록','url':YONGIN+'?q_pbhlthAreaCode=4146500000&q_mdlcnstKndCode=3'},
    'yongin-gi': {'label':'용인시 기흥구 보건소 기관 목록','url':YONGIN+'?q_pbhlthAreaCode=4146300000&q_mdlcnstKndCode=3'},
    'yongin-su-medical': {'label':'용인시 수지구 보건소 병·의원 목록','url':YONGIN+'?q_pbhlthAreaCode=4146500000&q_mdlcnstKndCode=1'},
    'yongin-gi-medical': {'label':'용인시 기흥구 보건소 병·의원 목록','url':YONGIN+'?q_pbhlthAreaCode=4146300000&q_mdlcnstKndCode=1'},
    'suwon': {'label':'수원시 보건소 연계 시립 의료기관 지도','url':SUWON_MAP+'locationInfo.do'},
    'gangnam': {'label':'강남구 보건소 강남건강지도','url':'https://health.gangnam.go.kr/web/service/healthmap.do'},
    'seocho': {'label':'서초구 보건소 연계 응급의료포털','url':'https://www.seocho.go.kr/site/sh/07/10701050000002016011104.jsp'},
}

# The registry date and the NHIS directory date describe different facts.
# Keep undated additions accessible without assigning a NEW badge.
VERIFIED_DATES = {
    '42931819': ('픽세라한의원','돌마로 67','2026-11-20','2026-12-02','permit','지방행정인허가 자료 재게시 · 오픈체크','https://inhu.kr/permits/107024943'),
    '31948821': ('온새움한의원','법조로 25','2026-11-17','2026-12-02','permit','지방행정인허가 자료 재게시 · 오픈모아','https://open.114.ai.kr/s/m3qynrejjv3n'),
    '42931746': ('경희발걸음한의원','황새울로 337','2025-06-17','2026-12-02','permit','지방행정인허가 자료 재게시 · 오픈체크','https://inhu.kr/permits/106658188'),
    '42931797': ('한국한의원','성남대로 165','2015-05-13','2026-12-02','opening','국립중앙의료원 자료 재게시 · Statnorth','https://statnorth.kr/hospitals/경기/성남시-분당구/한국한의원-9edbd23996ff'),
}


def retrieve(cache, url, params, post=False):
    encoded = urlencode(params)
    key = hashlib.sha256((url+'?'+encoded+str(post)).encode()).hexdigest()
    path = cache / key
    if not path.exists():
        cmd = ['curl', '--silent', '--show-error', '--fail', '--location', '--retry', '2', '--max-time', '30']
        if post:
            cmd.extend(['--data', encoded, url])
        else:
            cmd.append(url+'?'+encoded)
        result = subprocess.run(cmd, check=True, stdout=subprocess.PIPE)
        assert result.stdout.strip(), url
        path.write_bytes(result.stdout)
        time.sleep(.08)
    return path.read_bytes().decode('utf-8-sig')


def nhis_rows(cache, districts=DISTRICTS):
    rows = {}
    for district in districts:
        expected = None
        ids = set()
        page = 1
        while expected is None or len(ids) < expected:
            params = dict(search_sido=district[:2], search_sigungu=district[2:], searchHpType='93', pageNum=page, pageSize=10)
            data = json.loads(retrieve(cache, NHIS, params))
            total = int(data['totalCount'])
            if expected is not None and total != expected:
                raise ValueError(f'{district} total changed during paging')
            expected = total
            for item in data['list']:
                key = str(item['HP_KIHO'])
                if key in ids or item['CLSFC_CD_DESC'] != '한의원':
                    raise ValueError(f'{district} unexpected duplicate or type on page {page}')
                ids.add(key)
                rows[key] = item
            if not data['list'] and expected != len(ids):
                raise ValueError(f'{district} incomplete response')
            page += 1
        print(f'NHIS {district}: {len(ids)}', flush=True)
    return rows


def dist(a, b):
    lng, lat, lng2, lat2 = map(math.radians, [*a, *b])
    h = math.sin((lat2-lat)/2)**2 + math.cos(lat)*math.cos(lat2)*math.sin((lng2-lng)/2)**2
    return 12_742_017.6 * math.asin(math.sqrt(h))


def district_rings(codes):
    geo = json.loads((ROOT/'public/data/geo.json').read_text('utf8'))['gu']
    return {key:[[tuple(map(float,pair.split(','))) for pair in re.findall(r'[-.\d]+,[-.\d]+',ring)]
                 for ring in geo[key]['d'].split('Z') if ring] for key in codes}


def in_district(point,rings):
    x = (point[0]*math.cos(math.radians(36.5))-100.1684389)*1200
    y = (-point[1]+38.6136915)*1200
    inside = False
    for ring in rings:
        for i,(ax,ay) in enumerate(ring):
            bx,by = ring[i-1]
            if (ay>y)!=(by>y) and x < (bx-ax)*(y-ay)/(by-ay)+ax:
                inside = not inside
    return inside


def normalized(name):
    return re.sub(r'[^가-힣A-Za-z0-9]', '', name).casefold()


def road(address):
    match = re.search(r'([가-힣0-9·.]+(?:로|길|대로))\s*(\d+(?:-\d+)?)(?![\d가-힣])', address)
    return normalized(match.group(1)) + ' ' + match.group(2) if match else ''


def business_phone(value):
    digits = re.sub(r'[\s()-]','',value or '')
    match = re.fullmatch(r'(02|0[3-6][1-5])([0-9]{3,4})([0-9]{4})',digits)
    if not match:
        match = re.fullmatch(r'(1[568][0-9]{2})([0-9]{4})',digits)
    return '-'.join(match.groups()) if match else None


def text_cell(value):
    return ' '.join(unescape(re.sub('<[^>]+>', '', value)).split())


def health_centers(cache):
    result = []
    for category in ('한의원','의원','병원','한방병원','종합병원'):
        expected = None
        seen = set()
        page = 1
        while expected is None or len(seen) < expected:
            html = retrieve(cache, SEONGNAM, dict(searchGu='분당구',searchCategory=category,curPage=page))
            count = re.search(r'총\s*<strong>([\d,]+)</strong>건', html)
            if not count:
                raise ValueError('성남시 목록 전체 건수 없음')
            expected = int(count[1].replace(',',''))
            parsed = 0
            for row in re.findall(r'<tr\b[^>]*>(.*?)</tr>', html, re.S|re.I):
                cells = dict((label,text_cell(content)) for label,content in re.findall(
                    r'<strong class="mobile-tit">([^<]+)</strong>(.*?)</td>',row,re.S))
                if not cells.get('기관명'):
                    continue
                identity = (cells['기관명'],cells['주소'],cells['전화번호'])
                if identity in seen:
                    continue
                seen.add(identity)
                parsed += 1
                result.append(['seongnam', *identity])
            if not parsed and len(seen) != expected:
                # Source can repeat identical registrations; distinguish this
                # from a server that repeats page one by checking its last page.
                if page > math.ceil(expected/10):
                    break
                raise ValueError(f'성남시 {category} page {page} 반복 또는 비어 있습니다.')
            page += 1
        print('성남시',category,len(seen),flush=True)
    for district in ('4146500000','4146300000'):
        for category in ('3','1'):
            page = 1
            seen = set()
            while True:
                html = retrieve(cache, YONGIN, dict(q_mdlcnstKndCode=category,q_pbhlthAreaCode=district,q_currPage=page))
                table = re.search(r'<div class="t_list">\s*<table>(.*?)</table>',html,re.S)
                if not table:
                    raise ValueError('용인시 기관 목록 표 없음')
                entries = []
                for tr in re.findall(r'<tr\b[^>]*>(.*?)</tr>',table[1],re.S):
                    td = [text_cell(x) for x in re.findall(r'<td\b[^>]*>(.*?)</td>',tr,re.S)]
                    if len(td) == 3 and td[0]:
                        entries.append(tuple(td))
                if entries and all(x in seen for x in entries):
                    if page > 1 and f'opMovePage({page})' not in html:
                        break
                    raise ValueError(f'용인시 {category} page {page} 반복')
                seen.update(entries)
                if not entries or len(entries)<30:
                    break
                page += 1
            board = 'yongin-su' if district=='4146500000' else 'yongin-gi'
            if category=='1':
                board += '-medical'
            result.extend([board,*row] for row in sorted(seen))
            print('용인시',district,category,len(seen),flush=True)
    page = 1
    seen = set()
    while True:
        data = json.loads(retrieve(cache, SUWON_MAP+'locationList.do', dict(page=page,rows=100,grpCd=213,prvCd=1021),post=True))
        for item in data['rows']:
            if item['mstSeqNo'] in seen:
                raise ValueError('수원시 중복 페이지')
            seen.add(item['mstSeqNo'])
            point = [item.get('locationX'),item.get('locationY')]
            result.append(['suwon',item['title'],item['addr1'],item.get('telNo',''),point])
        if len(seen) == int(data['records']):
            break
        if not data['rows']:
            raise ValueError('수원시 목록 불완전')
        page += 1
    print('수원시',len(seen),flush=True)
    return result


def seoul_boards(cache):
    result = []
    html = retrieve(cache,'https://health.gangnam.go.kr/common/service/healthmap/excelAjax.do',
                    dict(category='clinic',mpiType='의원',pageType='list',pageIndex=1))
    body = re.search(r'<tbody>(.*?)</tbody>',html,re.S)
    if not body:
        raise ValueError('강남건강지도 명부를 읽지 못했습니다.')
    for tr in re.findall(r'<tr\b[^>]*>(.*?)</tr>',body[1],re.S):
        cells = [text_cell(cell) for cell in re.findall(r'<td\b[^>]*>(.*?)</td>',tr,re.S)]
        if len(cells)==5:
            _,name,addr,phone,_ = cells
            result.append(['gangnam',name,addr,phone])
    if not result:
        raise ValueError('강남건강지도 기관 명부가 비어 있습니다.')
    print('강남구 의원 명부',len(result),flush=True)
    for condition in ({'emogdesc':'한의원'},{'trtPrtCod':'D008'},{'trtPrtCod':'D017'}):
        page = 1
        keys = set()
        while True:
            params = dict(searchType='general',sidoCode=11,gugunCode=650,loca=11,emogdstr=1115,
                          **condition,currentPageNum=page)
            html = retrieve(cache,'https://www.e-gen.or.kr/egen/search_hospital.do',params)
            items = re.findall(r'class="move-detail-page"\s+data-key="([^"]+)"\s+title="([^"]+) 상세보기"(.*?)</li>',html,re.S)
            if not items:
                raise ValueError('서초구 보건소 연결 E-Gen 목록 누락')
            for key,name,details in items:
                if key in keys:
                    raise ValueError('E-Gen 중복 페이지')
                keys.add(key)
                address = re.search(r'<p class="info-addr-old">(.*?)</p>',details,re.S)
                tel = re.search(r'<p class="info-tel">(.*?)</p>',details,re.S)
                if address:
                    result.append(['seocho',text_cell(name),text_cell(address[1]),text_cell(tel[1]) if tel else ''])
            if 'class="page-btn-page page-type-next"' not in html:
                break
            page += 1
        print('서초구 E-Gen',condition,len(keys),flush=True)
    return result


def read_seoul_permits(seoul_file, checked_on, expected_through=None):
    permits = defaultdict(list)
    last_update = ''
    with seoul_file.open(encoding='cp949',newline='') as file:
        for row in csv.DictReader(file):
            last_update = max(last_update,row['데이터갱신일자'].strip()[:10])
            if row['의료기관종별명'].strip()=='한의원' and row['상세영업상태명'].strip()=='영업중' and not row['폐업일자'].strip():
                permits[(normalized(row['사업장명']),road(row['도로명주소']))].append(row)
    if not permits or not last_update or date.fromisoformat(last_update).isoformat() > checked_on:
        raise ValueError('서울 의원 인허가 원본의 데이터갱신일자와 영업 중인 한의원 행을 확인하세요.')
    if expected_through and last_update != expected_through:
        raise ValueError(f'서울 명부 대조 CSV의 갱신일 {last_update}과 후보지 인허가 자료의 기준일 {expected_through}가 다릅니다.')
    return permits


def build(checked_on, nhis, board_rows, seoul_file):
    guide = json.loads((ROOT/'src/opening-guide-data.json').read_text('utf8'))
    hira_meta = json.loads((ROOT/'work/clinic-input/hira.meta.json').read_text('utf8'))
    hira_date = date.fromisoformat(hira_meta['name'].rsplit('_',1)[-1]).isoformat()
    if hira_date != next(s['asOf'] for s in guide['sources'] if s['id']=='hira') or hira_date > checked_on:
        raise ValueError('공단 대조에 쓰는 심평원 원본과 개원 후보지의 심평원 기준일을 맞추세요.')
    seoul_events = json.loads((ROOT/'src/opening-guide/seoul-clinic-events.json').read_text('utf8'))
    expected = seoul_events['coverage'][0]['through'] if seoul_events['asOf']==checked_on else None
    seoul_permits = read_seoul_permits(seoul_file,checked_on,expected)
    sites = guide['sites'] + guide['comparisonSites']
    known = {row['id']:row for site in sites for row in site['nearby']}
    extras = json.loads((ROOT/'src/clinic-directory-updates.json').read_text('utf8'))
    known.update({row['id']:row for row in extras})
    exact_addresses = {row['id']:row['address'] for row in extras}
    types = {'한의원':'koreanClinic','의원':'clinic','한방병원':'koreanHospital','병원':'hospital','종합병원':'hospital'}
    raw_by_name = defaultdict(list)
    phone_index = defaultdict(list)
    with ZipFile(ROOT/'work/clinic-input/hira.bin') as archive:
        member = next(x for x in archive.namelist() if x.startswith('1.'))
        with io.TextIOWrapper(archive.open(member),encoding='cp949') as file:
            for row in csv.DictReader(file):
                if row['종별코드명'] not in types or row['시도코드명'] not in ('서울','경기'):
                    continue
                key = hashlib.sha256(row['암호화요양기호'].encode()).hexdigest()[:20]
                if key in known:
                    exact_addresses[key] = row['주소']
                    phone = re.sub(r'\D','',row['전화번호'])
                    if phone and row['종별코드명']=='한의원':
                        phone_index[phone].append((key,row))
                raw_by_name[normalized(row['요양기관명'])].append((key,row))
    by_name = defaultdict(list)
    for row in known.values():
        by_name[normalized(row['name'])].append(row)
    by_id = {}
    board_index = defaultdict(list)
    municipal_points = {}
    for board, name, address, phone, *geometry in board_rows:
        if road(address):
            board_index[(normalized(name),road(address))].append((board,address,phone))
            if geometry and all(re.fullmatch(r'\d+\.\d+',str(x)) for x in geometry[0]):
                municipal_points[(normalized(name),road(address))] = list(map(float,geometry[0]))

    def board_for(name,address):
        city = next((x for x in ('성남시','용인시','수원시','강남구','서초구') if x in address),'')
        records = {(board,other,phone) for board,other,phone in board_index.get((normalized(name),road(address)),[])
                   if city and city in other}
        exact = {r for r in records if normalized(r[1])==normalized(address)}
        records = exact or records
        if len(records)!=1:
            return {}
        board,other,phone = records.pop()
        evidence = {'board':board,'address':other}
        telephone = business_phone(phone)
        if telephone:
            evidence['phone'] = telephone
        return evidence

    for key,addr in exact_addresses.items():
        evidence = board_for(known[key]['name'],addr)
        if evidence:
            by_id[key] = evidence
    # Both health-center and NHIS address evidence take priority over an
    # obviously displaced pin. Test against the reported district polygon.
    outlines = district_rings(DISTRICTS)

    additions = []
    for provider, row in sorted(nhis.items()):
        try:
            coords = [float(row.get('LNG')),float(row.get('LAT'))]
        except (ValueError,TypeError):
            continue
        name, addr = row['HP_NAME'].strip(), row['HP_ADDR'].strip()
        normalized_name = normalized(name)
        district = str(row['SI_DO_CD'])+str(row['SI_GUN_GU_CD'])
        coordinate_source = None
        if not in_district(coords,outlines.get(district,[])):
            corrected = municipal_points.get((normalized_name,road(addr)))
            if not corrected or not in_district(corrected,outlines.get(district,[])):
                continue
            coords,coordinate_source = corrected,'suwon'
        if not any(dist(site['coordinate'],coords)<=1500 for site in sites):
            continue
        matches = [x for x in by_name[normalized_name] if x['kind']=='koreanClinic' and
                   (dist(coords,x['coordinate'])<=50 or
                    (road(addr) and road(exact_addresses.get(x['id'],''))==road(addr) and dist(coords,x['coordinate'])<=1000))]
        evidence = {**board_for(name,addr),'providerId':provider,'address':addr}
        telephone = business_phone(row.get('HP_TELNO'))
        if telephone:
            evidence['phone'] = telephone
        if len(matches)==1:
            by_id[matches[0]['id']] = {**by_id.get(matches[0]['id'],{}), **evidence}
            continue
        if matches or by_name[normalized_name]:
            # Rival addresses and possible relocations require individual review.
            continue
        existing = [(key,r) for key,r in raw_by_name[normalized_name] if r['종별코드명']=='한의원'
                    and road(addr) and road(r['주소'])==road(addr)]
        if len(existing)>1:
            continue
        key = existing[0][0] if existing else 'nhis-'+provider
        item = dict(id=key,name=name,kind='koreanClinic',typeLabel='한의원',coordinate=coords,
                    openedOn=existing[0][1]['개설일자'] if existing else None,**evidence)
        if coordinate_source:
            item['coordinateSource'] = coordinate_source
        permit_dates = {e['인허가일자'] for e in seoul_permits[(normalized_name,road(addr))]
                        if addr.startswith('서울') and e['도로명주소'].split()[:2]==addr.split()[:2]}
        if len(permit_dates)==1:
            item.update(openedOn=permit_dates.pop(),supplemental=dict(checkedOn=checked_on,dateKind='permit',
                sourceLabel='서울특별시 의원 인허가 정보',sourceUrl='https://data.seoul.go.kr/dataList/OA-16480/S/1/datasetView.do'))
        if provider in VERIFIED_DATES:
            checked_name,street,permitted,verified_on,kind,label,url = VERIFIED_DATES[provider]
            if date.fromisoformat(permitted) > date.fromisoformat(verified_on):
                raise ValueError('인허가 확인일이 발생일보다 이릅니다: '+name)
            if verified_on <= checked_on:
                if (name,road(addr))!=(checked_name,street):
                    raise ValueError('개별 확인 기관명·주소 변경: '+name)
                item.update(openedOn=permitted,supplemental=dict(checkedOn=verified_on,dateKind=kind,sourceLabel=label,sourceUrl=url))
        # A renamed facility needs the same unit, phone and registration date.
        # A neighbour in the same building, or use of a former phone, is insufficient.
        phone = re.sub(r'\D','',row.get('HP_TELNO',''))
        identity = [key for key,old in phone_index[phone] if old['개설일자']==item.get('openedOn')
                    and normalized(old['주소'])==normalized(addr) and old['요양기관명']!=name]
        if len(identity)==1:
            item['replacesId'] = identity[0]
        additions.append(item)
        by_id[key] = evidence
    summary = {}
    for site in sites:
        ids = {r['id'] for r in site['nearby']} | {r['id'] for r in extras+additions if dist(site['coordinate'],r['coordinate'])<=1500}
        checked = [by_id[key] for key in ids if key in by_id]
        summary[site['id']] = {'checked': sorted({x['board'] for x in checked if x.get('board')}),
                               'nhisCount':sum(bool(x.get('providerId')) for x in checked),
                               'boardCount':sum(bool(x.get('board')) for x in checked)}
    return dict(checkedOn=checked_on,boards=BOARDS,byId=by_id,additions=additions,sites=summary)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--checked-on', required=True, type=lambda value: date.fromisoformat(value).isoformat())
    parser.add_argument('--fetch-only', action='store_true')
    parser.add_argument('--boards-only', action='store_true')
    parser.add_argument('--seoul-only', action='store_true')
    parser.add_argument('--seoul-permits',type=Path,default=ROOT/'work/clinic-context-input/seoullicensing')
    args = parser.parse_args()
    cache = ROOT / 'work' / 'clinic-rosters' / args.checked_on
    cache.mkdir(exist_ok=True, parents=True)
    if args.seoul_only:
        records = seoul_boards(cache)
        (cache/'seoul-boards.json').write_text(json.dumps(records,ensure_ascii=False),encoding='utf8')
        return
    if args.boards_only:
        records = health_centers(cache)
        (cache/'boards.json').write_text(json.dumps(records,ensure_ascii=False),encoding='utf8')
        return
    rows = nhis_rows(cache)
    summary = cache / 'nhis.json'
    summary.write_text(json.dumps(rows, ensure_ascii=False), encoding='utf8')
    if args.fetch_only:
        return
    board_rows = health_centers(cache) + seoul_boards(cache)
    artifact = build(args.checked_on, rows, board_rows, args.seoul_permits)
    if not all(v['nhisCount'] or v['boardCount'] for v in artifact['sites'].values()):
        raise ValueError('대조가 누락된 후보지가 있습니다.')
    path = ROOT/'src/opening-guide/clinic-roster-checks.json'
    temp = path.with_suffix('.tmp')
    temp.write_text(json.dumps(artifact,ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf8',newline='\n')
    os.replace(temp,path)
    print(len(artifact['byId']), 'checked,', len(artifact['additions']), 'new directory rows')


if __name__ == '__main__':
    main()
