"""Build opening-guide data from nationwide official snapshots. See docs/opening-guide-data.md."""
import argparse
import csv
import hashlib
import importlib.util
import json
import math
import os
import sys
import tempfile
from collections import Counter
from datetime import date
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "public/data"
INPUT = ROOT / "work/clinic-input"
if (ROOT / "work/geo-deps").exists():
    sys.path.insert(0, str(ROOT / "work/geo-deps"))
from shapely.geometry import Point

spec = importlib.util.spec_from_file_location("clinic_core", ROOT / "scripts/clinic-core-build.py")
core = importlib.util.module_from_spec(spec)
spec.loader.exec_module(core)

CORRIDOR = [
    ("gwanggyo", "광교"), ("gwanggyo-jungang", "광교중앙"), ("sanghyeon", "상현"),
    ("seongbok", "성복"), ("suji-gu-office", "수지구청"), ("dongcheon", "동천"),
    ("migeum", "미금"), ("jeongja", "정자"), ("pangyo", "판교"), ("cheonggyesan", "청계산입구"),
    ("yangjae-forest", "양재시민의숲"), ("yangjae", "양재"), ("gangnam", "강남"),
    ("sinnonhyeon", "신논현"), ("nonhyeon", "논현"), ("sinsa", "신사"),
]
BUNDANG_STATIONS = [("ori", "오리"), ("sunae", "수내"), ("seohyeon", "서현"), ("imae", "이매"), ("jukjeon", "죽전")]
TARGET_GU = {"41117", "41465", "41135", "11650", "11680"}
# Only used when the station sits in a simplification gap. Checked against KRIC's
# published interchange addresses; the district is a housing reference, not a catchment.
REVIEWED_BORDER_ADDRESSES = {
    "gangnam": ("1168010100", "강남구 강남대로 지하396 (역삼동)"),
    "nonhyeon": ("1168010800", "강남구 학동로 지하102 (논현동)"),
}
DAEJANG_STOP = "bus:GGB206000656:827bdd3675"
RADII = (500, 1000, 1500)
SHOP_CELL_METERS = 100
MEDICAL_KEYS = (
    "korean", "clinic", "ortho", "pain", "both", "musculoskeletal",
    "orthoSpecialist", "painSpecialist", "departmentUnknown", "pharmacies",
)
# Conservative metres per degree throughout the Seoul and Gyeonggi study area.
# The box only filters distant rows; haversine determines membership at every radius.
LNG_MARGIN, LAT_MARGIN = max(RADII) / 80_000, max(RADII) / 110_000


def haversine(a, b):
    lon1, lat1 = map(math.radians, a)
    lon2, lat2 = map(math.radians, b)
    h = (math.sin((lat2 - lat1) / 2) ** 2
         + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2)
    return 12_742_017.6 * math.asin(math.sqrt(min(1.0, h)))


def station_site(site_id, name, line, stations):
    station, = [row for row in stations if row["name"] == name
                and line in [entry["name"] for entry in row["lines"]]]
    return {
        "id": site_id, "name": name + "역", "coordinate": station["coordinate"],
        "lines": [entry["name"] for entry in station["lines"]],
        "anchorType": "station", "anchorName": name + "역 역사 대표점",
    }


def make_sites(metro, context):
    candidates = [station_site(key, name, "신분당선", metro["stations"]) for key, name in CORRIDOR]
    comparisons = [station_site(key, name, "수인분당선", metro["stations"]) for key, name in BUNDANG_STATIONS]
    seongnam = station_site("seongnam", "성남", "경강선", metro["stations"])
    # Use the Gyeonggang station point for distance, and the official GTX transfer notice for lines.
    seongnam["lines"] = list(dict.fromkeys([*seongnam["lines"], "GTX-A"]))
    comparisons.append(seongnam)
    stop, = [p for p in context["points"] if p["id"] == DAEJANG_STOP and p["kind"] == "bus"]
    candidates.append({
        "id": "daejang", "name": "판교대장동", "coordinate": stop["coordinate"], "lines": [],
        "anchorType": "bus", "anchorName": stop["name"] + " 정류장",
    })
    for site in candidates + comparisons:
        site["rings"] = {str(r): dict.fromkeys((*MEDICAL_KEYS, "shops"), 0) for r in RADII}
        site["nearby"] = []
    return candidates, comparisons


def match_regions(sites):
    legal = [r for r in core.read_json(DATA / "legal.json")["regions"]
             if r["guCode"] in TARGET_GU and r["path"]]
    by_code = {r["code"]: r for r in legal}
    index = core.DistrictIndex((r["code"], r["path"]) for r in legal)
    for site in sites:
        point = Point(*site["coordinate"])
        code = index.region(point)
        adjacent = [key for key in by_code if index.shapes[key].distance(point) <= .00035]
        if not code:
            address_code, address = REVIEWED_BORDER_ADDRESSES.get(site["id"], (None, None))
            if address_code not in adjacent:
                raise ValueError(f"법정동에 연결할 수 없는 기준점: {site['name']}")
            code = address_code
            site["boundaryNote"] = f"구 경계에 있어 관할 표시는 역사 주소 {address}의 법정동을 사용합니다."
        elif len(adjacent) > 1:
            names = "·".join(sorted({by_code[key]["name"] for key in adjacent}))
            site["boundaryNote"] = f"{names} 경계 부근입니다. 관할 표시는 대표점이 속한 {by_code[code]['name']} 기준입니다."
        region = by_code[code]
        site["area"] = region["full"].removeprefix("경기도 ").removesuffix(" " + region["name"])
        site["region"] = {"code": code, "name": region["name"]}
    return legal, index


def add_residents_and_stock(sites, folder, population_date, household_date, stock):
    population = {"legal:" + site["region"]["code"]: {} for site in sites}
    core.population(folder, "pop-legal", "legal:", population, population_date)
    households = {}
    with (folder / "households-legal.bin").open(encoding="cp949", newline="") as file:
        for row in csv.DictReader(file):
            code = row["법정동코드"]
            if "legal:" + code in population:
                if row["기준연월"] != household_date or code in households:
                    raise ValueError("주민등록 세대수 기준일 혹은 중복 코드 확인 필요")
                households[code] = int(row["전체세대수"])

    complexes, units, unknown = Counter(), Counter(), Counter()
    for record in stock["items"]:
        code = record.get("sourceLegalCode")
        if record.get("kind") == "apartment" and "legal:" + str(code) in population:
            complexes[code] += 1
            if record.get("households") is None:
                unknown[code] += 1
            else:
                units[code] += record["households"]

    for site in sites:
        region = site["region"]
        code = region["code"]
        residents = population["legal:" + code].get("population")
        if not residents or code not in households:
            raise ValueError("법정동 인구 또는 세대수 미확인: " + code)
        region.update(population=residents["total"], age65Plus=residents["age65Plus"],
                      households=households[code], apartmentComplexes=complexes[code] or None,
                      apartmentUnits=units[code] if complexes[code] > unknown[code] else None,
                      apartmentUnitMissing=unknown[code])


def catchments(sites, coordinate):
    for site in sites:
        x, y = site["coordinate"]
        if abs(x - coordinate[0]) <= LNG_MARGIN and abs(y - coordinate[1]) <= LAT_MARGIN:
            distance = haversine(site["coordinate"], coordinate)
            if distance <= max(RADII):
                yield site, distance


def read_providers(sites, archive, index, legal, snapshot_date):
    selected = {}
    # HIRA uses e.g. 성남분당구 for the administrative 시군구 column.
    addresses = {}
    for region in legal:
        parts = region["full"].split()
        if parts[0] == "서울특별시":
            district = ("서울", parts[1])
        else:
            district = ("경기", parts[1].removesuffix("시") + parts[2])
        addresses[district, region["name"]] = region["code"]
    districts = {district for district, _ in addresses}
    diagnostics = {
        "missingCoordinatesInDistricts": 0, "addressConflictsInDistricts": 0,
        "unmatchedAddressInDistricts": 0,
    }
    for number in ("1.", "2."):
        member, = [n for n in archive.namelist() if n.startswith(number) and n.endswith(".csv")]
        with core.csv_member(archive, member, "cp949") as file:
            for row in csv.DictReader(file):
                label = row["종별코드명"].strip()
                kind = core.KINDS.get(label)
                if not kind:
                    continue
                coordinate = core.numbers(row["좌표(X)"], row["좌표(Y)"])
                district = (row["시도코드명"], row["시군구코드명"])
                in_scope = district in districts
                if not coordinate:
                    if in_scope:
                        diagnostics["missingCoordinatesInDistricts"] += 1
                    continue
                if in_scope:
                    code = addresses.get((district, row["읍면동"].strip()))
                    if not code:
                        diagnostics["unmatchedAddressInDistricts"] += 1
                    elif index.shapes[code].distance(Point(*coordinate)) > .002:
                        diagnostics["addressConflictsInDistricts"] += 1
                        continue
                memberships = list(catchments(sites, coordinate))
                if memberships:
                    uid = row["암호화요양기호"]
                    if not uid or uid in selected:
                        raise ValueError("심평원 기관키 누락 또는 중복")
                    point = {"id": hashlib.sha256(uid.encode()).hexdigest()[:20],
                             "name": row["요양기관명"].strip(), "kind": kind, "typeLabel": label,
                             "openedOn": core.registered_opening(row["개설일자"], snapshot_date),
                             "coordinate": [round(c, 6) for c in coordinate]}
                    selected[uid] = (point, memberships, {})
    return selected, diagnostics


def collect_medical(sites, folder, index, legal, snapshot_date):
    with ZipFile(folder / "hira.bin") as archive:
        providers, diagnostics = read_providers(sites, archive, index, legal, snapshot_date)
        if not providers:
            raise ValueError("반경 내 의료기관 원본 확인 필요")
        member, = [n for n in archive.namelist() if n.startswith("5.") and "진료과목" in n]
        with core.csv_member(archive, member, "cp949") as file:
            for row in csv.DictReader(file):
                uid = row["암호화요양기호"]
                name = row["진료과목코드명"].strip()
                if uid in providers and name:
                    departments = providers[uid][2]
                    count = row["과목별 전문의수"].strip()
                    # The specialist metric counts only positively established staffing.
                    departments[name] = max(departments.get(name, 0), int(count or 0))
    for point, memberships, departments in providers.values():
        clinic = point["kind"] == "clinic"
        korean = point["kind"] == "koreanClinic"
        ortho = clinic and "정형외과" in departments
        pain = clinic and "마취통증의학과" in departments
        metrics = {
            "korean": korean, "clinic": clinic, "ortho": ortho, "pain": pain,
            "both": ortho and pain, "musculoskeletal": ortho or pain,
            "orthoSpecialist": ortho and departments["정형외과"] > 0,
            "painSpecialist": pain and departments["마취통증의학과"] > 0,
            "departmentUnknown": clinic and not departments, "pharmacies": point["kind"] == "pharmacy",
        }
        for site, distance in memberships:
            for radius in RADII:
                if distance <= radius:
                    ring = site["rings"][str(radius)]
                    for key, present in metrics.items():
                        ring[key] += int(present)
            if point["kind"] != "pharmacy":
                site["nearby"].append({**point, "orthopedics": ortho, "pain": pain,
                                       "meters": math.ceil(distance)})
    for site in sites:
        site["nearby"].sort(key=lambda r: (r["meters"], r["name"], r["coordinate"]))
    return diagnostics


def collect_shops(sites, folder):
    seen = set()
    grids = {(site["id"], radius): {} for site in sites for radius in RADII}
    meters_per_degree = 6_371_008.8 * math.pi / 180
    longitude_scales = {site["id"]: meters_per_degree * math.cos(math.radians(site["coordinate"][1]))
                        for site in sites}
    xs, ys = zip(*(s["coordinate"] for s in sites))
    west, east = min(xs) - LNG_MARGIN, max(xs) + LNG_MARGIN
    south, north = min(ys) - LAT_MARGIN, max(ys) + LAT_MARGIN
    with ZipFile(folder / "shops.bin") as archive:
        for province in ("경기", "서울"):
            member, = [n for n in archive.namelist() if f"_{province}_" in n and n.endswith(".csv")]
            with core.csv_member(archive, member, "utf-8-sig") as file:
                for row in csv.DictReader(file):
                    coordinate = core.numbers(row["경도"], row["위도"])
                    if not coordinate or not (west <= coordinate[0] <= east and south <= coordinate[1] <= north):
                        continue
                    memberships = list(catchments(sites, coordinate))
                    if not memberships:
                        continue
                    uid = row["상가업소번호"].strip()
                    if not uid:
                        raise ValueError("상가업소번호 결측")
                    if uid in seen:
                        continue
                    seen.add(uid)
                    category = row["상권업종대분류명"].strip() or "미분류"
                    for site, distance in memberships:
                        site_id = site["id"]
                        lng, lat = site["coordinate"]
                        x = math.floor((coordinate[0] - lng) * longitude_scales[site_id] / SHOP_CELL_METERS)
                        y = math.floor((coordinate[1] - lat) * meters_per_degree / SHOP_CELL_METERS)
                        for radius in RADII:
                            if distance <= radius:
                                grid = grids[site_id, radius]
                                if (x, y) not in grid:
                                    grid[x, y] = [0., 0., Counter()]
                                cell = grid[x, y]
                                cell[0] += coordinate[0]
                                cell[1] += coordinate[1]
                                cell[2][category] += 1
    if not seen:
        raise ValueError("반경 내 상가 원본 확인 필요")
    snapshots = {}
    for site in sites:
        site_id = site["id"]
        categories = sorted({name for _, _, counts in grids[site_id, max(RADII)].values() for name in counts})
        rings = {}
        for radius in RADII:
            ring = site["rings"][str(radius)]
            mix = Counter()
            cells = []
            for (x, y), (sum_lng, sum_lat, counts) in sorted(grids[site_id, radius].items()):
                total = counts.total()
                mix.update(counts)
                cells.append([x, y, round(sum_lng / total, 6), round(sum_lat / total, 6),
                              *[counts[name] for name in categories]])
            rings[str(radius)] = cells
            ring["shops"] = mix.total()
            ring["shopMix"] = [{"name": name, "count": count} for name, count in
                               sorted(mix.items(), key=lambda pair: (-pair[1], pair[0]))]
        snapshots[site_id] = {"siteId": site_id, "cellMeters": SHOP_CELL_METERS,
                              "categories": categories, "rings": rings}
    return snapshots


def source(key, label, url, as_of, license_):
    return {"id": key, "label": label, "url": url, "asOf": as_of, "license": license_}


def build(folder, as_of):
    metro = core.read_json(DATA / "clinic-metro.json")
    context = core.read_json(DATA / "clinic/context-public.json")
    stocks = [core.read_json(DATA / f"real/apartments/{code}.json") for code in ("11", "41")]
    if stocks[0]["source"] != stocks[1]["source"]:
        raise ValueError("서울과 경기 단지의 기준일·원천이 다릅니다.")
    stock = {"source": stocks[0]["source"], "items": [item for part in stocks for item in part["items"]]}
    candidates, comparisons = make_sites(metro, context)
    sites = candidates + comparisons
    sources = []
    for key in ("hira", "shops", "pop-legal"):
        info = core.source_info(folder, key)
        sources.append(source(key, info["label"], info["url"], info["asOf"], info["license"]))
    house = core.read_json(folder / "households-legal.meta.json")
    house_date = date.fromisoformat(house["name"].rsplit("_", 1)[-1]).isoformat()
    apartments, rail, bus = stock["source"], metro["source"], context["sources"]["bus"]
    sources.extend([
        source("households-legal", "행정안전부 법정동 세대원수별 세대수", house["url"],
               house_date, "이용허락범위 제한 없음"),
        source("apartments", apartments["label"], apartments["basicUrl"], apartments["asOf"], apartments["license"]),
        source("metro", "국가철도공단 도시철도 역사정보 · 노선 확인일", rail["url"], rail["checkedAt"],
               "국가철도공단 표준데이터 이용허락범위 제한 없음"),
        source("gtx-transfer", "국토교통부 성남역 GTX-A·경강선 환승 안내",
               "https://gits.gg.go.kr/web/newboard/3386.do?idx=193074272&mode=view", "2024-03-21", "노선 사실 대조"),
        source("bus", "국토교통부 TAGO 버스정류장 위치정보", bus["url"], bus["asOf"], bus["license"]),
        source("boundary", "국가공간정보포털 법정동 경계 가공 KnellBalm",
               "https://github.com/KnellBalm/kr-admin-geojson", "2023-07-29", "출처표시"),
    ])
    if any(info["asOf"] > as_of for info in sources):
        raise ValueError("집계 기준일 이후 자료가 있습니다.")
    legal, index = match_regions(sites)
    dates = {entry["id"]: entry["asOf"] for entry in sources}
    add_residents_and_stock(sites, folder, dates["pop-legal"], house_date, stock)
    diagnostics = collect_medical(sites, folder, index, legal, date.fromisoformat(dates["hira"]))
    shop_areas = collect_shops(sites, folder)
    for snapshot in shop_areas.values():
        snapshot["asOf"] = dates["shops"]
    data = {"version": 2, "asOf": as_of, "sources": sources, "diagnostics": diagnostics,
            "sites": candidates, "comparisonSites": comparisons}
    return data, shop_areas


def publish_json(path, data):
    content = json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n"
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as file:
        temporary = Path(file.name)
    try:
        temporary.write_text(content, encoding="utf-8", newline="\n")
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=INPUT)
    parser.add_argument("--output", type=Path, default=ROOT / "src/opening-guide-data.json")
    parser.add_argument("--as-of", type=date.fromisoformat, required=True)
    args = parser.parse_args()
    data, shop_areas = build(args.input, args.as_of.isoformat())
    for site_id, snapshot in shop_areas.items():
        publish_json(args.output.parent / "opening-guide/shop-areas" / (site_id + ".json"), snapshot)
    publish_json(args.output, data)
    print(f"{len(data['sites'])} candidates, {len(data['comparisonSites'])} comparison stations.")


if __name__ == "__main__":
    main()
