"""Match Kimhae housing-complex playground points to REB apartments, then count station rings."""
import argparse
import csv
import io
import json
import math
import re
import tempfile
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / "work/apartment-input"
CITY = "경상남도 김해시 "
POINT_URL = "https://www.data.go.kr/data/15092974/fileData.do"
RADII = (500, 1000, 1500)


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def meters(a, b):
    lon_a, lat_a, lon_b, lat_b = map(math.radians, (*a, *b))
    h = math.sin((lat_b - lat_a) / 2) ** 2
    h += math.cos(lat_a) * math.cos(lat_b) * math.sin((lon_b - lon_a) / 2) ** 2
    return 2 * 6_371_008.8 * math.asin(math.sqrt(h))


def point(row):
    try:
        lng, lat = float(row["경도"]), float(row["위도"])
    except (TypeError, ValueError):
        return None
    return (lng, lat) if 128.5 < lng < 129.05 and 35.05 < lat < 35.45 else None


def road_key(value):
    # Both registries must identify the same road and main/sub building number.
    match = re.match(r"^(?:(\S+[읍면]) )?(\S+(?:로|길)) (\d+(?:-\d+)?)(?=[ (]|$)", value)
    return match.groups() if match else None


def complexes(apartments, csv_file):
    roads, lots = defaultdict(list), defaultdict(list)
    eligible = [a for a in apartments if a["kind"] == "apartment" and a["address"].startswith(CITY)]
    for a in eligible:
        address = a["address"][len(CITY):].strip()
        lots[address].append(a)
        road = (a["roadAddress"] or "").removeprefix(CITY).strip()
        township = address.split()[0]
        if township.endswith(("읍", "면")) and not road.startswith(township + " "):
            road = township + " " + road
        key = road_key(road)
        if key:
            roads[key].append(a)
    raw = csv_file.read_bytes()
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("cp949")
    reader = csv.DictReader(io.StringIO(text, newline=""))
    required = {"시설번호", "주소", "지역분류", "설치장소", "위도", "경도"}
    if not required <= set(reader.fieldnames or []):
        raise ValueError("김해시 놀이시설 CSV 열을 확인하세요.")
    groups, rows_by_id, diagnostics = defaultdict(set), {}, Counter()
    for row in reader:
        if row["설치장소"].strip() != "주택단지":
            continue
        diagnostics["residentialPlaygroundRows"] += 1
        location, addr = point(row), row["주소"].strip()
        if not location or not addr.startswith(CITY):
            continue
        short = addr[len(CITY):].strip()
        key = road_key(short)
        found = roads.get(key, []) if key else lots.get(short.split("(")[0].strip(), [])
        if len(found) != 1:
            continue
        a = found[0]
        region = row["지역분류"].split()
        if len(region) != 3 or region[1] != "김해시" or region[2] != a["address"][len(CITY):].split()[0]:
            continue
        groups[a["id"]].add(location)
        rows_by_id[a["id"]] = a
    owners = Counter(pt for pts in groups.values() for pt in pts)
    result = []
    for uid, pts in groups.items():
        # Discard shared points and broad clusters. Pick an actual observed point.
        if any(owners[pt] > 1 for pt in pts):
            diagnostics["sharedPointComplexes"] += 1
            continue
        if any(meters(pt, other) > 400 for pt in pts for other in pts):
            diagnostics["dispersedComplexes"] += 1
            continue
        location = min(pts, key=lambda p: (sum(meters(p, q) for q in sorted(pts)), p))
        a = rows_by_id[uid]
        if not isinstance(a["households"], int) or a["households"] <= 0:
            diagnostics["missingHouseholdComplexes"] += 1
            continue
        result.append({"id": uid, "name": a["name"], "households": a["households"], "coordinate": location})
    if not result or not eligible:
        raise ValueError("원천 대조 결과가 비었습니다. 기존 산출물을 보존합니다.")
    diagnostics.update({"cityRebApartments": len(eligible), "cityMatchedApartments": len(result),
                        "cityRebHouseholds": sum(a["households"] or 0 for a in eligible),
                        "cityMatchedHouseholds": sum(a["households"] for a in result)})
    return result, dict(diagnostics)


def generate(args):
    transit = read_json(args.stations)
    reb = read_json(args.apartments)
    point_date = date.fromisoformat(args.points_as_of).isoformat()
    complexes_list, diagnostics = complexes(reb["items"], args.playgrounds)
    sources = {
        "households": {"label": reb["source"]["label"], "url": reb["source"]["basicUrl"], "asOf": reb["source"]["asOf"]},
        "points": {"label": "김해시 어린이 놀이시설 현황 · 주택단지 주소 참조점", "url": POINT_URL, "asOf": point_date},
    }
    sites = {}
    for station in transit["stations"]:
        center = (station["lng"], station["lat"])
        nearby = sorted(((meters(center, a["coordinate"]), a) for a in complexes_list), key=lambda pair: (pair[0], pair[1]["id"]))
        if station["id"] in sites:
            raise ValueError("중복 역 ID")
        rings = sites[station["id"]] = {}
        for radius in RADII:
            members = [{**a, "meters": round(distance)} for distance, a in nearby if distance <= radius]
            rings[radius] = {"households": sum(a["households"] for a in members) if members else None,
                             "complexCount": len(members), "complexes": members}
    if not sites:
        raise ValueError("역 자료가 비었습니다.")
    return {"sources": sources, "sites": sites, "diagnostics": diagnostics,
            "coverage": "김해시 주택단지 놀이시설의 주소와 한국부동산원 아파트가 하나로 일치한 단지만 합산했습니다. 거리 기준은 단지 내 시설 등록 좌표이며 배후세대는 확인된 단지의 공급 세대수입니다. 입주 가구와 실제 도보권은 현장에서 확인하세요. 대조된 단지가 없는 범위는 자료 없음으로 표시합니다."}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--playgrounds", type=Path, default=CACHE / "gimhae-playgrounds.csv")
    parser.add_argument("--points-as-of", required=True, help="김해시 원본에 기재된 자료 기준일")
    parser.add_argument("--apartments", type=Path, default=ROOT / "public/data/real/apartments/48.json")
    parser.add_argument("--stations", type=Path, default=ROOT / "src/gimhae-transit.json")
    parser.add_argument("--output", type=Path, default=ROOT / "src/gimhae-catchment.json")
    args = parser.parse_args()
    result = generate(args)
    with tempfile.NamedTemporaryFile(dir=args.output.parent, delete=False, suffix=".tmp", encoding="utf-8", mode="w", newline="\n") as file:
        staged = Path(file.name)
        try:
            json.dump(result, file, ensure_ascii=False, separators=(",", ":"))
            file.write("\n")
        except BaseException:
            file.close()
            staged.unlink(missing_ok=True)
            raise
    try:
        staged.replace(args.output)
    finally:
        staged.unlink(missing_ok=True)
    print(result["diagnostics"])
    for station, rings in result["sites"].items():
        print(station, {r: (v["complexCount"], v["households"]) for r, v in rings.items()})
