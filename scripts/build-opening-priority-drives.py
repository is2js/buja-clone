"""Refresh the public road comparison from the published development map, in two OSRM table requests."""
import datetime
import json
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = [127.081781, 37.3572089]
SERVICE = "https://routing.openstreetmap.de/routed-car/table/v1/driving/"


def dataset(path):
    return json.loads((ROOT / path).read_text(encoding="utf-8"))


def table(coords, sources, destinations):
    points = ";".join(",".join(map(str, point)) for point in coords)
    query = urllib.parse.urlencode(dict(sources=sources, destinations=destinations, annotations="distance,duration"))
    req = urllib.request.Request(SERVICE + points + "?" + query,
                                 headers={"User-Agent": "Buja-Opening-Guide/1.0 (+https://github.com/is2js/buja-clone)"})
    with urllib.request.urlopen(req, timeout=35) as response:
        data = json.load(response)
    if data.get("code") != "Ok":
        raise ValueError("Check the OSRM table response before replacing the snapshot")
    return data


def main():
    guide = dataset("src/opening-guide-data.json")
    stops = guide["sites"] + guide["comparisonSites"]
    stations = dataset("public/data/clinic-metro.json")["stations"]
    for id_, name in [("moran", "모란"), ("yatap", "야탑"), ("taepyeong", "태평"), ("dandaeogeori", "단대오거리")]:
        station, = [s for s in stations if s["name"] == name]
        stops.append({"id": id_, "coordinate": station["coordinate"]})
    coords = [ORIGIN] + [s["coordinate"] for s in stops]
    indexes = ";".join(str(i) for i in range(1, len(coords)))
    outbound = table(coords, "0", indexes)
    time.sleep(1.2)
    inbound = table(coords, indexes, "0")
    origin = outbound["sources"][0]
    if origin["distance"] > 550 or origin["location"] != inbound["destinations"][0]["location"]:
        raise ValueError("The origin road connection has changed. Review it before publication.")
    rows = {}
    for i, stop in enumerate(stops):
        end = outbound["destinations"][i]
        record = {"coordinate": stop["coordinate"], "snapM": round(end["distance"])}
        values = [outbound["distances"][0][i], outbound["durations"][0][i],
                  inbound["distances"][i][0], inbound["durations"][i][0]]
        if end["distance"] <= 150 and end["location"] == inbound["sources"][i]["location"] and all(v is not None for v in values):
            record.update(zip(("outM", "outSeconds", "backM", "backSeconds"), map(round, values)))
        rows[stop["id"]] = record
    result = {"checked": datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9))).date().isoformat(),
              "service": "https://routing.openstreetmap.de/", "origin": ORIGIN,
              "road": origin["location"], "originSnapM": round(origin["distance"]), "sites": rows}
    path = ROOT / "src/opening-priority/drives.json"
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes((json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8"))
    tmp.replace(path)
    print(f"{len(rows)} stops; {sum('outM' in s for s in rows.values())} routes; origin to road {result['originSnapM']}m")


if __name__ == "__main__":
    main()
