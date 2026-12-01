"""Download the current active title-register archive from the public Architecture Hub."""
import json
from pathlib import Path
import re
from zipfile import ZipFile

import requests
from bs4 import BeautifulSoup

ROOT = Path(__file__).resolve().parents[1]
BASE = 'https://www.hub.go.kr'
LIST = BASE + '/portal/opn/lps/idx-lgcpt-pvsn-srvc-list.do'
OUTPUT = ROOT / 'work/building-use-input'


def download():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    with requests.Session() as session:
        page = session.get(LIST, params={'opnLgcptTaskSeCd':'03', 'pageCountPerPage':'30'}, timeout=40)
        page.raise_for_status()
        soup = BeautifulSoup(page.content, 'html.parser')
        button = soup.select_one('button[onclick*="fnDownloadPop(\'03\',\'0303\'"]')
        file_id = re.search(r"'(OPN[0-9]+)'", button['onclick'])[1]
        label = button.parent.select_one('button[onclick*="fnLgcptPop"]')['onclick']
        month = re.search(r'표제부\s*\((\d+)년\s*(\d+)월\)', label)
        period = f'{month[1]}-{int(month[2]):02}'
        archive = OUTPUT / f'ledger-{period}.zip'
        if archive.exists() and (OUTPUT / (archive.stem+'.json')).exists():
            return archive
        token = soup.select_one('input[name="_csrf"]')['value']
        headers = {'Referer':page.url, 'X-CSRF-TOKEN':token, 'X-Requested-With':'XMLHttpRequest',
                   'Accept':'application/json, text/javascript, */*; q=0.01'}
        def post(path, data, **kwargs):
            response = session.post(BASE+path, data={'_csrf':token,**data}, headers=headers, timeout=180, **kwargs)
            response.raise_for_status()
            return response
        keys = {'opnLgcptTaskSeCd':'03','opnTaskCd':'0303'}
        schema = post('/portal/opn/lps/idx-lgcpt-pvsn-srvc-popup.do', keys).json()
        post('/portal/opn/lps/idx-srvc-hstry-insert.do', {**keys,'opnPrcusePrpsCd':'1'})
        tmp = archive.with_suffix('.download')
        with post('/cmm/fms/fileOpnDown.do', {'srvrFileNm':file_id}, stream=True) as response, tmp.open('wb') as out:
            for chunk in response.iter_content(1024**2):
                out.write(chunk)
        with ZipFile(tmp) as zipped:
            print(period, tmp.stat().st_size, len(zipped.namelist()), flush=True)
        tmp.replace(archive)
        (OUTPUT / (archive.stem+'.json')).write_text(json.dumps({'period':period,'fields':[d['colLogicNm'] for d in schema]},ensure_ascii=False),encoding='utf-8')
        return archive


if __name__ == '__main__':
    print(download())
