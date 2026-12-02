"""Aggregate the SEMAS Gyeongnam quarter around the verified Gimhae station points."""
import csv
import io
import json
import math
import re
from collections import Counter
from datetime import date
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
RADII = (500, 1000, 1500)


def meters(x, y, station):
    a, b = math.radians(y), math.radians(station["lat"])
    h = math.sin((b - a) / 2) ** 2 + math.cos(a) * math.cos(b) * math.sin(math.radians(station["lng"] - x) / 2) ** 2
    return 12742017.6 * math.asin(math.sqrt(min(h, 1)))


def main():
    folder = ROOT / "work/clinic-input"
    meta = json.loads((folder / "shops.meta.json").read_bytes())
    day = re.search(r"_(\d{4})(\d{2})(\d{2})$", meta["name"])
    as_of = date.fromisoformat("-".join(day.groups())).isoformat()
    stations = json.loads((ROOT / "src/gimhae-transit.json").read_bytes())["stations"]
    sites = {s["id"]: {r: {"shops": 0, "mix": Counter()} for r in RADII} for s in stations}
    seen, unlocated = set(), 0
    with ZipFile(folder / "shops.bin") as archive:
        member, = [n for n in archive.namelist() if "_경남_" in n and n.endswith(as_of[:7].replace("-", "") + ".csv")]
        with io.TextIOWrapper(archive.open(member), encoding="utf-8-sig", newline="") as stream:
            for row in csv.DictReader(stream):
                if row["시군구명"] != "김해시":
                    continue
                key = row["상가업소번호"].strip()
                if not key:
                    raise ValueError("김해시 상가업소번호 결측")
                if key in seen:
                    continue
                seen.add(key)
                try:
                    x, y = float(row["경도"]), float(row["위도"])
                except ValueError:
                    unlocated += 1
                    continue
                if not (128 < x < 130 and 34 < y < 36):
                    unlocated += 1
                    continue
                category = row["상권업종대분류명"] or "미분류"
                for s in stations:
                    distance = meters(x, y, s)
                    for r in RADII:
                        if distance > r:
                            continue
                        ring = sites[s["id"]][r]
                        ring["shops"] += 1
                        ring["mix"][category] += 1
    if not seen or not any(rings[1500]["shops"] for rings in sites.values()):
        raise ValueError("김해 상권 원본과 기준점 확인 필요")
    data = {"source": {"label": "소상공인시장진흥공단 상가(상권)정보", "url": meta["url"], "asOf": as_of,
                       "license": "이용허락범위 제한 없음"}, "unlocated": unlocated, "cityRecords": len(seen),
            "centers": {s["id"]: [s["lng"], s["lat"]] for s in stations}, "sites": sites}
    output = ROOT / "src/gimhae-shops.json"
    stage = output.with_suffix(".tmp")
    stage.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    stage.replace(output)


if __name__ == "__main__":
    main()
