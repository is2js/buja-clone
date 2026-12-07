"""Read public HIRA/SEMAS source archives for the clinic location study generator."""
import csv
import importlib.util
import json
import math
import sys
from collections import defaultdict
from datetime import date
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("guide", ROOT / "scripts/build-opening-guide.py")
guide = importlib.util.module_from_spec(spec)
spec.loader.exec_module(guide)


def nearby_shops(folder, clinics, radius):
    # Index the targets, then stream both official province files once. Small envelope
    # rectangles only accelerate screening; unrounded great-circle distance decides.
    targets = defaultdict(list)
    counts = {r["id"]: dict(total=0, retail=0, education=0, services=0) for r in clinics}
    for r in clinics:
        x, y = r["coordinate"]
        for i in range(math.floor((x-radius/80000)*100), math.floor((x+radius/80000)*100)+1):
            for j in range(math.floor((y-radius/110000)*100), math.floor((y+radius/110000)*100)+1):
                targets[i, j].append(r)
    seen = set()
    categories = {"소매":"retail", "교육":"education", "수리·개인":"services"}
    with ZipFile(folder / "shops.bin") as archive:
        for province in ("서울", "경기"):
            member, = [n for n in archive.namelist() if f"_{province}_" in n and n.endswith(".csv")]
            covered = False
            with guide.core.csv_member(archive, member, "utf-8-sig") as file:
                for row in csv.DictReader(file):
                    p = guide.core.numbers(row["경도"], row["위도"])
                    if not p:
                        continue
                    near = targets.get((math.floor(p[0]*100), math.floor(p[1]*100)))
                    if not near:
                        continue
                    key = row["상가업소번호"].strip()
                    if not key:
                        raise ValueError("상가업소번호 누락")
                    if key in seen:
                        continue
                    seen.add(key)
                    category = categories.get(row["상권업종대분류명"].strip())
                    for clinic in near:
                        if guide.haversine(p, clinic["coordinate"]) <= radius:
                            covered = True
                            count = counts[clinic["id"]]
                            count["total"] += 1
                            if category:
                                count[category] += 1
            if not covered:
                raise ValueError(f"{province} 기관 주변에 확인된 상가 자료가 없습니다.")
    return counts


def providers(folder, request):
    # Reuse the guide's exclusions for conflicting legal addresses and coordinates.
    # Querying around each clinic also includes competitors outside all guide rings.
    legal, index = guide.match_regions(request["anchors"])
    as_of = date.fromisoformat(request["snapshotAsOf"])
    with ZipFile(folder / "hira.bin") as archive:
        active, _ = guide.read_providers(request["clinics"], archive, index, legal, as_of)
        rows = {key: point for key, (point, _, _) in active.items() if point["kind"] in ("clinic", "koreanClinic")}
        hospital_csv, = [n for n in archive.namelist() if n.startswith("1.") and n.endswith(".csv")]
        with guide.core.csv_member(archive, hospital_csv, "cp949") as file:
            for row in csv.DictReader(file):
                point = rows.get(row["암호화요양기호"])
                if point:
                    point["address"] = row["주소"].strip()
        department_csv, = [n for n in archive.namelist() if n.startswith("5.") and "진료과목" in n]
        with guide.core.csv_member(archive, department_csv, "cp949") as file:
            for row in csv.DictReader(file):
                point = rows.get(row["암호화요양기호"])
                if point and point["kind"] == "clinic" and row["진료과목코드명"].strip():
                    point["hasDepartments"] = True
                    if row["진료과목코드명"].strip() in ("정형외과", "마취통증의학과"):
                        point["painOrOrtho"] = True
    if not rows:
        raise ValueError("의료기관 자료가 비어 있습니다.")
    return list(rows.values())


def main():
    request = json.loads(sys.stdin.buffer.read())
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else guide.INPUT
    for key, expected in (("hira", request["snapshotAsOf"]), ("shops", request["shopDate"])):
        if guide.core.source_info(folder, key)["asOf"] != expected:
            raise ValueError(f"{key} 원본과 가이드의 기준일이 다릅니다.")
    result = {"providers": providers(folder, request), "shops": nearby_shops(folder, request["clinics"], request["shopRadiusM"])}
    sys.stdout.buffer.write(json.dumps(result, ensure_ascii=False, separators=(",", ":")).encode("utf8"))


if __name__ == "__main__":
    main()
