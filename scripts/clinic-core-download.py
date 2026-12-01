"""Download public snapshots using the portal's normal no-key download flow."""
import argparse
import concurrent.futures
import http.cookiejar
import json
from pathlib import Path
import re
import shutil
from urllib import parse, request
import tempfile

ROOT = Path(__file__).resolve().parents[1]
PORTAL = 'https://www.data.go.kr'
SOURCES = {'hira':'15051059', 'pop-admin':'15097972', 'pop-legal':'15099158', 'shops':'15083033',
           'households-legal':'15099159'}


def download(source, directory):
    data_id = SOURCES[source]
    session = request.build_opener(request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    session.addheaders = [('User-Agent','Mozilla/5.0'), ('Accept','text/html,*/*')]
    page = PORTAL + '/data/' + data_id + '/fileData.do'
    with session.open(page, timeout=60) as response:
        html = response.read().decode('utf-8')
    args = re.search(r"fn_fileDataDown\('"+data_id+r"',\s*'([^']+)',\s*'([^']*)',\s*'(\d+)'", html)
    if not args:
        raise ValueError('다운로드 버튼을 확인할 수 없습니다: ' + source)
    detail, attachment, serial = args.groups()
    query = {'publicDataPk':data_id,'publicDataDetailPk':detail,'atchFileId':attachment,
             'fileDetailSn':serial,'publicDataTyCode':'PR0051'}
    with session.open(PORTAL+'/tcs/dss/selectFileDataDownload.do?'+parse.urlencode(query), timeout=60) as res:
        meta = json.load(res)
    if not meta.get('status'):
        raise ValueError(source + ' 메타데이터 다운로드 실패')
    record = meta['dataSetFileDetailInfo']
    name = record['dataNm']
    token = {'atchFileId':meta['atchFileId'], 'fileDetailSn':meta['fileDetailSn']}
    with session.open(PORTAL+'/cmm/cmm/check-limit.json', parse.urlencode(token).encode(), timeout=60) as res:
        if json.load(res).get('needCaptcha'):
            raise ValueError('다운로드 확인이 필요합니다. 포털에서 원본을 직접 내려받으세요.')
    directory.mkdir(parents=True, exist_ok=True)
    with session.open(PORTAL+'/cmm/cmm/fileDownload.do?'+parse.urlencode({**token,'dataNm':name}),timeout=180) as res:
        if 'html' in res.headers.get('Content-Type',''):
            raise ValueError('원본 파일 대신 HTML이 응답했습니다: '+source)
        with tempfile.NamedTemporaryFile(dir=directory, delete=False) as f:
            tmp = Path(f.name)
            try:
                shutil.copyfileobj(res, f)
            except BaseException:
                f.close()
                tmp.unlink(missing_ok=True)
                raise
    tmp.replace(directory/(source+'.bin'))
    (directory/(source+'.meta.json')).write_text(json.dumps({'dataset':data_id,'name':name,'url':page},
                                                           ensure_ascii=False),encoding='utf-8')
    print(source, name, (directory/(source+'.bin')).stat().st_size, flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('sources', nargs='*', help=', '.join(SOURCES))
    parser.add_argument('--output', type=Path, default=ROOT/'work'/'clinic-input')
    arguments = parser.parse_args()
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        jobs = [pool.submit(download, s, arguments.output) for s in arguments.sources or SOURCES]
        for job in concurrent.futures.as_completed(jobs):
            job.result()

