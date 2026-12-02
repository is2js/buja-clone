"""Build the Gimhae station facts from the five official CSVs (see docs/gimhae-transit.md)."""
import argparse
import calendar
import csv
import io
import json
import os
import tempfile
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STATIONS = {'가야대': 'gayadae', '장신대': 'jangsin', '연지공원': 'yeonji', '수로왕릉': 'suro'}
PORTAL = 'https://www.data.go.kr/data/'


def read_rows(directory, file_id):
    raw = (directory / (file_id + '.csv')).read_bytes()
    try:
        text = raw.decode('utf-8-sig')
    except UnicodeDecodeError:
        text = raw.decode('cp949')
    return list(csv.DictReader(io.StringIO(text)))


def light_rail_counts(rows, year):
    first = date(year, 1, 1)
    year_days = 366 if calendar.isleap(year) else 365
    days = {first + timedelta(days=i) for i in range(year_days)}
    totals = defaultdict(dict)
    for row in rows:
        name = row['역사명'].strip()
        day = date.fromisoformat(row['영업일자'])
        if name not in STATIONS or day.year != year:
            continue
        direction = row['분류'].strip()
        value = int(row['합계'].replace(',', ''))
        records = totals[name, direction]
        if direction not in ('승차', '하차') or day in records or value < 0:
            raise ValueError(f'{name} {day} 승하차 구분·수치·중복 확인 필요')
        records[day] = value
    result = {}
    for name in STATIONS:
        boarded, alighted = totals[name, '승차'], totals[name, '하차']
        if set(boarded) != days or set(alighted) != days:
            raise ValueError(f'{name} 승하차 원자료에 누락일이 있습니다')
        result[name] = (sum(boarded.values()), sum(alighted.values()))
    return result


def traffic(boarded, alighted, year, source, scope):
    total = boarded + alighted
    return {'period': f'{year}년', 'daily': round(total / (366 if calendar.isleap(year) else 365)),
            'boarded': boarded, 'alighted': alighted, 'total': total, 'scope': scope, 'sourceId': source}


def position(row):
    lat, lng = float(row['위도']), float(row['경도'])
    if not (35.1 < lat < 35.4 and 128.6 < lng < 129.0):
        raise ValueError('김해시 범위를 벗어난 좌표')
    return {'lat': lat, 'lng': lng}


def build(directory, year, station_date, checked):
    if date(year, 12, 31) > checked or station_date > checked:
        raise ValueError('원천 기준일과 조사일 확인 필요')
    lrt = read_rows(directory, '15033339')
    counts = light_rail_counts(read_rows(directory, '15105181'), year)
    stations = []
    for name, site_id in STATIONS.items():
        row, = (r for r in lrt if r['역사명'].split('(')[0].strip() == name)
        stations.append({'id': site_id, 'name': name+'역', 'line': '부산김해경전철', **position(row),
                         'address': row['도로명주소'].strip(), 'positionSourceId': 'lrt-stations',
                         'positionAsOf': station_date.isoformat(),
                         'traffic': traffic(*counts[name], year, 'lrt-traffic', '경전철 승차·하차 합계')})

    station, = (r for r in read_rows(directory, '15139211')
                if r['시설명'] == '진영역' and r['시설구분명'] == '역사'
                and r['소재지도로명주소'] == '경상남도 김해시 진영읍 김해대로 809')
    korail, = (r for r in read_rows(directory, '15029727') if r['역명'].strip() == '진영')
    if korail['단위'] != '명':
        raise ValueError('코레일 수송 인원 단위 확인 필요')
    onboard, offboard = (int(korail[k].replace(',', '')) for k in ('승차인원', '하차인원'))
    if min(onboard, offboard) < 0:
        raise ValueError('코레일 수송 인원 음수')
    stations.append({'id': 'jinyeong', 'name': '진영역', 'line': '경전선 KTX', **position(station),
                     'address': station['소재지도로명주소'], 'positionSourceId': 'station-premises',
                     'positionAsOf': station['데이터기준일자'],
                     'traffic': traffic(onboard, offboard, year, 'korail-traffic', '진영역 간선여객 전체 · KTX 포함')})
    school, = (r for r in read_rows(directory, '15159184') if r['학교ID'] == 'B000007654'
               and r['학교명'] == '김해신명초등학교' and r['운영상태'] == '운영')
    if max(date.fromisoformat(r['데이터기준일자']) for r in (school, station)) > checked:
        raise ValueError('학교·시설 기준일이 조사일보다 늦음')
    sources = [
        ('lrt-stations', '김해시 경전철 역사 현황', PORTAL+'15033339/fileData.do', station_date.isoformat()),
        ('lrt-traffic', '김해시 경전철 역사별 시간대별 승하차 인원', PORTAL+'15105181/fileData.do', f'{year}-12-31'),
        ('korail-traffic', '한국철도공사 역별 승하차 현황', PORTAL+'15029727/fileData.do', f'{year}-12-31'),
        ('station-premises', '김해시서부보건소 소독의무대상시설 · 진영역 역사', PORTAL+'15139211/standard.do', station['데이터기준일자']),
        ('school', '한국교육시설안전원 초중등학교위치', PORTAL+'15159184/fileData.do', school['데이터기준일자']),
    ]
    return {'checkedOn': checked.isoformat(), 'stations': stations,
            'school': {'name': school['학교명'], 'address': school['소재지도로명주소'], **position(school),
                       'sourceId': 'school', 'asOf': school['데이터기준일자']},
            'sources': [{'id': key, 'name': label, 'url': url, 'asOf': stamp} for key, label, url, stamp in sources]}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input', type=Path, default=ROOT/'work/gimhae-transit')
    parser.add_argument('--output', type=Path, default=ROOT/'src/gimhae-transit.json')
    parser.add_argument('--year', type=int, required=True, help='코레일 연간 파일과 경전철 데이터의 공통 관측 연도')
    parser.add_argument('--station-date', type=date.fromisoformat, required=True, help='김해시 경전철 역사 CSV 배포 기준일')
    parser.add_argument('--checked-on', type=date.fromisoformat, required=True)
    args = parser.parse_args()
    data = build(args.input, args.year, args.station_date, args.checked_on)
    with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', newline='\n', dir=args.output.parent,
                                     delete=False) as file:
        json.dump(data, file, ensure_ascii=False, indent=2)
        file.write('\n')
    try:
        os.replace(file.name, args.output)
    finally:
        Path(file.name).unlink(missing_ok=True)
