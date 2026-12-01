"""Build the Seoul/Seongnam clinic snapshot from the portal downloads (Python 3.11+, Shapely 2)."""
import argparse
import collections
import csv
import filecmp
import hashlib
import io
import json
import math
import os
from pathlib import Path
import re
import shutil
import tempfile
import uuid
from datetime import date
from zipfile import ZipFile

from shapely import make_valid, STRtree
from shapely.geometry import GeometryCollection, Point, Polygon

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT/'public'/'data'
PILOT = ('11','41131','41133','41135')
PK = math.cos(math.radians(36.5))
SCALE, MX, MY = 1200, 100.1684389, -38.6136915
KINDS = {'한의원':'koreanClinic', '의원':'clinic', '한방병원':'koreanHospital', '약국':'pharmacy',
         **dict.fromkeys(('병원','요양병원','정신병원','종합병원','상급종합','상급종합병원'),'hospital')}
LABELS = {'hira':'건강보험심사평가원 전국 병의원 및 약국 현황','shops':'소상공인시장진흥공단 상가(상권)정보',
          'pop-legal':'행정안전부 법정동 성·연령별 주민등록인구','pop-admin':'행정안전부 행정동 성·연령별 주민등록인구'}


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8'))


def write_json(path, value):
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(',',':'),allow_nan=False)+'\n', encoding='utf-8')


def source_info(folder, source):
    meta = read_json(folder/(source+'.meta.json'))
    match = re.search(r'_(20\d{2})(\d{2})(\d{2})$',meta['name'])
    if not match:
        raise ValueError(source+' 자료명에서 기준일 확인 불가')
    return {'status':'available','asOf':'-'.join(match.groups()),'label':LABELS[source],'url':meta['url'],
            'publicAllowed':True,'license':'공공누리 제1유형' if source=='hira' else '이용허락범위 제한 없음'}


def from_xy(x,y):
    return ((x/SCALE+MX)/PK,-(y/SCALE+MY))


def outline(path):
    # The app's two SVG sources consist of closed rings of absolute M/L or relative l coordinates.
    x=y=start_x=start_y=0
    parts=[]
    points=[]
    tokens=iter(re.findall(r'[MmLlZz]|-?(?:\d+\.?\d*|\.\d+)',path or ''))
    mode=None
    for token in tokens:
        if token in 'Zz':
            if len(points)>=3: parts.append(make_valid(Polygon(points)))
            points=[]
            x,y=start_x,start_y
            continue
        if token in 'MLml':
            mode=token
            token=next(tokens)
        a,b=float(token),float(next(tokens))
        if mode in ('m','l'): x,y=x+a,y+b
        else: x,y=a,b
        if mode in ('M','m'):
            if points: raise ValueError('unclosed SVG ring')
            start_x,start_y=x,y
            mode='l' if mode=='m' else 'L'
        points.append(from_xy(x,y))
    shape=GeometryCollection()
    for part in parts: shape=shape.symmetric_difference(part)
    return shape


class DistrictIndex:
    def __init__(self, elements):
        self.codes=[]
        shapes=[]
        for code,path in elements:
            if path:
                shape=outline(path)
                if not shape.is_empty:
                    self.codes.append(code)
                    shapes.append(shape)
        self.shapes=dict(zip(self.codes,shapes))
        self.tree=STRtree(shapes)

    def region(self, point, district=None):
        hits=self.tree.query(point,predicate='within')
        codes=[self.codes[i] for i in hits if district is None or self.codes[i].startswith(district)]
        return codes[0] if len(codes)==1 else None


def init_geography():
    geo = read_json(DATA/'geo.json')
    legal = [x for x in read_json(DATA/'legal.json')['regions'] if x['code'].startswith(PILOT)]
    admin = {k:v for k,v in geo['dong'].items() if k.startswith(PILOT)}
    regions={'legal:'+x['code']:{'population':None,'facilities':{},'unlocated':0} for x in legal}
    regions.update({'dong:'+code:{'population':None,'facilities':{},'unlocated':0} for code in admin})
    gu_names={}
    for code,gu in geo['gu'].items():
        if code.startswith(PILOT):
            name=gu['n'].replace(' ','')
            hira_name=name.replace('성남시','성남') if code.startswith('41') else name
            gu_names[('경기' if code.startswith('41') else '서울',hira_name)]=code
    legal_names={(x['guCode'],x['name']):x['code'] for x in legal}
    by_legal=DistrictIndex((x['code'],x['path']) for x in legal)
    by_admin=DistrictIndex((k,v['d']) for k,v in admin.items())
    # A generous per-district envelope extends at least 1 km at these latitudes.
    bounds=[]
    for code in gu_names.values():
        x,y,w,h=geo['gu'][code]['b']
        west,north=from_xy(x,y)
        east,south=from_xy(x+w,y+h)
        bounds.append([round(west-.016,6),round(south-.012,6),round(east+.016,6),round(north+.012,6)])
    return regions,gu_names,legal_names,by_legal,by_admin,bounds


def in_envelopes(x,y,bounds):
    return any(w<=x<=e and s<=y<=n for w,s,e,n in bounds)


def population(folder,source,prefix,regions,expected_date):
    used=set()
    with (folder/(source+'.bin')).open(encoding='cp949',newline='') as f:
        reader=csv.DictReader(f)
        col='법정동코드' if prefix=='legal:' else '행정기관코드'
        over65=[k for k in reader.fieldnames if (m:=re.fullmatch(r'(\d+)세(?:이상)?\s*(?:남자|여자)',k)) and int(m[1])>=65]
        if len(over65)<72: raise ValueError('연령별 인구 필드 부족')
        for row in reader:
            code=prefix+row[col]
            if code not in regions: continue
            if row['기준연월']!=expected_date or code in used:
                raise ValueError(source+' 기준일 또는 중복 코드 '+code)
            # A population row and match by the exact MOIS code are both required.
            total=int(row['계'])
            seniors=sum(int(row[c]) for c in over65)
            if not 0<=seniors<=total:raise ValueError(code+' 인구 수 오류')
            regions[code]['population']={'total':total,'age65Plus':seniors}
            used.add(code)
    if not used:raise ValueError('인구 행을 연결하지 못했습니다: '+source)
    return len(used)


def csv_member(z,name,encoding):
    return io.TextIOWrapper(z.open(name),encoding=encoding,newline='')


def numbers(x,y):
    try:
        x,y=float(x),float(y)
    except (ValueError,TypeError):
        return None
    return (x,y) if 124<=x<=132 and 32<=y<=39 else None


def tile(coordinate):
    # 0.02 degree grid, smaller than a single busy district.
    # Coordinates are stored at six decimals, so choose the tile with integer
    # microdegrees to avoid putting an exact edge into the previous cell.
    return tuple(round(v*1_000_000)//20_000 for v in coordinate)


def registered_opening(value, snapshot_date):
    try:
        opened = date.fromisoformat((value or '').strip())
    except ValueError:
        return None
    return opened.isoformat() if opened <= snapshot_date else None


def collect_facilities(folder,regions,gu_names,legal_names,legal,admin,bounds,snapshot_date):
    used={}
    unlocated=[]
    groups=collections.defaultdict(list)
    diagnostics=collections.Counter()
    with ZipFile(folder/'hira.bin') as z:
        names=z.namelist()
        for number in ('1.','2.'):
            name,=[n for n in names if n.startswith(number) and n.endswith('.csv')]
            with csv_member(z,name,'cp949') as f:
                for row in csv.DictReader(f):
                    kind=KINDS.get(row['종별코드명'])
                    if not kind: continue
                    coord=numbers(row['좌표(X)'],row['좌표(Y)'])
                    scope=gu_names.get((row['시도코드명'],row['시군구코드명']))
                    if not scope and (not coord or not in_envelopes(*coord,bounds)): continue
                    address_code=legal_names.get((scope,row['읍면동'].strip()))
                    if coord and not in_envelopes(*coord,bounds):
                        diagnostics['outsidePilotCoordinate']+=1
                        coord=None
                    point=Point(*coord) if coord else None
                    # A clearly incompatible address and point should not generate a nearby marker.
                    if point is not None and address_code in legal.shapes and legal.shapes[address_code].distance(point)>.002:
                        diagnostics['addressCoordinateConflict']+=1
                        point=coord=None
                    regional_legal=address_code or (legal.region(point,scope) if scope and point is not None else None)
                    regional_admin=admin.region(point,scope) if scope and point is not None else None
                    source_key=row['암호화요양기호']
                    if not source_key or source_key in used:raise ValueError('중복 또는 결측 기관 식별자')
                    record={'id':hashlib.sha256(source_key.encode()).hexdigest()[:20],
                            'name':row['요양기관명'].strip(),'kind':kind,'typeLabel':row['종별코드명'],
                            'openedOn':registered_opening(row['개설일자'], snapshot_date),
                            'coordinate':[round(v,6) for v in coord] if coord else None,
                            'address':row['주소'].strip(),'departments':[],'legalCode':regional_legal,'adminCode':regional_admin}
                    used[source_key]=record
                    for prefix,code in [('legal:',regional_legal),('dong:',regional_admin)]:
                        if code:
                            area=regions[prefix+code]
                            area['facilities'][kind]=area['facilities'].get(kind,0)+1
                            if not coord:area['unlocated']+=1
                    if coord:groups[tile(record['coordinate'])].append(record)
                    else:unlocated.append(record)
                    if scope:
                        diagnostics['pilotRecords']+=1
                        if not regional_legal: diagnostics['pilotMissingLegal']+=1
                        if not regional_admin: diagnostics['pilotMissingAdmin']+=1
                    else:diagnostics['neighborRecords']+=1
        name,=[n for n in names if n.startswith('5.') and '진료과목' in n]
        with csv_member(z,name,'cp949') as f:
            for row in csv.DictReader(f):
                item=used.get(row['암호화요양기호'])
                department=row['진료과목코드명'].strip()
                if item and department and department not in item['departments']:
                    item['departments'].append(department)
    if not any(v['kind']=='koreanClinic' for v in used.values()) or not any(v['kind']=='pharmacy' for v in used.values()):
        raise ValueError('빈 심평원 자료')
    return groups,unlocated,dict(diagnostics)


def collect_shops(folder,bounds):
    groups=collections.defaultdict(list)
    categories=[]
    seen=set()
    diagnostics=collections.Counter()
    west=min(b[0] for b in bounds);east=max(b[2] for b in bounds)
    south=min(b[1] for b in bounds);north=max(b[3] for b in bounds)
    with ZipFile(folder/'shops.bin') as z:
        for city in ('서울','경기','인천'):
            name,=[n for n in z.namelist() if '_'+city+'_' in n and n.endswith('.csv')]
            with csv_member(z,name,'utf-8-sig') as f:
                for row in csv.DictReader(f):
                    coord=numbers(row['경도'],row['위도'])
                    if not coord:
                        if row['시군구코드'].startswith(PILOT):diagnostics['pilotMissingCoordinate']+=1
                        continue
                    x,y=coord
                    if not (west<=x<=east and south<=y<=north and in_envelopes(x,y,bounds)):continue
                    uid=row['상가업소번호']
                    if not uid:raise ValueError('업소 번호 결측')
                    if uid in seen: continue
                    seen.add(uid)
                    category=row['상권업종대분류명'] or '기타'
                    if category not in categories:categories.append(category)
                    lon,lat=round(x,6),round(y,6)
                    groups[tile((lon,lat))].append([lon,lat,categories.index(category)])
    if not seen: raise ValueError('빈 상권 좌표')
    diagnostics['records']=len(seen)
    return groups,categories,dict(diagnostics)


def save_shards(groups,stage,base,prefix):
    files=[]
    for (x,y),items in sorted(groups.items()):
        filename=f'{prefix}/{x}-{y}.json'
        write_json(stage/filename,items)
        files.append({'file':base+'/'+filename,'bounds':[x/50,y/50,(x+1)/50,(y+1)/50],'count':len(items)})
    return files


def publish_snapshot(stage, target):
    # The dev server may have an open Windows handle on a staged directory.
    # Publish immutable files individually and switch index.json only after all succeed.
    target.mkdir(exist_ok=True)
    for src in stage.rglob('*.json'):
        dest=target/src.relative_to(stage)
        dest.parent.mkdir(exist_ok=True)
        if dest.exists() and filecmp.cmp(src,dest,shallow=False): continue
        tmp=dest.with_name('.'+uuid.uuid4().hex+'.tmp')
        try:
            shutil.copyfile(src,tmp)
            os.replace(tmp,dest)
        finally:
            tmp.unlink(missing_ok=True)


def run(folder,out):
    sources={name:source_info(folder,source) for name,source in [('facilities','hira'),('shops','shops'),
            ('populationLegal','pop-legal'),('populationAdmin','pop-admin')]}
    regions,gu_names,legal_names,legal,admin,bounds=init_geography()
    diagnostics={}
    for prefix,name,key in [('legal:','pop-legal','populationLegal'),('dong:','pop-admin','populationAdmin')]:
        diagnostics[key]=population(folder,name,prefix,regions,sources[key]['asOf'])
    snapshot_date = date.fromisoformat(sources['facilities']['asOf'])
    groups,missing,diagnostics['facilities']=collect_facilities(folder,regions,gu_names,legal_names,legal,admin,bounds,snapshot_date)
    shops,categories,diagnostics['shops']=collect_shops(folder,bounds)
    out.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='buja-clinic-') as temporary:
        stage=Path(temporary)
        write_json(stage/'regions.json',regions)
        write_json(stage/'unlocated.json',missing)
        manifest={'version':1,'status':'available','sources':sources,'coverageBounds':bounds,
                  'regionsFile':'regions.json','unlocatedFile':'unlocated.json','shopCategories':categories,
                  'unlocatedCount':len(missing),'diagnostics':diagnostics}
        manifest['shards']=save_shards(groups,stage,'@','facilities')
        manifest['shopShards']=save_shards(shops,stage,'@','shops')
        # Publish immutable files before atomically switching the index. A failed refresh keeps the old snapshot.
        digest=hashlib.sha256(json.dumps(manifest,sort_keys=True).encode())
        for p in sorted(stage.rglob('*.json')):
            digest.update(p.relative_to(stage).as_posix().encode());digest.update(p.read_bytes())
        base='v-'+digest.hexdigest()[:14]
        for shard in manifest['shards']+manifest['shopShards']:
            shard['file']=shard['file'].replace('@/',base+'/')
        for key in ('regionsFile','unlocatedFile'):manifest[key]=base+'/'+manifest[key]
        version_dir=out/base
        publish_snapshot(stage,version_dir)
        new_index=out/('.index-'+uuid.uuid4().hex+'.tmp')
        try:
            write_json(new_index,manifest)
            os.replace(new_index,out/'index.json')
        finally:
            new_index.unlink(missing_ok=True)
    print('Snapshot',base,'facilities',sum(len(v) for v in groups.values()),'unlocated',len(missing),'diagnostics',diagnostics)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input',type=Path,default=ROOT/'work'/'clinic-input')
    parser.add_argument('--output',type=Path,default=DATA/'clinic'/'core')
    args=parser.parse_args()
    run(args.input,args.output)

