"""Rebuild 100-m commercial cells and per-building visit evidence for Gimhae and Namhae."""
import csv
import io
import math
import re
import runpy
from collections import defaultdict
from pathlib import Path
from zipfile import ZipFile

from pyproj import Transformer

ROOT = Path(__file__).resolve().parents[1]
common = runpy.run_path(str(ROOT/'scripts/build-regional-properties.py'))
rank = runpy.run_path(str(ROOT/'scripts/build-recommended-buildings.py'))
read, save = common['read'], common['save']
CITIES = common['CITIES']
LIFE = ('소매','수리·개인','교육')
PROJECT = Transformer.from_crs('EPSG:4326','EPSG:5179',always_xy=True).transform


def cell100(p):
    x,y = PROJECT(*p)
    return str(math.floor(x/100))+'-'+str(math.floor(y/100))


def address_key(s):
    match = common['ROAD'].match(s.strip())
    # Title addresses can put the eup/myeon in parentheses; conservatively exclude
    # the entire city-road-number combination when a competing office is registered.
    return (match[2],match[3]) if match else None


def read_streets():
    clusters = {c:defaultdict(list) for c in CITIES.values()}
    business = {c:defaultdict(list) for c in CITIES.values()}
    missing = defaultdict(int)
    seen = set()
    with ZipFile(ROOT/'work/clinic-input/shops.bin') as z:
        member, = [n for n in z.namelist() if '_경남_' in n and n.endswith('.csv')]
        with io.TextIOWrapper(z.open(member),encoding='utf-8-sig',newline='') as f:
            for r in csv.DictReader(f):
                city = CITIES.get(r['시군구코드'])
                if city is None:
                    continue
                uid = r['상가업소번호'].strip()
                if not uid or uid in seen:
                    raise ValueError('상가업소번호 누락 또는 중복')
                seen.add(uid)
                p = rank['point'](r,'경도','위도')
                if not p or not re.fullmatch(r'\d{10}',r['법정동코드']):
                    missing[city]+=1
                    continue
                cat = r['상권업종대분류명'].strip()
                clusters[city][(cell100(p),r['법정동코드'])].append((p,cat,r['도로명주소'].strip()))
                if cat in LIFE:
                    business[city][rank['cell'](p)].append((p,1))
    summaries={}
    for city,cells in clusters.items():
        entries=[]
        for (key,code),rows in sorted(cells.items()):
            counts = [sum(cat==kind for _,cat,_ in rows) for kind in LIFE]
            if not sum(counts):
                continue
            # Centre is a real shop address point closest to the mean of the cell observations.
            center = [sum(p[i] for p,_,_ in rows)/len(rows) for i in (0,1)]
            actual,_,address = min(rows,key=lambda r:(rank['distance'](center,r[0]),r[2],r[0]))
            entries.append([key,code,round(actual[0],6),round(actual[1],6),address,len(rows),*counts])
        if not entries:
            raise ValueError(city+' 생활업종 수록 격자 누락')
        summaries[city] = entries
    return summaries,business,dict(missing)


def building_profiles(city,properties,details,business,clinics,others):
    staff = clinics['facilities']
    occupied = {'koreanClinic':set(),'clinic':set()}
    for row in staff:
        occupied[row['kind']].add(address_key(row['address']))
    for row in others:
        if row['kind']=='한방병원':
            occupied['koreanClinic'].add(address_key(row['address']))
    med, homes = defaultdict(list),defaultdict(list)
    for r in staff:
        if r.get('coordinate'):
            p=r['coordinate']
            med[rank['cell'](p)].append((p,r['kind']))
    for _,_,lon,lat,units,_ in properties['items']:
        p=lon,lat
        homes[rank['cell'](p)].append((p,units))
    result={}
    for uid,name,addr,lon,lat,_,status,_ in properties['premises']:
        if status!='first':
            continue
        key,info = address_key(addr),details[uid]
        if not key or any(rank['NON_CLINIC'].search(text) for text in (name,info['wing'],info['otherUse'])):
            continue
        p=lon,lat
        units=list(rank['nearby'](homes,p,500))
        if not units:
            continue
        daily=sum(rank['nearby'](business,p,250))
        if not daily:
            continue
        nearby=list(rank['nearby'](med,p,500))
        result[uid]=[cell100(p),sum(units),len(units),nearby.count('koreanClinic'),nearby.count('clinic'),daily,
                     key in occupied['koreanClinic'],key in occupied['clinic'],info['wing'],info['otherUse'],info['floors']]
    return result


def main():
    properties = {c:read(ROOT/f'src/regional-guide/{c}-properties.json') for c in CITIES.values()}
    clinics = {c:read(ROOT/f'src/{c}-clinics.json') for c in CITIES.values()}
    other = read(ROOT/'src/regional-guide/medical-context.json')
    meta = read(ROOT/'work/clinic-input/shops.meta.json')
    (period,)={p['sources']['ledger']['asOf'] for p in properties.values()}
    (shop_day,)={p['sources']['shops']['asOf'] for p in properties.values()}
    (med_day,)={c['source']['asOf'] for c in clinics.values()}
    if not meta['name'].endswith(shop_day.replace('-','')) or other['source']['asOf']!=med_day:
        raise ValueError('의료기관/상가 분기를 먼저 동기화하세요.')
    titles={row[0] for p in properties.values() for row in p['premises'] if row[6]=='first'}
    ledger=rank['ledger_details'](titles,period)
    cells,business,missing=read_streets()
    output={'asOf':shop_day,'medicalAsOf':med_day,'ledgerAsOf':period,'lifeCategories':LIFE,'regions':{}}
    for city,p in properties.items():
        profile=building_profiles(city,p,ledger,business[city],clinics[city],other['regions'][city]['nearby'])
        if not profile:
            raise ValueError(city+' 확인된 방문 후보가 없음')
        output['regions'][city]={'cells':cells[city],'profiles':profile,'missingShopPoints':missing.get(city,0),
            'directUnknown':clinics[city]['coverage']['unknownClinicDepartments'],'missingMedicalPoints':clinics[city]['coverage']['missingCoordinates']}
        print(city,len(cells[city]),'blocks;',len(profile),'buildings before exclusion for the selected practice')
    save(ROOT/'src/regional-guide/street-review.json',output)


if __name__=='__main__':
    main()
