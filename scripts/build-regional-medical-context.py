"""Build public regional pharmacy/hospital context and matching clinic visit details from HIRA files."""
import hashlib
import json
import re
import runpy
from datetime import date
from pathlib import Path
from zipfile import ZipFile

ROOT=Path(__file__).resolve().parents[1]
helpers=runpy.run_path(str(ROOT/'scripts/build-gimhae-clinics.py'))
REGIONS={'김해시':'gimhae','남해군':'namhae'}
HOSPITALS={'종합병원','상급종합','상급종합병원','병원','요양병원','정신병원','한방병원'}


def parse_hours(row,day):
    def format_time(key):
        value=row[key+'시간_'+day].strip().zfill(4)
        if not re.fullmatch('[0-2][0-9][0-5][0-9]',value) or value=='0000' or int(value)>2400:
            return ''
        return value[:2]+':'+value[2:]
    start,end=(format_time(p) for p in ('진료시작','진료종료'))
    return start+'–'+end if start and end else None


def main():
    src=ROOT/'work/clinic-input'
    source=json.loads((src/'hira.meta.json').read_bytes())
    as_of=date.fromisoformat(source['name'].rsplit('_',1)[1])
    rosters={k:json.loads((ROOT/'src'/f'{k}-clinics.json').read_bytes()) for k in REGIONS.values()}
    if any(r['source']['asOf']!=as_of.isoformat() or r['source']['url']!=source['url'] for r in rosters.values()):
        raise ValueError('대상 기관과 부가 자료의 심평원 분기 또는 출처가 다릅니다.')
    ids={r['id']:region for region,data in rosters.items() for r in data['facilities']}
    result={key:{'nearby':[], 'details':{}, 'missingCoordinates':0} for key in REGIONS.values()}
    by_key={}
    with ZipFile(src/'hira.bin') as archive:
        for prefix in ('1','2'):
            for row in helpers['rows'](archive,prefix,as_of):
                region=REGIONS.get(row['시군구코드명'])
                if not region or row['시도코드명']!='경남':
                    continue
                key=row['암호화요양기호']
                ident=hashlib.sha256(key.encode()).hexdigest()[:20]
                if ident in ids:
                    by_key[key]=(result[region],ident)
                    phone=row['전화번호'].strip()
                    result[region]['details'][ident]={'phone':phone} if re.fullmatch(r'055-?\d{3,4}-?\d{4}',phone) else {}
                kind=row['종별코드명']
                if kind!='약국' and kind not in HOSPITALS:
                    continue
                try:
                    coord=[float(row['좌표(X)']),float(row['좌표(Y)'])]
                    if not(124<=coord[0]<=132 and 33<=coord[1]<=39):raise ValueError()
                except ValueError:
                    result[region]['missingCoordinates']+=1
                    continue
                result[region]['nearby'].append({'id':ident,'name':row['요양기관명'],'kind':kind,'coordinate':coord,'address':row['주소']})
        for row in helpers['rows'](archive,'4',as_of):
            pair=by_key.get(row['암호화요양기호'])
            if not pair:continue
            record=pair[0]['details'][pair[1]]
            parking=row['주차_가능대수'].strip()
            # Unfilled counts are frequently exported as zero. Show only positive, reported values.
            if parking.isdigit() and int(parking)>0:record['parking']=int(parking)
            hours={day:parse_hours(row,day) for day in ['월요일','화요일','수요일','목요일','금요일','토요일','일요일']}
            if any(hours.values()):record['hours']={k:v for k,v in hours.items() if v}
        for row in helpers['rows'](archive,'6',as_of):
            pair=by_key.get(row['암호화요양기호'])
            if not pair:continue
            stop=row['하차지점'].strip()
            if not stop:continue
            desc=' '.join(i.strip() for i in [row['교통편명'],row['노선번호'],stop] if i.strip())
            entries=pair[0]['details'][pair[1]].setdefault('stops',[])
            if desc not in entries:entries.append(desc)
    for region,d in result.items():
        d['nearby'].sort(key=lambda r:r['id'])
        if not d['nearby'] or len(d['details'])!=len(rosters[region]['facilities']):
            raise ValueError(region+' 대상 기관과 부가 자료가 일치하지 않습니다.')
    out=ROOT/'src/regional-guide/medical-context.json'
    out.parent.mkdir(exist_ok=True)
    stage=out.with_suffix('.tmp')
    stage.write_bytes((json.dumps({'source':rosters['namhae']['source'],'regions':result},separators=(',',':'),ensure_ascii=False)+'\n').encode())
    stage.replace(out)
    print({k:(len(v['nearby']),len(v['details'])) for k,v in result.items()})


if __name__=='__main__':
    main()
