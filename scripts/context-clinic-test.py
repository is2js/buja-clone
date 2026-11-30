"""Check context-only regression cases and the generated local/public source boundaries."""
import importlib.util
import json
from collections import Counter
from pathlib import Path
from unittest import TestCase, main

ROOT = Path(__file__).resolve().parents[1]


def module(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / f"scripts/{name}.py")
    obj = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(obj)
    return obj


class SourceChecks(TestCase):
    def test_calendar_dates(self):
        valid_date = module("context-clinic-build").valid_date
        self.assertIsNone(valid_date("1900-01-00"))
        self.assertIsNone(valid_date("2025-02-29"))
        self.assertIsNone(valid_date(""))
        self.assertEqual(valid_date("2024-02-29 09:13:15"), "2024-02-29")

    def test_local_points_and_flows(self):
        path = ROOT / "public/data/clinic/context.json"
        if not path.exists():
            self.skipTest("로컬 전용 스냅샷이 없음")
        snapshot = json.loads(path.read_bytes())
        geo = json.loads((ROOT / "public/data/geo.json").read_bytes())["dong"]
        counts = Counter(p["kind"] for p in snapshot["points"])
        self.assertEqual(len(snapshot["points"]), len({p["id"] for p in snapshot["points"]}))
        for k in ["bus", "parking", "metro"]:
            self.assertGreater(counts[k], 0)
            self.assertEqual(snapshot["sources"][k]["count"], counts[k])
        for p in snapshot["points"]:
            x, y = p["coordinate"]
            self.assertTrue(124 <= x <= 132 and 32 <= y <= 39)
            self.assertFalse((p.get("asOf") or "").startswith("1900"))
        for code, flow in snapshot["flowByAdmin"].items():
            self.assertIn(code, geo)
            self.assertTrue(flow["bands"])
            for band in flow["bands"]:
                self.assertGreaterEqual(band["value"], 0)
                if flow["source"] == "gyeonggiFlow":
                    self.assertRegex(band["label"], r"^원천 구간 TZ\d{2}$")
                else:
                    self.assertRegex(band["label"], r"^\d{2}~\d{2}시$")
        self.assertFalse(snapshot["sources"]["parking"]["publicAllowed"])

    def test_published_parking(self):
        path = ROOT / "public/data/clinic/context-public.json"
        if not path.exists():
            self.skipTest("공개용 추출본이 없음")
        data = json.loads(path.read_bytes())
        parking = [p for p in data["points"] if p["kind"] == "parking"]
        self.assertEqual(data["sources"]["parking"]["count"], len(parking))
        self.assertTrue(data["sources"]["parking"]["publicAllowed"])
        self.assertEqual({"gg","seoul"}, {p["id"].split(":")[1] for p in parking})
        self.assertTrue(all("phone" not in p and "address" not in p for p in parking))


if __name__ == "__main__":
    main()
