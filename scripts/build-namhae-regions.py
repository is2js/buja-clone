"""Build Namhae's active eup/myeon and legal ri from MOIS codes and MOLIT WFS.

Python 3 with Shapely >=2.1. Live retrieval uses a local VWorld key only.
--offline rebuilds from the last successful source snapshot (work/, ignored).
"""
import argparse
from datetime import datetime, timedelta, timezone
import hashlib
from io import BytesIO
import json
import math
import os
from pathlib import Path
import sys
from tempfile import NamedTemporaryFile
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / "work/namhae-geography"
if (CACHE / "deps").is_dir():
    sys.path.insert(0, str(CACHE / "deps"))
from shapely import coverage_is_valid, coverage_simplify, make_valid, set_precision
from shapely.geometry import Point, shape
from shapely.ops import unary_union

COUNTY = "48840"
CODE_URL = "https://www.code.go.kr/etc/codeFullDown.do"
CODE_PAGE = "https://www.code.go.kr/stdcode/regCodeL.do?menuNo=101010100010"
BOUNDARY_PAGE = "https://www.data.go.kr/data/15059008/openapi.do"
HALL_PAGE = "https://www.law.go.kr/LSW/ordinInfoP.do?ordinSeq=1690437"
HALL_ADDRESS = "경상남도 남해군 남해읍 망운로9번길 12"
HALL_PARCEL = "경상남도 남해군 남해읍 서변리 24-1"
SCALE = 1200
LON_FACTOR = math.cos(math.radians(36.5))


def fetch(url, params, post=False):
    values = urlencode(params).encode()
    request = Request(url if post else url + "?" + values.decode(),
                      data=values if post else None, headers={"User-Agent": "buja-clone-namhae/1"})
    try:
        with urlopen(request, timeout=90) as reply:
            body = reply.read(64 * 1024 * 1024 + 1)
    except (HTTPError, URLError, TimeoutError):
        # HTTPError includes the request URL, which may contain the local key.
        raise RuntimeError(f"원천 응답 실패: {url}") from None
    if len(body) > 64 * 1024 * 1024:
        raise ValueError("원천 응답 크기 확인 필요")
    return body


def read_key():
    key = os.environ.get("VWORLD_API_KEY")
    if not key:
        env = ROOT / ".env.local"
        for line in env.read_text(encoding="utf-8-sig").splitlines() if env.is_file() else []:
            if line.startswith("VWORLD_API_KEY="):
                key = line.partition("=")[2].strip().strip("\"'")
                break
    if not key:
        raise ValueError("원천 갱신 시 로컬 VWORLD_API_KEY 필요")
    return key


def collect():
    auth = {"key": read_key(), "domain": "http://127.0.0.1:5189"}
    raw = {"codes.zip": fetch(CODE_URL, {"codeseId": "법정동코드"}, post=True)}
    for level, field in (("ademd", "emd_cd"), ("adri", "li_cd")):
        ogc_filter = ('<Filter xmlns="http://www.opengis.net/ogc">'
                      '<PropertyIsLike wildCard="*" singleChar="." escapeChar="!">'
                      f'<PropertyName>{field}</PropertyName><Literal>48840*</Literal>'
                      '</PropertyIsLike></Filter>')
        raw[level + ".json"] = fetch("https://api.vworld.kr/req/wfs", {
            **auth, "service": "WFS", "request": "GetFeature", "version": "1.1.0",
            "output": "application/json", "srsname": "EPSG:4326", "maxfeatures": 100,
            "typename": f"lt_c_{level}_info", "filter": ogc_filter,
        })
    response = json.loads(fetch("https://api.vworld.kr/req/search", {
        **auth, "service": "search", "request": "search", "type": "place", "query": "남해군청",
    }))
    hall = next(item for item in response["response"]["result"]["items"]
                if item["title"] == "남해군청" and item["address"]["road"] == HALL_ADDRESS
                and item["address"]["parcel"].removesuffix(" 대") == HALL_PARCEL)
    raw["hall.json"] = json.dumps({"address": hall["address"], "point": hall["point"]},
                                  ensure_ascii=False).encode()
    raw["date.txt"] = datetime.now(timezone(timedelta(hours=9))).date().isoformat().encode()
    return raw


def coordinates(lon, lat):
    return [round((lon * LON_FACTOR - 100.1684389) * SCALE, 3),
            round((-lat + 38.6136915) * SCALE, 3)]


def legal_codes(body):
    with ZipFile(BytesIO(body)) as archive:
        lines = archive.read(archive.namelist()[0]).decode("cp949").splitlines()
    codes = {}
    for line in lines[1:]:
        code, name, status = line.split("\t")
        if not (code.startswith(COUNTY) and status == "존재" and code != "4884000000"):
            continue
        if code in codes or len(code) != 10 or not name.startswith("경상남도 남해군 "):
            raise ValueError("군 코드/명칭 중복 확인 필요")
        codes[code] = name
    return codes


def polygonal(geometry):
    if not geometry.is_valid:
        geometry = make_valid(geometry)
    if geometry.geom_type == "GeometryCollection":
        geometry = unary_union([part for part in geometry.geoms if part.geom_type in ("Polygon", "MultiPolygon")])
    if geometry.is_empty or geometry.geom_type not in ("Polygon", "MultiPolygon") or not geometry.is_valid:
        raise ValueError("다각형 경계 검증 실패")
    return geometry


def boundaries(raw, layer, codes):
    obj = json.loads(raw[layer + ".json"])
    features = obj["features"]
    if len(features) != obj["numberMatched"] or len(features) != len(codes):
        raise ValueError("법정코드와 WFS 경계 건수가 다르거나 응답이 잘렸습니다.")
    result = {}
    for feature in features:
        props = feature["properties"]
        code = props["emd_cd"] + "00" if layer == "ademd" else props["li_cd"]
        if code in result or codes.get(code) != props["full_nm"]:
            raise ValueError("경계의 법정코드와 명칭 불일치")
        geom = polygonal(shape(feature["geometry"]))
        west, south, east, north = geom.bounds
        if not (127.6 < west < east < 128.4 and 34.35 < south < north < 35.15):
            raise ValueError("WFS 원천의 좌표계/범위 확인 필요")
        result[code] = geom
    return result


def area_entry(code, name, geom):
    polygons = [geom] if geom.geom_type == "Polygon" else list(geom.geoms)
    main = max(polygons, key=lambda poly: poly.area)
    label = main.representative_point()
    parts = []
    for poly in polygons:
        for ring in (poly.exterior, *poly.interiors):
            points = [coordinates(lon, lat) for lon, lat in list(ring.coords)[:-1]]
            if len(set(map(tuple, points))) >= 3:
                parts.append("M" + "L".join(f"{x:.3f},{y:.3f}" for x, y in points) + "Z")
    return {"code": code, "name": name.rsplit(" ", 1)[-1], "path": "".join(parts),
            "bbox": svg_bounds(geom), "mainBbox": svg_bounds(main),
            "labelPoint": coordinates(label.x, label.y)}


def svg_bounds(geom):
    west, south, east, north = geom.bounds
    left, top = coordinates(west, north)
    right, bottom = coordinates(east, south)
    return [left, top, round(right-left, 3), round(bottom-top, 3)]


def viewbox(bounds):
    left, top = min(b[0] for b in bounds), min(b[1] for b in bounds)
    right, bottom = max(b[0]+b[2] for b in bounds), max(b[1]+b[3] for b in bounds)
    return f"{left-4:.3f} {top-4:.3f} {right-left+8:.3f} {bottom-top+8:.3f}"


def build(raw):
    codes = legal_codes(raw["codes.zip"])
    areas = {k: v for k, v in codes.items() if k.endswith("00")}
    villages = {k: v for k, v in codes.items() if not k.endswith("00")}
    if len(areas) != 10 or len(villages) != 79 or villages.get("4884025022", "").split()[-1:] != ["서변리"]:
        raise ValueError("행정구역 개편 여부 검토 필요")
    level1 = boundaries(raw, "ademd", areas)
    level2 = boundaries(raw, "adri", villages)
    loc = json.loads(raw["hall.json"])["point"]
    lon, lat = [round(float(loc[axis]), 6) for axis in ("x", "y")]
    if not level2["4884025022"].covers(Point(lon, lat)):
        raise ValueError("군청 대표점과 서변리 경계 불일치")
    entries = {}
    for group in (level1, level2):
        shapes = set_precision(list(group.values()), 0.0000001)
        # Simplify common edges together when the source forms a polygon coverage.
        # Leave original vertices on any imperfect coverage, preserving shared lines.
        if coverage_is_valid(shapes):
            shapes = coverage_simplify(shapes, tolerance=0.00015)
        for (code, _), geom in zip(group.items(), shapes, strict=True):
            entries[code] = area_entry(code, codes[code], geom)
    for code in sorted(areas):
        entries[code]["ris"] = [entries[k] for k in sorted(villages) if k[:8] == code[:8]]
    x, y = coordinates(lon, lat)
    return {"countyCode": COUNTY, "asOf": raw["date.txt"].decode(),
            "viewBox": viewbox([entries[k]["bbox"] for k in areas]),
            "mainViewBox": viewbox([entries[k]["mainBbox"] for k in areas]),
            "hall": {"name": "남해군청", "address": HALL_ADDRESS, "parcel": HALL_PARCEL,
                     "riCode": "4884025022", "coordinate": [lon, lat], "longitude": lon,
                     "latitude": lat, "x": x, "y": y, "source": HALL_PAGE},
            "regions": [entries[k] for k in sorted(areas)],
            "sources": {"codes": CODE_PAGE, "boundaries": BOUNDARY_PAGE,
                        "attribution": "국토교통부·브이월드 행정구역도(공공누리 제1유형), 행정안전부 행정표준코드",
                        "license": "https://www.kogl.or.kr/info/licenseType1.do",
                        "sha256": {name: hashlib.sha256(body).hexdigest() for name, body in raw.items()
                                   if name != "date.txt"}}}


def save(path, body):
    with NamedTemporaryFile(dir=path.parent, delete=False) as file:
        temp = Path(file.name)
        file.write(body)
    try:
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", action="store_true")
    args = parser.parse_args()
    cache = CACHE / "raw"
    files = ("ademd.json", "adri.json", "codes.zip", "hall.json", "date.txt")
    source = {name: (cache / name).read_bytes() for name in files} if args.offline else collect()
    result = build(source)
    if not args.offline:
        cache.mkdir(exist_ok=True, parents=True)
        for name, data in source.items():
            save(cache / name, data)
    output = ROOT / "src/namhae-regions.json"
    save(output, json.dumps(result, ensure_ascii=False, separators=(",", ":")).encode())
    print(f"{result['asOf']}: 10 eup/myeon, 79 legal ri, {output.stat().st_size:,} bytes")
