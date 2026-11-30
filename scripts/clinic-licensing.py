"""Aggregate official municipal medical-practice licensing records by district and year."""
import argparse
from collections import Counter
import csv
from datetime import date
import json
import os
from pathlib import Path
import re
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]
TYPES = {'한의원':'koreanClinic', '의원':'clinic'}
HOSPITAL_TYPES = {'한방병원':'koreanHospital', '병원':'hospital', '종합병원':'hospital',
                  '상급종합병원':'hospital', '정신병원':'hospital', '요양병원':'hospital',
                  '요양병원(일반요양병원)':'hospital', '요양병원(노인병원)':'hospital',
                  '요양병원(장애인의료재활시설)':'hospital'}
FILES = {'seoul':'seoullicensing', 'seongnam':'gglicensing', 'seoulHospital':'seoulhospitals'}
SOURCES = {
    'seoul':{'label':'서울특별시 의원 인허가 정보',
             'url':'https://data.seoul.go.kr/dataList/OA-16480/S/1/datasetView.do',
             'license':'이용허락범위 제한 없음'},
    'seongnam':{'label':'경기도 의원 현황(의원급)',
                'url':'https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=CD7VWRMULOS3BCNVZ89H28804964&infSeq=1',
                'license':'상업적 이용·콘텐츠 변경 허용'},
    'seoulHospital':{'label':'서울특별시 병원 인허가 정보',
                     'url':'https://data.seoul.go.kr/dataList/OA-16479/S/1/datasetView.do',
                     'license':'이용허락범위 제한 없음'},
}
ADDRESS_RE = {
    'seoul':re.compile(r'^서울(?:특별시|시)?\s+([^\s]+구)(?:\s|$)'),
    'seongnam':re.compile(r'^(?:경기도?\s+)?성남시\s+(수정구|중원구|분당구)(?:\s|$)'),
}


def event_date(value):
    value=(value or '').strip()
    if re.fullmatch(r'\d{8}',value):
        value=f'{value[:4]}-{value[4:6]}-{value[6:]}'
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}',value):
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


def district(row, source, codes):
    found=set()
    for field in ('지번주소','도로명주소','소재지도로명주소','소재지지번주소'):
        m=ADDRESS_RE[source].match((row.get(field) or '').strip())
        if m and m.group(1) in codes:found.add(codes[m.group(1)])
    return next(iter(found)) if len(found)==1 else None


def events(row,kind,cutoff,first_year):
    if not kind:return []
    licensed=event_date(row.get('인허가일자'))
    closed=event_date(row.get('폐업일자'))
    state=(row.get('상세영업상태명') or row.get('영업상태명') or '').strip()
    def eligible(day):return day and first_year<=day.year and day<=cutoff
    result=[]
    if eligible(licensed):result.append((str(licensed.year),'licensed'))
    if state in {'폐업','직권폐업'} and eligible(closed) and (not licensed or licensed<=closed):
        result.append((str(closed.year),'closed'))
    return result


def distinct_rows(records,source,stats):
    if source=='seoul':
        # Latest source revision of the same licensing management number wins.
        latest={}
        for row in records:
            key=((row['개방자치단체코드'] or '').strip(),(row['관리번호'] or '').strip())
            if not all(key):stats['noId']+=1;continue
            rank=(row['최종수정일자'].strip(),row['데이터갱신일자'].strip())
            if key in latest:
                stats['duplicate']+=1
                if rank<latest[key][0]:continue
                if rank==latest[key][0] and row!=latest[key][1]:
                    raise ValueError('동일한 인허가 키의 최종 일자가 같고 내용이 다릅니다.')
            latest[key]=(rank,row)
        for _,row in latest.values():yield row
    else:
        # The Gyeonggi sheet has no license number. Remove only identical complete rows.
        seen=set()
        for row in records:
            signature=tuple(row.values())
            if signature in seen:stats['duplicate']+=1;continue
            seen.add(signature)
            yield row


def aggregate(folder,cutoffs):
    gu=json.loads((ROOT/'public'/'data'/'geo.json').read_text('utf8'))['gu']
    districts={}
    for source,cutoff in cutoffs.items():
        hospitals = source == 'seoulHospital'
        city = 'seoul' if hospitals else source
        kinds = HOSPITAL_TYPES if hospitals else TYPES
        kind_column = '업태구분명' if hospitals else '의료기관종별명'
        first_year=cutoff.year-2
        codes={v['n'].removeprefix('성남시').strip():k for k,v in gu.items()
               if k.startswith('11') and city=='seoul' or city=='seongnam' and k in {'41131','41133','41135'}}
        for code in codes.values():
            years=districts.setdefault(code,{'source':city,'years':{}})['years']
            for year in range(first_year,cutoff.year+1):
                years.setdefault(str(year),{}).update({kind:{'licensed':0,'closed':0} for kind in kinds.values()})
        seen_districts=set()
        stats=Counter()
        with (folder/FILES[source]).open(encoding='cp949',newline='') as f:
            reader=csv.DictReader(f)
            if not {'인허가일자','사업장명','폐업일자',kind_column,'영업상태명'}<=set(reader.fieldnames or []):
                raise ValueError(source+' 필수 열 누락')
            for row in distinct_rows(reader,city,stats):
                code=district(row,city,codes)
                if not code:stats['outsideOrUnmatched']+=1;continue
                kind=kinds.get((row[kind_column] or '').strip())
                if not kind:continue
                seen_districts.add(code)
                for year,field in events(row,kind,cutoff,first_year):
                    districts[code]['years'][year][kind][field]+=1
        if set(codes.values())!=seen_districts:raise ValueError('관할 지역 자료가 빠졌습니다: '+source)
        print(source,'districts',len(seen_districts),'diagnostics',dict(stats))
    return {'version':2,'sources':{k:{**SOURCES[k],'asOf':v.isoformat(),'publicAllowed':True} for k,v in cutoffs.items()},
            'districts':districts}


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input',type=Path,default=ROOT/'work'/'clinic-context-input')
    parser.add_argument('--seoul-as-of',type=date.fromisoformat,required=True,help='포털 데이터 갱신일 YYYY-MM-DD')
    parser.add_argument('--seongnam-as-of',type=date.fromisoformat,required=True,help='경기도 포털의 공표 기준일 YYYY-MM-DD')
    parser.add_argument('--seoul-hospital-as-of',type=date.fromisoformat,required=True,help='서울시 병원급 자료의 독립 갱신일 YYYY-MM-DD')
    parser.add_argument('--output',type=Path,default=ROOT/'public'/'data'/'clinic'/'licensing.json')
    args=parser.parse_args()
    obj=aggregate(args.input,{'seoul':args.seoul_as_of,'seongnam':args.seongnam_as_of,'seoulHospital':args.seoul_hospital_as_of})
    args.output.parent.mkdir(parents=True,exist_ok=True)
    tmp=args.output.with_name('.licensing-'+uuid4().hex+'.tmp')
    try:
        tmp.write_text(json.dumps(obj,ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf8')
        os.replace(tmp,args.output)
    finally:tmp.unlink(missing_ok=True)

