"""Build a same-period rail-usage snapshot for opening-guide sites.

Install requests and beautifulsoup4. --download refreshes the untracked source cache.
"""
import argparse
import csv
import io
import json
import re
import tempfile
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

from bs4 import BeautifulSoup
import requests

ROOT = Path(__file__).resolve().parents[1]
SEOUL_URL = 'https://data.seoul.go.kr/dataList/OA-12914/F/1/datasetView.do'
STCIS_URL = 'https://stcis.go.kr/pivotIndi/wpsPivotIndicator.do?siteGb=P&indiClss=IC03&indiSel=IC0308'
SEOUL = {'id': 'seoul-transit', 'label': '서울특별시 지하철호선별 역별 승하차 인원 정보', 'url': SEOUL_URL,
         'note': '교통카드 일별 승차·하차 합계. 원자료 분당선은 수인분당선으로 연결.'}
STCIS = {'id': 'molit-stcis', 'label': '국토교통부 교통카드빅데이터 통합정보시스템 정류장별 이용량',
         'url': 'https://www.data.go.kr/data/15071607/fileData.do', 'queryUrl': STCIS_URL,
         'note': '철도 정류장ID별 시간대 승차·하차 합계. 환승·왕복 이용자의 중복 제거 자료 없음.'}
SEOUL_LINES = {'분당선': '수인분당선', '경강선': '경강선', '2호선': '2호선', '3호선': '3호선',
               '7호선': '7호선', '9호선': '9호선'}
# Ticketing station IDs are line-specific. The report must ALSO match the expected name and line.
# A station's operator-assigned district can differ from the district of the site's reference point.
STCIS_STOPS = {
    '4319': ('광교', '41117'), '4318': ('광교중앙', '41117'), '4317': ('상현', '41465'),
    '4316': ('성복', '41465'), '4315': ('수지구청', '41465'), '4314': ('동천', '41465'),
    '4313': ('미금', '41135'), '4312': ('정자', '41135'), '4311': ('판교', '41135'),
    '4310': ('청계산입구', '11650'), '4309': ('양재시민의숲', '11650'), '4308': ('양재', '11650'),
    '4307': ('강남', '11680'), '4306': ('신논현', '11680'), '4305': ('논현', '11680'),
    '4304': ('신사', '11680'), '9008': ('성남', '41135'),
}
SEOUL_DOWNLOAD = 'https://datafile.seoul.go.kr/bigfile/iot/inf/nio_download.do'
STCIS_BASE = 'https://stcis.go.kr/pivotIndi/'


def read_csv(raw):
    try:
        text = raw.decode('utf-8-sig')
    except UnicodeDecodeError:
        text = raw.decode('cp949')
    reader = csv.DictReader(io.StringIO(text, newline=''))
    if not {'사용일자', '노선명', '역명', '승차총승객수', '하차총승객수'} <= set(reader.fieldnames or []):
        raise ValueError('서울시 CSV 머리글 변경')
    return reader


def download_seoul(directory, months):
    with requests.Session() as session:
        page = session.get(SEOUL_URL, timeout=40)
        page.raise_for_status()
        soup = BeautifulSoup(page.content, 'html.parser')
        form = {node['name']: node.get('value', '') for node in soup.select('#frmFile input[name]')}
        for month in months:
            name = f'CARD_SUBWAY_MONTH_{month}.csv'
            link = soup.find('span', title=name)
            match = re.fullmatch(r"javascript:downloadFile\('(\d+)'\);?", link.get('onclick', '') if link else '')
            if not match:
                raise ValueError(name + ' 공식 다운로드 항목 미확인')
            response = session.post(SEOUL_DOWNLOAD, params={'useCache': 'false'}, data={**form, 'seq': match[1]},
                                    headers={'Referer': SEOUL_URL}, timeout=60)
            response.raise_for_status()
            read_csv(response.content)
            (directory / name).write_bytes(response.content)


def collect_seoul(directory, months, dates, wanted):
    days = {d.replace('-', '') for d in dates}
    daily = defaultdict(dict)
    for month in months:
        filename = f'CARD_SUBWAY_MONTH_{month}.csv'
        for row in read_csv((directory / filename).read_bytes()):
            day = row['사용일자']
            key = SEOUL_LINES.get(row['노선명']), row['역명'].split('(')[0].strip()
            if day not in days or key not in wanted:
                continue
            if not day.startswith(month) or day in daily[key]:
                raise ValueError(f'{filename}: 날짜 오류 또는 중복 {key} {day}')
            counts = [row[c] for c in ['승차총승객수', '하차총승객수']]
            if not all(s.isdecimal() for s in counts):
                raise ValueError(f'{filename}: 승하차 수 확인 필요 {key}')
            daily[key][day] = sum(map(int, counts))
    result = {}
    for key, counts in daily.items():
        if set(counts) != days:
            raise ValueError(f'{key}: 조회 기간 일자 누락 {len(counts)} / {len(days)}')
        result[key] = {'count': sum(counts.values()), 'sourceId': SEOUL['id']}
    return result


def form_values(metadata, start, end, code, district):
    # Mirror the public daily-usage form, including its unselected filters.
    empty_fields = ('zoneSd zoneSgg zoneEmd zoneDstrct selectZoneSd selectZoneSgg tcboId excclcAreaCd '
                    'routeId routeSdCd routeSggCd sttnIdGrp sttnSdCd searchODAreaGubun searchODAreaGubun_2 '
                    'searchStgptZoneSd searchStgptZoneSgg searchStgptZoneEmd searchAlocZoneSd '
                    'searchAlocZoneSgg searchAlocZoneEmd').split()
    keys = ('indiCd indiNm pgngYn daybyTblNm mnbyTblNm yrbyTblNm dstrctTblNm mnbyDstrctTblNm yrbyDstrctTblNm').split()
    return {**dict.fromkeys(empty_fields, ''), **{k: metadata.get(k) or '' for k in keys},
            'siteGb': 'P', 'searchDateGubun': '3', 'searchFromYear': start[:4], 'searchToYear': end[:4],
            'searchFromMonth': start[:7], 'searchToMonth': end[:7], 'searchFromDay': start,
            'searchFromDayDD': start.replace('-', ''), 'searchToDay': end, 'tcboIdSttn': '08',
            'excclcAreaCdSttn': '11100', 'sttnId': code, 'sttnSggCd': district,
            'rdStgptSel': 'Y', 'rdAlocSel': 'Y'}


def stcis_filename(start, end, code):
    return f'{start}_{end}_{code}.html'


def parse_station(raw, code, dates):
    soup = BeautifulSoup(raw, 'html.parser')
    tables = soup.select('table.main_tb table')
    if len(tables) != 4:
        raise ValueError(f'STCIS {code}: 조회표 미수신')
    def rows(table):
        return [[c.get_text(strip=True) for c in tr.find_all(['td', 'th'])] for tr in table.select('tr')]
    header = rows(tables[1])
    hours = [f'{n % 24:02}' for n in range(4, 28)]
    if header != [hours, ['승차', '하차'] * 24]:
        raise ValueError(f'STCIS {code}: 시간대·항목 변경')
    labels, values = rows(tables[2]), rows(tables[3])
    if len(labels) != len(dates) or len(values) != len(dates):
        raise ValueError(f'STCIS {code}: 날짜 수 불일치 ({len(labels)}개)')
    official, _, reported_code, _ = labels[0]
    name, _ = STCIS_STOPS[code]
    expected_line = 'GTX-A' if code == '9008' else '신분당선'
    # Do not treat a station of the same name on another line as equivalent.
    title = re.fullmatch(r'(.+?)\s*\[([^\]]+)\]', official)
    if not title or title[1].split('(')[0].strip() != name or reported_code != code:
        raise ValueError(f'STCIS {code}: 대상 역 불일치 {official} {reported_code}')
    if title[2] != expected_line:
        raise ValueError(f'STCIS {code}: 대상 노선 불일치 {official}')
    if [r[-1].split('(')[0] for r in labels] != dates:
        raise ValueError(f'STCIS {code}: 날짜 중복 또는 누락')
    total = 0
    for cells in values:
        if len(cells) != 48 or not all(re.fullmatch(r'(?:\d+|\d{1,3}(?:,\d{3})+)', v) for v in cells):
            raise ValueError(f'STCIS {code}: 시간대별 값 누락')
        total += sum(int(v.replace(',', '')) for v in cells)
    return (expected_line, name), {'count': total, 'sourceId': STCIS['id'], 'stationId': code}


def download_stcis(directory, dates):
    start, end = dates[0], dates[-1]
    with requests.Session() as session:
        session.headers.update({'Referer': STCIS_URL, 'X-Requested-With': 'XMLHttpRequest'})
        session.get(STCIS_URL, timeout=30).raise_for_status()
        response = session.post(STCIS_BASE + 'indiInfoAjax.do',
                                data={'siteGb': 'P', 'indiClss': 'IC03', 'indiSel': 'IC0308'}, timeout=30)
        response.raise_for_status()
        metadata = response.json()['listIndiInfo']
        for code, (_, district) in STCIS_STOPS.items():
            form = form_values(metadata, start, end, code, district)
            report = session.post(STCIS_BASE + 'indicatorAjax.do', data=form, timeout=40)
            report.raise_for_status()
            parse_station(report.content, code, dates)
            (directory / stcis_filename(start, end, code)).write_bytes(report.content)


def build(sites, dates, counts):
    days = len(dates)
    def mean(total):
        return (2 * total + days) // (2 * days)
    output = {'period': f'{dates[0]}~{dates[-1]}', 'days': days, 'sources': [SEOUL, STCIS], 'sites': {}}
    for site in sites:
        name = site['name'].removesuffix('역')
        lines, missing, total = [], [], 0
        for line in site['lines']:
            observation = counts.get((line, name))
            if observation is None:
                missing.append(line)
                continue
            total += observation['count']
            fields = {k: v for k, v in observation.items() if k != 'count'}
            lines.append({'name': line, 'dailyEvents': mean(observation['count']), **fields})
        state = 'not-applicable' if not site['lines'] else 'unavailable' if not lines else 'partial' if missing else 'available'
        output['sites'][site['id']] = {'name': site['name'], 'coordinate': site['coordinate'],
                                      'status': state, 'dailyEvents': mean(total) if lines else None,
                                      'lines': lines, 'missingLines': missing}
    return output


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--start', default='2026-10-18', help='첫 조회일 YYYY-MM-DD')
    cli.add_argument('--end', default='2026-10-31', help='마지막 조회일 YYYY-MM-DD')
    cli.add_argument('--download', action='store_true')
    cli.add_argument('--input', type=Path, default=ROOT/'work/station-traffic-input')
    cli.add_argument('--output', type=Path, default=ROOT/'src/opening-guide/station-traffic.json')
    args = cli.parse_args()
    start, end = date.fromisoformat(args.start), date.fromisoformat(args.end)
    days = (end - start).days + 1
    if not 1 <= days <= 14:
        cli.error('STCIS 일별 조회는 한 번에 1~14일을 지정하세요.')
    dates = [(start + timedelta(days=i)).isoformat() for i in range(days)]
    months = sorted({d[:7].replace('-', '') for d in dates})
    if args.download:
        args.input.mkdir(parents=True, exist_ok=True)
        download_seoul(args.input, months)
        download_stcis(args.input, dates)
    data = json.loads((ROOT/'src/opening-guide-data.json').read_text(encoding='utf-8'))
    sites = data['sites'] + data['comparisonSites']
    wanted = {(line, site['name'].removesuffix('역')) for site in sites for line in site['lines']}
    counts = collect_seoul(args.input, months, dates, wanted)
    for code in STCIS_STOPS:
        raw = (args.input / stcis_filename(dates[0], dates[-1], code)).read_bytes()
        key, stats = parse_station(raw, code, dates)
        if key in counts:
            raise ValueError(f'{key}: 같은 역·노선 중복 집계')
        counts[key] = stats
    output = build(sites, dates, counts)
    if any(v['status'] not in ['available', 'not-applicable'] for v in output['sites'].values()):
        raise ValueError('일부 후보 원자료 미확인, 기존 결과 보존')
    with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', newline='\n', dir=args.output.parent, delete=False) as handle:
        json.dump(output, handle, ensure_ascii=False, indent=2)
        handle.write('\n')
    Path(handle.name).replace(args.output)
    print(output['period'], len(counts), '개 역·노선,', len(sites), '개 후보')


if __name__ == '__main__':
    main()
