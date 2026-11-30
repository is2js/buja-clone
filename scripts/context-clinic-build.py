"""Build pilot access POIs and administrative-dong flow summaries from official files."""
import argparse
import csv
import hashlib
import json
import math
import os
import re
import tempfile
from collections import Counter
from datetime import date
from pathlib import Path

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parents[1]
DONG_PREFIXES = ("41131", "41133", "41135")
SEOUL_BANDS = [(0, 6), (6, 11), (11, 14), (14, 17), (17, 21), (21, 24)]
SOURCES = {
    "bus": ("국토교통부 TAGO 버스정류장 위치정보", "https://www.data.go.kr/data/15067528/fileData.do",
            "이용허락범위 제한 없음", "정류장 위치 기준. 방향별 정류장을 포함하며 배차·보행시간은 별도 확인하세요."),
    "metro": ("국가철도공단 전국도시철도역사정보", "https://www.data.go.kr/data/15013205/standard.do",
              "이용허락범위 제한 없음", "노선별 역사 대표 위치입니다. 지상 출입구 위치와 다를 수 있습니다."),
    "parking": ("지방자치단체 전국주차장정보표준데이터", "https://www.data.go.kr/data/15012896/standard.do",
                "기관별 원천 이용조건 확인 필요", "지자체 등록 주차장. 잔여면·입주자 이용 가능 여부는 현장에서 확인하세요."),
    "seoulFlow": ("서울시 상권분석서비스 길단위인구·행정동", "https://data.seoul.go.kr/dataList/OA-22178/S/1/datasetView.do",
                  "이용허락범위 제한 없음", "행정동 전체 분기 추정치. 후보지 앞 보행자 수와 구분합니다."),
    "gyeonggiFlow": ("경기도 행정동별 시간대별 유동인구", "https://www.data.go.kr/data/15151641/fileData.do",
                     "공공누리 제1유형", "행정동 전체 기준월 집계. 시간대 코드는 원문 표기로, 시각 구간 대응표 미확인."),
    "licensing": ("행정안전부 의원 인허가 이력", "https://www.data.go.kr/data/15154874/openapi.do",
                  "이용허락범위 제한 없음", "인증키로 당시 인허가 상태와 날짜를 확인한 후 연결합니다. 분기 간 누락을 폐업으로 환산하지 않습니다."),
}


def csv_rows(path, required):
    with path.open("rb") as file:
        head = file.readline()
    for codec in ("utf-8-sig", "cp949"):
        try:
            headers = next(csv.reader([head.decode(codec)]))
            if set(required).issubset(headers):
                break
        except UnicodeError:
            pass
    else:
        raise ValueError(f"{path.name} 원본 열 불일치")
    with path.open(encoding=codec, newline="") as file:
        yield from csv.DictReader(file)


def boxes(geo):
    # Match the project's SVG-to-WGS84 conversion. Each bounding rectangle is
    # conservatively expanded by >1km in every direction at this latitude.
    result = []
    for bounds in [geo["sido"]["11"]["b"], *(geo["gu"][code]["b"] for code in DONG_PREFIXES)]:
        x, y, w, h = bounds
        def lon(a):
            return (a / 1200 + 100.1684389) / math.cos(math.radians(36.5))
        def lat(a):
            return 38.6136915 - a / 1200
        result.append((lon(x) - .014, lat(y+h) - .011, lon(x+w) + .014, lat(y) + .011))
    return result


def text(value):
    return "" if value is None else str(value).strip()


def valid_date(value):
    try:
        parsed = date.fromisoformat(text(value)[:10])
    except ValueError:
        return None
    return parsed.isoformat() if parsed.year > 1900 else None


def parking_attrs(row):
    days = [("평일", "WEEKDAY_OPER_OPEN_HHMM", "WEEKDAY_OPER_COLSE_HHMM"),
            ("토", "SAT_OPER_OPER_OPEN_HHMM", "SAT_OPER_CLOSE_HHMM"),
            ("공휴일", "HOLIDAY_OPER_OPEN_HHMM", "HOLIDAY_CLOSE_OPEN_HHMM")]
    hours = [f"{day} {row[start]}~{row[end]}" for day, start, end in days if row.get(start) and row.get(end)]
    fee = text(row.get("PARKINGCHRGE_INFO"))
    minutes, won = text(row.get("BASIC_TIME")), text(row.get("BASIC_CHARGE"))
    if fee != "무료" and minutes.isdigit() and int(minutes) > 0 and won.isdigit():
        fee = " · ".join(filter(None, [fee, f"기본 {minutes}분 {int(won):,}원"]))
    spaces = text(row.get("PRKCMPRT"))
    return {"spaces": int(spaces) if spaces.isdigit() else None, "hours": " / ".join(hours), "fee": fee}


def point_rows(folder):
    for row in csv_rows(folder / "bus", ["정류장번호", "정류장명", "경도", "위도", "정보수집일"]):
        yield "bus", text(row["정류장번호"]), row["정류장명"], row["경도"], row["위도"], row["정보수집일"], {}
    wb = load_workbook(folder / "metro.xlsx", read_only=True, data_only=True)
    try:
        cells = iter(wb.active.values)
        headers = next(cells)
        for values in cells:
            row = dict(zip(headers, values))
            name, line = text(row["역사명"]), text(row["노선명"])
            code = text(row["노선번호"]) + ":" + text(row["역번호"])
            yield "metro", code, name, row["역경도"], row["역위도"], row["데이터기준일자"], {"line": line}
    finally:
        wb.close()
    for row in json.loads((folder / "parking.json").read_bytes()):
        yield "parking", text(row["PRKPLCE_NO"]), row["PRKPLCE_NM"], row["LONGITUDE"], row["LATITUDE"], row["REFERENCE_DATE"], parking_attrs(row)


def build_points(folder, bounds):
    points, seen, failures = [], set(), Counter()
    for kind, raw_id, name, lon, lat, when, extra in point_rows(folder):
        try:
            x, y = float(lon), float(lat)
            if not (124 <= x <= 132 and 32 <= y <= 39):
                raise ValueError()
        except (TypeError, ValueError):
            failures[kind] += 1
            continue
        if not any(w <= x <= e and s <= y <= n for w, s, e, n in bounds):
            continue
        if not raw_id or not text(name):
            failures[kind] += 1
            continue
        # Some exporters repeat source IDs. Preserve distinct reported
        # positions, but suppress duplicated rows at the same source location.
        position = [round(x, 6), round(y, 6)]
        key = f"{kind}:{raw_id}"
        identity = (key, *position, text(name))
        if identity in seen:
            continue
        seen.add(identity)
        suffix = hashlib.sha256(json.dumps(identity, ensure_ascii=False).encode()).hexdigest()[:10]
        point = {"id": key+":"+suffix, "kind": kind, "name": text(name), "coordinate": position}
        for k, v in {**extra, "asOf": valid_date(when)}.items():
            if v != "" and v is not None:
                point[k] = v
        points.append(point)
    return sorted(points, key=lambda x: x["id"]), failures


def build_flows(folder, admin):
    output = {}
    rows = csv_rows(folder / "seoulflow", ["기준_년분기_코드", "행정동_코드", "시간대_00_06_유동인구_수"])
    seoul = list(rows)
    latest = max(r["기준_년분기_코드"] for r in seoul)
    if not re.fullmatch(r"\d{4}[1-4]", latest):
        raise ValueError("서울 분기 형식 불일치")
    period = f"{latest[:4]}년 {latest[4]}분기"
    for row in seoul:
        code = row["행정동_코드"].strip().ljust(10, "0")
        if row["기준_년분기_코드"] != latest or code not in admin or not code.startswith("11"):
            continue
        if code in output:
            raise ValueError(f"서울 행정동 분기 중복 {code}")
        bands = []
        for start, end in SEOUL_BANDS:
            value = row[f"시간대_{start:02}_{end:02}_유동인구_수"]
            if value and value.isdigit():
                bands.append({"label": f"{start:02}~{end:02}시", "value": int(value)})
        if bands:
            output[code] = {"source": "seoulFlow", "period": period, "unit": "명(추정)", "bands": bands}
    # Keep only the newest actual month present in the pilot source.
    gg_rows = csv_rows(folder / "ggflow", ["기준년월", "행정동코드", "시간대코드", "유동인구수"])
    month, by_dong = "", {}
    for row in gg_rows:
        code, when = row["행정동코드"], row["기준년월"]
        if not code.startswith(DONG_PREFIXES) or code not in admin or not re.fullmatch(r"\d{4}(0[1-9]|1[0-2])", when):
            continue
        if when > month:
            month, by_dong = when, {}
        band = row["시간대코드"]
        if when != month or band == "TOT" or not row["유동인구수"]:
            continue
        value = float(row["유동인구수"])
        if not math.isfinite(value) or value < 0:
            continue
        group = by_dong.setdefault(code, {})
        if band in group:
            raise ValueError(f"성남 시간대 중복 {code} {band}")
        group[band] = value
    gg_period = month[:4]+"-"+month[4:]
    for code, bands in by_dong.items():
        output[code] = {"source": "gyeonggiFlow", "period": gg_period, "unit": "명(추정)",
                        "bands": [{"label": "원천 구간 " + k, "value": v} for k, v in sorted(bands.items())]}
    return output, {"seoulFlow": period, "gyeonggiFlow": gg_period}


def metadata(points, flows, periods, failures):
    result = {}
    for key, (label, url, license_name, note) in SOURCES.items():
        entry = {"label": label, "url": url, "license": license_name, "note": note,
                 "publicAllowed": key not in ("parking", "licensing"), "asOf": None, "status": "partial"}
        if key in ("bus", "metro", "parking"):
            group = [p for p in points if p["kind"] == key]
            dates = sorted({p["asOf"] for p in group if p.get("asOf")})
            if not group or not dates:
                raise ValueError(f"{label} 원본/기준일 없음")
            entry.update({"coverage": "서울·성남과 경계 인접 1km 포함", "count": len(group),
                          "asOf": dates[0] if len(dates) == 1 else dates[0]+" ~ "+dates[-1],
                          "omittedInvalidInInput": failures[key]})
        elif key in periods:
            count = sum(1 for v in flows.values() if v["source"] == key)
            if count == 0:
                raise ValueError(f"{label} 수록 행정동이 없음")
            entry.update({"coverage": ("서울" if key == "seoulFlow" else "성남") + f" 행정동 {count}곳",
                          "asOf": periods[key], "count": count, "status": "partial"})
        else:
            entry.update({"coverage": "공식 인허가 이력 미연결", "status": "unavailable"})
        result[key] = entry
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dir", type=Path, default=ROOT / "work/clinic-context-input")
    parser.add_argument("--output", type=Path, default=ROOT / "public/data/clinic/context.json")
    args = parser.parse_args()
    geo = json.loads((ROOT / "public/data/geo.json").read_bytes())
    points, failures = build_points(args.dir, boxes(geo))
    flows, periods = build_flows(args.dir, geo["dong"])
    sources = metadata(points, flows, periods, failures)
    snapshot = {"version": 1, "sources": sources, "points": points, "flowByAdmin": flows}
    if args.output.exists():
        previous = json.loads(args.output.read_bytes())
        for kind in ("bus", "metro", "parking", "seoulFlow", "gyeonggiFlow"):
            if sources[kind]["count"] < .8 * previous["sources"][kind]["count"]:
                raise ValueError(f"{kind} 자료가 20% 이상 감소했습니다. 별도 출력으로 원천을 확인하세요")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    # Keep incomplete private snapshots out of Vite's public directory if the reader has locked the target.
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=args.dir, delete=False) as out:
        json.dump(snapshot, out, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    try:
        os.replace(out.name, args.output)
    finally:
        Path(out.name).unlink(missing_ok=True)
    print({k: (s["asOf"], s.get("count", 0)) for k, s in sources.items()})


if __name__ == "__main__":
    main()

