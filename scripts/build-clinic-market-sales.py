"""Publish Seoul trade-area sales estimates for general and Korean medicine clinics."""
import argparse
import csv
import json
import re
import runpy
from pathlib import Path
from tempfile import NamedTemporaryFile

ROOT = Path(__file__).resolve().parents[1]
SOURCE = 'https://data.seoul.go.kr/dataList/OA-15572/S/1/datasetView.do'
INDUSTRIES = {'CS200006': '일반의원', 'CS200008': '한의원'}


def extract(path):
    with path.open('rb') as stream:
        try:
            stream.readline().decode('utf-8-sig')
            encoding = 'utf-8-sig'
        except UnicodeDecodeError:
            encoding = 'cp949'
    period, observations = '', {}
    with path.open(encoding=encoding, newline='') as stream:
        for row in csv.DictReader(stream):
            quarter = row['기준_년분기_코드']
            if not re.fullmatch(r'20\d{2}[1-4]', quarter):
                raise ValueError('공표 분기 형식 변경')
            period = max(period, quarter)
            industry = row['서비스_업종_코드']
            if industry not in INDUSTRIES:
                continue
            code, won = row['상권_코드'], row['당월_매출_금액']
            name, area_type = row['상권_코드_명'], row['상권_구분_코드_명']
            if not code or not name or not area_type or not won.isdecimal() or row['서비스_업종_코드_명'] != INDUSTRIES[industry]:
                raise ValueError(f'{quarter}/{code}/{industry} 항목·업종명·금액 확인 필요')
            identity, amounts = observations.setdefault(code, {}).setdefault(quarter, ((name, area_type), {}))
            if identity != (name, area_type) or industry in amounts:
                raise ValueError(f'{quarter}/{code}/{industry} 상권 불일치 또는 중복')
            amounts[industry] = int(won)
    if not period:
        raise ValueError('공표 분기 누락')
    previous_year = int(period[:4]) - 1
    areas = {}
    for code, by_period in observations.items():
        identity = by_period[max(by_period)][0]
        history = {}
        for quarter, (names, amounts) in by_period.items():
            if names != identity or int(quarter[:4]) < previous_year:
                continue
            for industry, won in amounts.items():
                history.setdefault(industry, {})[quarter] = won
        if history:
            areas[code] = [*identity, history]
    covered = {industry for _, _, history in areas.values() for industry, values in history.items() if period in values}
    if covered != INDUSTRIES.keys():
        raise ValueError('최신 공표 분기에 일반의원·한의원 중 한 업종 이상의 자료가 없습니다.')
    return {'latestQuarter': period, 'period': f'{period[:4]}년 {period[4]}분기', 'source': SOURCE, 'areas': areas}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--download', action='store_true')
    args = parser.parse_args()
    source = ROOT/'work/clinic-footfall-input/medical-market-sales.csv'
    if args.download:
        import requests
        download = runpy.run_path(str(ROOT/'scripts/context-clinic-fetch.py'))['download_seoul']
        source.parent.mkdir(parents=True, exist_ok=True)
        with requests.Session() as session, NamedTemporaryFile(dir=source.parent, delete=False) as cached:
            cached.write(download(session, 'OA-15572'))
            path = Path(cached.name)
        data = extract(path)
        path.replace(source)
    else:
        data = extract(source)
    output = ROOT/'src/clinic-market-sales-data.json'
    with NamedTemporaryFile(dir=output.parent, mode='w', encoding='utf-8', newline='\n', delete=False) as tmp:
        json.dump(data, tmp, ensure_ascii=False, separators=(',', ':'), sort_keys=True)
        tmp.write('\n')
    Path(tmp.name).replace(output)
    print(data['period'], len(data['areas']))


if __name__ == '__main__':
    main()
