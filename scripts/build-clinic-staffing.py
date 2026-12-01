"""Extract HIRA registered staffing for the existing map and opening-guide clinics."""
import argparse
import csv
import hashlib
import io
import json
import re
import tempfile
from datetime import date
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
CORE = ROOT / 'public/data/clinic/core'
ROLES = ('일반의', '인턴', '레지던트', '전문의')
MEDICAL_KINDS = {'clinic', 'hospital', 'koreanClinic', 'koreanHospital'}
SOURCE = 'https://www.data.go.kr/data/15051059/fileData.do'


def read(path):
    return json.loads(path.read_bytes())


def save(path, value):
    with tempfile.NamedTemporaryFile(dir=path.parent, mode='w', encoding='utf-8', newline='\n', delete=False) as out:
        json.dump(value, out, ensure_ascii=False, separators=(',', ':'), allow_nan=False)
        out.write('\n')
    Path(out.name).replace(path)


def counts(row, field):
    values = [row[f'{field}{role} 인원수'].strip() for role in ROLES]
    if any(v and not v.isdecimal() for v in values):
        raise ValueError(f'{field} 인원수 형식 변경')
    if not all(values):
        return None
    return sum(map(int, values))


def build(folder, guide_path):
    directory = guide_path.parent
    guide = read(guide_path)
    manifest = read(CORE / 'index.json')
    date_match = re.search(r'_(\d{8})$', read(folder / 'hira.meta.json')['name'])
    if not date_match:
        raise ValueError('심평원 기준일 미확인')
    stamp = date_match[1]
    as_of = date(int(stamp[:4]), int(stamp[4:6]), int(stamp[6:])).isoformat()
    guide_source, = (s for s in guide['sources'] if s['id'] == 'hira')
    if guide_source['asOf'] != as_of or manifest['sources']['facilities']['asOf'] != as_of:
        raise ValueError('기관 목록과 인력 통계의 기준일이 다릅니다.')
    sites = guide['sites'] + guide['comparisonSites']
    wanted = {}

    def remember(row):
        if row['kind'] not in MEDICAL_KINDS:
            return
        key, pair = row['id'], (row['name'], row['typeLabel'])
        if not re.fullmatch(r'[0-9a-f]{20}', key) or wanted.setdefault(key, pair) != pair:
            raise ValueError('기관키가 식별하는 기관명이나 종별이 모호합니다.')

    for shard in manifest['shards']:
        for row in read(CORE / shard['file']):
            remember(row)
    for site in sites:
        for row in site['nearby']:
            remember(row)

    staffing = {}
    with ZipFile(folder / 'hira.bin') as archive:
        member, = (n for n in archive.namelist() if n.startswith('1.') and n.endswith('.csv'))
        with io.TextIOWrapper(archive.open(member), encoding='cp949', newline='') as file:
            for row in csv.DictReader(file):
                key = hashlib.sha256(row['암호화요양기호'].encode()).hexdigest()[:20]
                if key not in wanted:
                    continue
                if key in staffing or wanted[key] != (row['요양기관명'].strip(), row['종별코드명'].strip()):
                    raise ValueError('심평원 기관키 중복 또는 기관명·종별 불일치')
                staffing[key] = [counts(row, '한방'), counts(row, '의과')]
    if set(wanted) != set(staffing):
        raise ValueError('기관을 전부 대조하지 못해 기존 산출물을 보존합니다.')

    rings = {}
    for site in sites:
        rings[site['id']] = {}
        for radius in ('500', '1000'):
            groups = {}
            for group in ('korean', 'western'):
                ids = [r['id'] for r in site['nearby'] if r['meters'] <= int(radius) and
                       (r['kind'] == 'koreanClinic' if group == 'korean' else
                        r['kind'] == 'clinic' and (r['orthopedics'] or r['pain']))]
                expected = site['rings'][radius]['korean' if group == 'korean' else 'musculoskeletal']
                if len(ids) != expected or len(set(ids)) != len(ids):
                    raise ValueError(f'{site["id"]} {radius}m {group}: 기존 기관 수와 일치하지 않습니다.')
                known = [staffing[i][0 if group == 'korean' else 1] for i in ids]
                known = [n for n in known if n is not None]
                groups[group] = {'facilities':len(ids), 'known':len(known),
                                 'practitioners':sum(known) if known or not ids else None}
            rings[site['id']][radius] = groups
    meta = {'asOf':as_of, 'sourceUrl':SOURCE}
    save(directory / 'clinic-staffing-data.json', {**meta, 'byId':dict(sorted(staffing.items()))})
    save(directory / 'opening-guide/staffing-rings.json', {**meta, 'sites':rings})
    print(f'{as_of}: {len(staffing):,} providers, {len(rings)} candidates')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input', type=Path, default=ROOT / 'work/clinic-input')
    parser.add_argument('--guide', type=Path, default=ROOT / 'src/opening-guide-data.json')
    args = parser.parse_args()
    build(args.input, args.guide)
