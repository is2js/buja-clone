"""Build resident and business counts by Namhae town, legal village and county-office radius."""
import argparse
import csv
import io
import json
import math
import re
import runpy
from collections import Counter
from datetime import date
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
GIMHAE = runpy.run_path(str(ROOT / "scripts/build-gimhae-shops.py"))
RADII, meters = GIMHAE["RADII"], GIMHAE["meters"]
COUNTY = "48840"
SOURCE_FILES = {
    "population": "pop-legal", "adminPopulation": "pop-admin",
    "households": "households-legal", "shops": "shops",
}
SENIOR_FIELDS = [
    f"{age}세{sex}" if age < 110 else f"110세이상 {sex}"
    for sex in ("남자", "여자") for age in range(65, 111)
]


def source(folder, key):
    meta = json.loads((folder / f"{key}.meta.json").read_bytes())
    label, day = meta["name"].rsplit("_", 1)
    return {"label": label, "url": meta["url"], "asOf": date.fromisoformat(
        f"{day[:4]}-{day[4:6]}-{day[6:]}").isoformat(), "license": "이용허락범위 제한 없음"}


def region_rows(folder, key, code_field, as_of):
    rows = {}
    with (folder / f"{key}.bin").open(encoding="cp949", newline="") as stream:
        for row in csv.DictReader(stream):
            code = row[code_field].strip()
            if not code.startswith(COUNTY):
                continue
            if (not re.fullmatch(r"\d{10}", code) or row["시군구명"] != "남해군"
                    or row["기준연월"] != as_of or code in rows):
                raise ValueError(f"{key} 지역코드·기준일·중복 확인 필요: {code}")
            rows[code] = row
    if not rows:
        raise ValueError(f"{key} 남해군 자료 없음")
    return rows


def count(row, key):
    value = int(row[key].replace(",", ""))
    if value < 0:
        raise ValueError(f"음수 통계: {key}")
    return value


def population(row):
    return {"population": count(row, "계"), "age65Plus": sum(count(row, k) for k in SENIOR_FIELDS)}


def accumulate(target, row, keys):
    for key in keys:
        target[key] = target.get(key, 0) + row[key]


def read_residents(folder, sources):
    legal = region_rows(folder, "pop-legal", "법정동코드", sources["population"]["asOf"])
    admin = region_rows(folder, "pop-admin", "행정기관코드", sources["adminPopulation"]["asOf"])
    homes = region_rows(folder, "households-legal", "법정동코드", sources["households"]["asOf"])
    if set(legal) != set(homes) or len({sources[k]["asOf"] for k in ("population", "adminPopulation", "households")}) != 1:
        raise ValueError("주민등록 세 자료의 지역 범위와 기준월을 확인하세요.")
    towns = {k: {"name": row["읍면동명"], "households": 0, "mix": Counter(), **population(row)}
             for k, row in admin.items()}
    villages, totals = {}, {}
    for code, row in legal.items():
        town = code[:8] + "00"
        if (town not in towns or towns[town]["name"] != row["읍면동명"] or not row["리명"]
                or row["리명"] != homes[code]["리명"] or row["읍면동명"] != homes[code]["읍면동명"]):
            raise ValueError(f"읍면·법정리 연결 확인 필요: {code}")
        village = {"name": row["리명"], "townCode": town, **population(row),
                   "households": count(homes[code], "전체세대수"), "mix": Counter()}
        villages[code] = village
        accumulate(totals.setdefault(town, {}), village, ("population", "age65Plus", "households"))
    county = {"mix": Counter()}
    for code, town in towns.items():
        check = totals[code]
        if any(check[key] != town[key] for key in ("population", "age65Plus")):
            raise ValueError(f"법정리 합계가 행정 읍면 주민등록 인구와 다릅니다: {code}")
        town["households"] = check["households"]
        accumulate(county, town, ("population", "age65Plus", "households"))
    return towns, villages, county


def read_shops(folder, as_of, center, towns, villages, county):
    rings = {radius: {"mix": Counter()} for radius in RADII}
    seen, missing_xy, missing_village = set(), 0, 0
    with ZipFile(folder / "shops.bin") as archive:
        month = as_of[:7].replace("-", "")
        member, = [n for n in archive.namelist() if "_경남_" in n and n.endswith(month + ".csv")]
        with io.TextIOWrapper(archive.open(member), encoding="utf-8-sig", newline="") as stream:
            for row in csv.DictReader(stream):
                if row["시군구코드"] != COUNTY:
                    continue
                key = row["상가업소번호"].strip()
                if not key or key in seen:
                    raise ValueError(f"상가업소번호 누락·중복 확인 필요: {key}")
                seen.add(key)
                town = row["행정동코드"].strip().ljust(10, "0")
                legal = row["법정동코드"].strip()
                category = row["상권업종대분류명"].strip() or "미분류"
                if town not in towns or row["행정동명"] != towns[town]["name"]:
                    raise ValueError(f"상가 읍면코드 변경 확인 필요: {town}")
                county["mix"][category] += 1
                towns[town]["mix"][category] += 1
                if not legal:
                    missing_village += 1
                elif legal not in villages or villages[legal]["townCode"] != town:
                    raise ValueError(f"업소 법정리 코드와 읍면 연계 확인 필요: {legal}")
                else:
                    villages[legal]["mix"][category] += 1
                try:
                    x, y = float(row["경도"]), float(row["위도"])
                except (TypeError, ValueError):
                    x, y = math.nan, math.nan
                # Broad county envelope rejects swapped axes and other outliers. Legal counts keep such records.
                if not (127.7 < x < 128.2 and 34.55 < y < 35.0):
                    missing_xy += 1
                    continue
                distance = meters(x, y, center)
                for radius in RADII:
                    if distance <= radius:
                        rings[radius]["mix"][category] += 1
    for record in [county, *towns.values(), *villages.values(), *rings.values()]:
        record["shops"] = sum(record["mix"].values())
        record["mix"] = dict(sorted(record["mix"].items(), key=lambda x: (-x[1], x[0])))
    if not seen or not rings[1500]["shops"]:
        raise ValueError("업소 원본 범위 또는 군청 좌표 확인 필요")
    return rings, {"shopsMissingCoordinates": missing_xy, "shopsMissingVillageCode": missing_village,
                   "townCount": len(towns), "villageCount": len(villages), "shopRecords": len(seen)}


def build(folder, regions):
    sources = {k: source(folder, v) for k, v in SOURCE_FILES.items()}
    towns, villages, county = read_residents(folder, sources)
    geography = json.loads(regions.read_bytes())
    roster = geography["regions"]
    if ({k: v["name"] for k, v in towns.items()} != {r["code"]: r["name"] for r in roster}
            or {k: (v["name"], v["townCode"]) for k, v in villages.items()} !=
            {v["code"]: (v["name"], t["code"]) for t in roster for v in t["ris"]}):
        raise ValueError("사용 중인 읍면·법정리 경계와 주민등록 자료의 코드를 확인하세요.")
    coordinate = geography["hall"]["coordinate"]
    x, y = coordinate
    if not (127.87 < x < 127.93 and 34.81 < y < 34.86):
        raise ValueError("군청 대표점 경위도를 확인하세요.")
    rings, coverage = read_shops(folder, sources["shops"]["asOf"], {"lng": x, "lat": y}, towns, villages, county)
    return {"sources": sources, "county": county, "towns": towns, "villages": villages,
            "office": {"coordinate": coordinate, "rings": rings}, "coverage": coverage}


def save(output, data):
    with NamedTemporaryFile(dir=output.parent, delete=False) as tmp:
        stage = Path(tmp.name)
    try:
        stage.write_bytes((json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n").encode("utf-8"))
        stage.replace(output)
    finally:
        stage.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=ROOT / "work/clinic-input")
    parser.add_argument("--regions", type=Path, default=ROOT / "src/namhae-regions.json")
    parser.add_argument("--output", type=Path, default=ROOT / "src/namhae-market.json")
    args = parser.parse_args()
    data = build(args.input, args.regions)
    save(args.output, data)
    print(args.output.name, data["coverage"])


if __name__ == "__main__":
    main()
