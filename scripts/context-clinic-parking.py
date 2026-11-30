"""Prepare the independent municipal public-parking extracts for the public profile."""
import argparse
import csv
import json
import os
import re
import tempfile
from collections import defaultdict
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SEOUL = "https://data.seoul.go.kr/dataList/OA-13122/S/1/datasetView.do"
GG = "https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=JHB0Z0DW2XWE342WQLR312739290&infSeq=1"


def clock(value):
    value = value.strip().replace(":", "")
    if not re.fullmatch(r"(?:[01]\d|2[0-3])[0-5]\d|2400", value):
        return ""
    return value[:2] + ":" + value[2:]


def date_value(raw):
    if re.fullmatch(r"\d{8}", raw):
        raw = raw[:4] + "-" + raw[4:6] + "-" + raw[6:]
    try:
        return date.fromisoformat(raw[:10]).isoformat()
    except ValueError:
        return ""


def parking_row(row, kind):
    seoul = kind == "seoul"
    if not seoul:
        if row["주차장구분"] != "공영" or not any("성남시 " in row[k] for k in ["소재지도로명주소", "소재지지번주소"]):
            return None
    try:
        x, y = float(row["경도"]), float(row["위도"])
    except (ValueError, TypeError):
        return None
    # Discard switched/out-of-city coordinates. Source jurisdiction controls eligibility.
    if not (126.7 <= x <= 127.3 and 37.29 <= y <= 37.73):
        return None
    code = row["주차장코드" if seoul else "주차장관리번호"].strip()
    name = row["주차장명"].strip()
    when = date_value(row["최종데이터 동기화 시간" if seoul else "데이터기준일자"])
    if not (code and name and when):
        return None
    hours = []
    for day in (["평일", "주말", "공휴일"] if seoul else ["평일", "토요일", "공휴일"]):
        if seoul:
            start, end = (clock(row[f"{day} 운영 {s}시각(HHMM)"]) for s in ["시작", "종료"])
        else:
            start, end = (clock(row[f"{day}운영{s}시각"]) for s in ["시작", "종료"])
        if start and end and start != end:
            hours.append(f"{day} {start}~{end}")
    point = {"id": f"parking:{kind}:{code}", "kind": "parking", "name": name,
             "coordinate": [round(x, 6), round(y, 6)], "asOf": when}
    if hours:
        point["hours"] = " / ".join(hours)
    fee = row["유무료구분명" if seoul else "요금정보"].strip()
    minutes = row["기본 주차 시간(분 단위)" if seoul else "주차기본시간"].strip()
    price = row["기본 주차 요금" if seoul else "주차기본요금"].strip()
    if fee == "유료" and minutes.isdigit() and int(minutes) > 0 and price.isdigit():
        fee += f" · 기본 {minutes}분 {int(price):,}원"
    if fee:
        point["fee"] = fee
    spaces = row["총 주차면" if seoul else "주차구획수"].strip()
    if spaces.isdigit():
        point["spaces"] = int(spaces)
    return point


def build(folder):
    points = []
    for kind, filename in [("seoul", "seoulparking"), ("gg", "ggparking")]:
        grouped = defaultdict(list)
        with (folder / filename).open(encoding="cp949", newline="") as file:
            for row in csv.DictReader(file):
                p = parking_row(row, kind)
                if p:
                    grouped[p["id"]].append(p)
        if not grouped:
            raise ValueError(f"{filename} 유효한 공영주차장이 없습니다")
        for group in grouped.values():
            places = sorted(group, key=lambda p: p["coordinate"])
            # Choose one actual reported point. On-street spaces may each have their own coordinates.
            pin = dict(places[len(places)//2])
            if len({tuple(p["coordinate"]) for p in places}) > 1:
                pin.pop("spaces", None)
            for key in ["fee", "hours", "spaces"]:
                if len({p.get(key) for p in places}) > 1:
                    pin.pop(key, None)
            points.append(pin)
    points.sort(key=lambda p: p["id"])
    dates = sorted({p["asOf"] for p in points})
    counts = {j: sum(p["id"].startswith(f"parking:{j}:") for p in points) for j in ["seoul", "gg"]}
    source = {"label": "서울시 공영주차장 안내 · 경기도 주차장 정보 현황", "url": SEOUL,
              "license": "서울 이용허락범위 제한 없음 · 경기 상업적 이용 및 콘텐츠 변경 허용", "publicAllowed": True,
              "coverage": f"서울 공영주차장 {counts['seoul']}곳 · 성남 공영주차장 {counts['gg']}곳",
              "status": "partial", "asOf": dates[0] + " ~ " + dates[-1], "count": len(points),
              "note": f"서울시 주차정보안내시스템의 동기화일과 경기도의 행별 기준일입니다. 경기도 경기데이터드림 {GG} · 노상 여러 구획은 원천 좌표 한 곳으로 묶고 합산 면수는 생략했습니다. 현재 잔여면은 현장에서 확인하세요."}
    return {"source": source, "points": points}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dir", type=Path, default=ROOT / "work/clinic-context-input")
    args = parser.parse_args()
    snapshot = build(args.dir)
    target = args.dir / "parking-public.json"
    if target.exists() and len(snapshot["points"]) < len(json.loads(target.read_bytes())["points"])*.8:
        raise ValueError("주차장 수가 20% 넘게 줄었습니다. 원본을 확인하세요")
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=target.parent, delete=False) as temp:
        json.dump(snapshot, temp, ensure_ascii=False, separators=(",", ":"))
    os.replace(temp.name, target)
    print(snapshot["source"]["coverage"], snapshot["source"]["asOf"])


if __name__ == "__main__":
    main()
