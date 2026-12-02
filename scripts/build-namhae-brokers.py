"""Locate registered Namhae brokers by official building address and publish up to 3 office landlines per radius."""
import argparse
import csv
import hashlib
import io
import json
import re
import runpy
from collections import defaultdict
from datetime import date
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
DIRECTORY = runpy.run_path(str(ROOT / "scripts/build-guide-brokers.py"))
MARKET = runpy.run_path(str(ROOT / "scripts/build-namhae-market.py"))
CURRENT = "namhae-broker-current"
CACHE = ROOT / "work/namhae-market-input"
STANDARD = ROOT / "work/guide-broker-input/namhae.csv"
ADDRESS = re.compile(r"경상남도\s+남해군\s+([가-힣]+[읍면])\s+([가-힣0-9a-zA-Z·.]+(?:로|길))\s*(\d+(?:-\d+)?)(?=$|[\s,(])")


def refresh():
    import requests
    downloader = runpy.run_path(str(ROOT / "scripts/clinic-core-download.py"))
    downloader["SOURCES"][CURRENT] = "3077054"
    downloader["download"](CURRENT, CACHE)
    with requests.Session() as session:
        session.headers.update({"User-Agent": "Mozilla/5.0", "Accept-Language": "ko-KR"})
        raw = DIRECTORY["fetch_city"](session, "남해군", "경상남도")
    STANDARD.parent.mkdir(exist_ok=True, parents=True)
    stage = STANDARD.with_suffix(".tmp")
    stage.write_bytes(raw)
    stage.replace(STANDARD)


def collect(points, address, lng, lat):
    match = ADDRESS.match(address.strip())
    if not match:
        return
    try:
        x, y = float(lng), float(lat)
    except (TypeError, ValueError):
        return
    if 127.7 < x < 128.2 and 34.55 < y < 35.0:
        points[match.groups()].add((x, y))


def coordinates(standard, shop_date):
    registry_points, shop_points = defaultdict(set), defaultdict(set)
    for r in standard:
        collect(registry_points, r["소재지도로명주소"], r["경도"], r["위도"])
    with ZipFile(ROOT / "work/clinic-input/shops.bin") as archive:
        member, = [n for n in archive.namelist() if "_경남_" in n and n.endswith(shop_date[:7].replace("-", "") + ".csv")]
        with io.TextIOWrapper(archive.open(member), encoding="utf-8-sig", newline="") as stream:
            for r in csv.DictReader(stream):
                if r["시군구코드"] == "48840":
                    collect(shop_points, r["도로명주소"], r["경도"], r["위도"])
    return registry_points, shop_points


def locate(address, registry, shops):
    match = ADDRESS.match(address)
    if not match:
        return None, None
    building = match.groups()
    # Use an actual published coordinate only if the source agrees on one point for this exact building.
    for points, source in ((registry, "brokerRegistry"), (shops, "shops")):
        candidates = points.get(building, set())
        if len(candidates) == 1:
            return next(iter(candidates)), source
    return None, None


def build():
    current = DIRECTORY["read_csv"]((CACHE / f"{CURRENT}.bin").read_bytes())
    standard = DIRECTORY["read_csv"](STANDARD.read_bytes())
    office_data = json.loads((ROOT / "src/namhae-regions.json").read_bytes())["hall"]
    origin = {"lng": office_data["coordinate"][0], "lat": office_data["coordinate"][1]}
    official = MARKET["source"](CACHE, CURRENT)
    as_of, = {date.fromisoformat(r["데이터기준일"]).isoformat() for r in current}
    if as_of != official["asOf"]:
        raise ValueError("남해군 명부와 메타데이터 기준일 확인 필요")
    standard_date, = {date.fromisoformat(r["데이터기준일자"]).isoformat() for r in standard}
    shops = MARKET["source"](ROOT / "work/clinic-input", "shops")
    registry_points, shop_points = coordinates(standard, shops["asOf"])
    seen, ordered = set(), []
    for r in current:
        key, name, address = (r[k].strip() for k in ("등록번호", "사무소 명칭", "소재지"))
        if not key or key in seen or not name or "남해군" not in address:
            raise ValueError("명부 등록번호·사무소명·주소 확인 필요")
        seen.add(key)
        point, source = locate(address, registry_points, shop_points)
        if not point:
            continue
        number = DIRECTORY["phone"](r["전화번호"])
        office = {"id": hashlib.sha256(key.encode()).hexdigest()[:16], "name": name, "address": address,
                  "phone": number if number and number.startswith("055-") else None,
                  "coordinate": point, "coordinateSource": source}
        ordered.append((MARKET["meters"](*point, origin), office))
    if not seen or not ordered:
        raise ValueError("집계 가능한 남해군 등록 사무소가 없습니다.")
    ordered.sort(key=lambda pair: (pair[0], pair[1]["id"]))
    rings = {}
    for radius in MARKET["RADII"]:
        nearby = [(m, office) for m, office in ordered if m <= radius]
        callable_offices = [(m, office) for m, office in nearby if office["phone"]]
        rings[radius] = {"count": len(nearby), "callable": len(callable_offices),
                         "offices": [{**o, "meters": round(m)} for m, o in callable_offices[:3]]}
    sources = {"brokerRegistry": {"label": "남해군 공인중개사사무소 표준데이터", "url": DIRECTORY["STANDARD"],
                                  "asOf": standard_date}, "shops": shops}
    return {"source": official, "coordinateSources": sources, "coordinate": office_data["coordinate"], "rings": rings,
            "offices": [office for _, office in ordered],
            "registered": len(seen), "officesLocated": len(ordered), "missingCoordinates": len(seen) - len(ordered)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh", action="store_true", help="공식 남해군 명부와 표준데이터를 다시 다운로드")
    if parser.parse_args().refresh:
        refresh()
    data = build()
    MARKET["save"](ROOT / "src/namhae-brokers.json", data)
    print(data["source"]["asOf"], data["officesLocated"], {r: v["callable"] for r, v in data["rings"].items()})
