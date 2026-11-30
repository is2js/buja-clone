"""Fetch the public download behind each official portal's CSV / XLSX button.
The transform can also be run with files downloaded manually. No API keys.
"""
import argparse
import csv
import io
import json
import os
import re
import tempfile
from pathlib import Path

import requests
from bs4 import BeautifulSoup

ROOT = Path(__file__).resolve().parents[1]
DATA = "https://www.data.go.kr"
GG = "https://data.gg.go.kr"
GG_ID = "N9U1IT30H9BAN9DGRE3738304208"
GG_PARKING = "JHB0Z0DW2XWE342WQLR312739290"
RAIL = "https://openapi.kric.go.kr/rips/dataset/download.file?type=filedata&id=32&operation=1"


def request(session, method, url, **kwargs):
    response = session.request(method, url, timeout=(20, 150), **kwargs)
    response.raise_for_status()
    return response


def download_bus(session):
    dataset = "15067528"
    page = request(session, "GET", f"{DATA}/data/{dataset}/fileData.do")
    match = re.search(r"fn_fileDataDown\('15067528',\s*'([^']+)',\s*'([^']*)',\s*'([^']+)'", page.text)
    if not match:
        raise ValueError("버스정류장 다운로드 항목을 찾을 수 없습니다")
    detail, file_id, number = match.groups()
    meta = request(session, "GET", DATA + "/tcs/dss/selectFileDataDownload.do", params={
        "publicDataDetailPk": detail, "publicDataPk": dataset, "atchFileId": file_id,
        "fileDetailSn": number, "publicDataTyCode": "PR0051",
    }).json()
    if not meta.get("status"):
        raise ValueError("버스정류장 파일 메타데이터 오류")
    token = {k: meta[k] for k in ("atchFileId", "fileDetailSn")}
    check = request(session, "POST", DATA + "/cmm/cmm/check-limit.json", data=token).json()
    if check.get("needCaptcha"):
        raise ValueError("포털에서 직접 다운로드 확인이 필요합니다")
    return request(session, "GET", DATA + "/cmm/cmm/fileDownload.do", params={**token, "dataNm": "bus"}).content


def download_parking(session):
    dataset = "15012896"
    header = request(session, "GET", DATA + "/download/columList.json", params={"pk": dataset, "ext": "CSV"}).json()
    total = int(header["totalCount"])
    if total <= 0:
        raise ValueError("주차장 원본이 비어 있습니다")
    params = {"publicDataPk": dataset, "colNmList": header["tableVO"]["colNmList"],
              "totalCount": total, "svcTableNm": header["tableVO"]["svcTableNm"], "perPage": 10000}
    rows = []
    for page in range(1, (total + 9999) // 10000 + 1):
        batch = request(session, "GET", DATA + "/download/standard.json", params={**params, "page": page}).json()
        rows.extend(batch)
    if len(rows) != total:
        raise ValueError("주차장 다운로드 건수 불일치")
    return json.dumps(rows, ensure_ascii=False).encode("utf-8")


def download_seoul(session, dataset="OA-22178"):
    response = request(session, "POST", "https://datafile.seoul.go.kr/bigfile/iot/sheet/csv/download.do",
                       headers={"Referer": "https://data.seoul.go.kr/"}, data={
                           "srvType": "S", "infId": dataset, "serviceKind": "1", "pageNo": "1",
                           "ssUserId": "SAMPLE_VIEW", "strWhere": "", "strOrderby": "",
                       })
    return response.content


def download_gyeonggi(session, dataset=GG_ID):
    # Use the portal's public sheet export and declare its displayed purpose
    # "아이디어 기획, 창업 활용". No user identity is part of this form.
    page = request(session, "GET", GG + "/portal/data/service/selectServicePage.do",
                   headers={"Accept-Encoding": "identity"}, params={"infId": dataset, "infSeq": "1"})
    form = BeautifulSoup(page.content, "html.parser").select_one("#sheet-search-form")
    if not form:
        raise ValueError("경기도 다운로드 양식이 불완전합니다. 직접 다운로드 파일을 사용할 수 있습니다")
    params = {i["name"]: i.get("value", "") for i in form.select("input[type=hidden][name]")}
    headers = {"Referer": page.url, "X-CSRF-TOKEN": params["_csrf"]}
    request(session, "POST", GG + "/portal/data/sheet/saveInfUsePurp.do", headers=headers,
            data={"infId": dataset, "dsUsePurpsCd": "U04", "dsUsePurps": ""})
    return request(session, "GET", GG + "/portal/data/sheet/downloadSheetData.do", headers=headers,
                   params={**params, "downloadType": "C"}).content


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", choices=["bus", "metro", "parking", "seoulflow", "ggflow", "seoulparking", "ggparking",
                                          "seoullicensing", "gglicensing", "seoulhospitals"])
    parser.add_argument("--dir", type=Path, default=ROOT / "work/clinic-context-input")
    args = parser.parse_args()
    args.dir.mkdir(parents=True, exist_ok=True)
    with requests.Session() as session:
        session.headers.update({"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/145.0.0.0",
                                "Accept-Language": "ko-KR"})
        handlers = {"bus": download_bus, "metro": lambda s: request(s, "GET", RAIL).content,
                    "parking": download_parking, "seoulflow": download_seoul, "ggflow": download_gyeonggi,
                    "seoulparking": lambda s: download_seoul(s, "OA-13122"),
                    "ggparking": lambda s: download_gyeonggi(s, GG_PARKING),
                    "seoullicensing": lambda s: download_seoul(s, "OA-16480"),
                    "seoulhospitals": lambda s: download_seoul(s, "OA-16479"),
                    "gglicensing": lambda s: download_gyeonggi(s, "CD7VWRMULOS3BCNVZ89H28804964")}
        raw = handlers[args.source](session)
    if args.source == "metro":
        if not raw.startswith(b"PK"):
            raise ValueError("공식 XLSX 형식 불일치")
    elif args.source != "parking":
        expected = {"bus": "정류장번호", "seoulflow": "기준_년분기_코드", "ggflow": "기준년월",
                    "seoulparking": "주차장코드", "ggparking": "주차장관리번호",
                    "seoullicensing": "관리번호", "gglicensing": "통합영업상태구분코드",
                    "seoulhospitals": "업태구분명"}[args.source]
        for encoding in ("utf-8-sig", "cp949"):
            try:
                header = next(csv.reader(io.StringIO(raw.splitlines()[0].decode(encoding))))
                if expected in header:
                    break
            except (UnicodeError, IndexError, StopIteration):
                pass
        else:
            raise ValueError("공식 CSV 열을 확인할 수 없습니다")
    path = args.dir / {"metro": "metro.xlsx", "parking": "parking.json"}.get(args.source, args.source)
    with tempfile.NamedTemporaryFile(dir=args.dir, delete=False) as temp:
        temp.write(raw)
    os.replace(temp.name, path)
    print(args.source, len(raw), path)


if __name__ == "__main__":
    main()

