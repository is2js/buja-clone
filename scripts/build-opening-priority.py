"""Build 1 km capital-sensitive field comparisons. Run from the repository with py -3."""
import csv
from hashlib import sha256
import importlib.util
import json
from datetime import date, timedelta
from pathlib import Path
import subprocess
import sys
import tempfile
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "scripts"
DESTINATION = ROOT / "src/opening-priority/data.json"


def load_module(name, filename):
    spec = importlib.util.spec_from_file_location(name, SCRIPTS / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def read(relative):
    return json.loads((ROOT / relative).read_bytes())


def build():
    guide = load_module("priority_guide", "build-opening-guide.py")
    finance = load_module("priority_finance", "build-clinic-location-finance.py")
    original = read("src/opening-guide-data.json")
    sources = {source["id"]: source for source in original["sources"]}
    metro = read("public/data/clinic-metro.json")
    input_dir = guide.INPUT
    for source in ("hira", "shops"):
        if guide.core.source_info(input_dir, source)["asOf"] != sources[source]["asOf"]:
            raise ValueError("원자료와 기존 임장 가이드 분기가 다릅니다.")
    new_stations = [
        ("yatap", "야탑", "수인분당선"), ("moran", "모란", "수인분당선"),
        ("taepyeong", "태평", "수인분당선"), ("dandaeogeori", "단대오거리", "8호선"),
    ]
    added = [guide.station_site(site_id, name, line, metro["stations"]) for site_id, name, line in new_stations]
    for site in added:
        site["rings"] = {str(r): dict.fromkeys((*guide.MEDICAL_KEYS, "shops"), 0) for r in guide.RADII}
        site["nearby"] = []
    # Include Seongnam's Sujeong and Jungwon districts in the guide's address conflict check.
    guide.TARGET_GU = guide.TARGET_GU | {"41131", "41133"}
    legal, spatial_index = guide.match_regions(added)
    guide.collect_medical(added, input_dir, spatial_index, legal, date.fromisoformat(sources["hira"]["asOf"]))
    new_korean = {c["id"]: [] for s in added for c in s["nearby"] if c["kind"] == "koreanClinic"}
    for s in added:
        for c in s["nearby"]:
            if c["kind"] == "koreanClinic":
                new_korean[c["id"]].append(c)
    with ZipFile(input_dir / "hira.bin") as archive:
        member, = [n for n in archive.namelist() if n.startswith("1.") and n.endswith(".csv")]
        with guide.core.csv_member(archive, member, "cp949") as file:
            for record in csv.DictReader(file):
                for c in new_korean.get(sha256(record["암호화요양기호"].encode()).hexdigest()[:20], ()):
                    c["address"] = record["주소"].strip()
    guide.collect_shops(added, input_dir)
    sites = original["sites"] + original["comparisonSites"] + added
    for site in sites:
        site["province"] = "서울" if site["area"].startswith("서울") else "경기"
    raw = subprocess.check_output(["node", str(SCRIPTS / "opening-priority-measures.mjs")],
                                  input=json.dumps({"sites": sites, "new": [entry[0] for entry in new_stations],
                                                    "snapshotDate": sources["hira"]["asOf"]}).encode())
    rows = json.loads(raw)
    transit_snapshot = read("src/opening-guide/station-traffic.json")
    sys.path.append(str(ROOT / "work/priority-runtime"))
    rail = load_module("priority_transit", "build-station-traffic.py")
    rail.SEOUL_LINES["8호선"] = "8호선"
    start, end = [date.fromisoformat(part) for part in transit_snapshot["period"].split("~")]
    dates = [(start + timedelta(days=i)).isoformat() for i in range((end - start).days + 1)]
    months = sorted({d[:7].replace("-", "") for d in dates})
    keys = {(line, site["name"].removesuffix("역")) for site in added for line in site["lines"]}
    card = rail.collect_seoul(ROOT / "work/station-traffic-input", months, dates, keys)
    traffic = rail.build(added, dates, card)["sites"]
    for row in rows:
        if row["id"] in traffic:
            row["dailyTraffic"] = traffic[row["id"]]["dailyEvents"]
            row["trafficStatus"] = traffic[row["id"]]["status"]
    rates = finance.rent_records()
    # Every reference point is checked against the same original polygon release.
    clinic_records = {}
    for row in rows:
        for nearby in row["nearby"]:
            if nearby["kind"] == "koreanClinic" and nearby["meters"] <= 500:
                # For the very few cross-border clinics take the actual registered address.
                address = nearby.get("address") or ""
                province = next((k for k, full in finance.PROVINCES.items()
                                 if address and address.split()[0] in (k, full)), None)
                if province:
                    clinic_records[nearby["id"]] = {**nearby, "province": province}
    points = sites + list(clinic_records.values())
    matches = finance.rent_market_matches(rates, points)
    for row, site in zip(rows, sites, strict=True):
        ref = None
        province, area = site["province"], matches.get(site["id"])
        kind = "anchor" if area else "unknown"
        if not area:
            ref = next((clinic for clinic in row["nearby"] if clinic["meters"] <= 500
                        and clinic["kind"] == "koreanClinic" and matches.get(clinic["id"])), None)
            if ref:
                kind = "street"
                province = clinic_records[ref["id"]]["province"]
                area = matches[ref["id"]]
        price = rates[province][area]["2층"] if area else None
        row["rent"] = {"kind": kind, "label": area, "wonPerM2": price,
                       "monthlyManwon": price / 100 if price is not None else None,
                       "reference": {key: ref[key] for key in ("id", "name", "address", "coordinate", "meters")} if ref else None}
    housing = read("public/data/real/apartments/catchment.json")
    payload = {
        "origin": {"label": "성남낙생 A-1 사업지 안내점", "coordinate": [127.081781, 37.3572089],
                   "sourceUrl": "https://www.elife.co.kr/MPopo_list01.action?commonMap.CD_BIZ_LND=210114"},
        "radiusM": 1000, "rentFloor": 2, "rentAreaM2": 100, "rentPeriod": "2026년 3분기",
        "hiraAsOf": sources["hira"]["asOf"], "shopsAsOf": sources["shops"]["asOf"],
        "rosterCheckedOn": read("src/opening-guide/clinic-roster-checks.json")["checkedOn"],
        "sources": [{"label": sources[key]["label"], "url": sources[key]["url"], "asOf": sources[key]["asOf"]}
                    for key in ["hira", "shops", "metro", "bus"]]
                   + [{"label": "한국부동산원 집합상가 층별 임대료", "asOf": "2026년 3분기", "url": finance.REPORT + "3996"},
                      {"label": "한국부동산원 조사상권 구획도", "asOf": "2026년 3분기 대조", "url": finance.REPORT + "3516"}]
                   + [{"label": item["label"], "asOf": transit_snapshot["period"], "url": item["url"]}
                      for item in transit_snapshot["sources"]]
                   + [{"label": item["label"], "asOf": item["asOf"], "url": item["url"]}
                      for key, item in housing["sources"].items() if key in ("seoul", "gg", "suwon")],
        "sites": rows,
    }
    DESTINATION.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", dir=DESTINATION.parent, encoding="utf-8", newline="\n", delete=False) as temp:
        json.dump(payload, temp, ensure_ascii=False, separators=(",", ":"))
        temp.write("\n")
    Path(temp.name).replace(DESTINATION)
    print(f"{len(rows)}개 기준점, 임대료 조사상권 직접 {sum(r['rent']['kind']=='anchor' for r in rows)}, 인접 {sum(r['rent']['kind']=='street' for r in rows)}")


if __name__ == "__main__":
    build()
