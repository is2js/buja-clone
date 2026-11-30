from collections import Counter
from datetime import date
from importlib.util import module_from_spec, spec_from_file_location
import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
SPEC = spec_from_file_location("licensing", ROOT / "scripts/clinic-licensing.py")
licensing = module_from_spec(SPEC)
SPEC.loader.exec_module(licensing)


class EventsTest(unittest.TestCase):
    def test_cutoff_and_event_semantics(self):
        row = {"인허가일자":"20240301", "폐업일자":"2026-05-14", "영업상태명":"폐업"}
        cutoff = date(2026, 5, 14)
        events = lambda: licensing.events(row, "koreanClinic", cutoff, 2024)
        self.assertEqual(events(), [("2024","licensed"), ("2026","closed")])
        for status in ("휴업", "영업/정상", "전출"):
            row["영업상태명"] = status
            self.assertEqual(events(), [("2024","licensed")])
        row["영업상태명"] = "직권폐업"
        for closed in ("2026-05-15", "2026-02-30", "20240201", ""):
            row["폐업일자"] = closed
            self.assertEqual(events(), [("2024","licensed")])

    def test_district_requires_a_supported_unambiguous_address(self):
        codes = {"수정구":"41131", "분당구":"41135"}
        district = lambda row: licensing.district(row, "seongnam", codes)
        self.assertEqual(district({"소재지지번주소":"경기도 성남시 분당구 삼평동"}), "41135")
        self.assertIsNone(district({"소재지지번주소":"경기도 용인시 수지구"}))
        self.assertIsNone(district({"소재지도로명주소":"성남시 수정구 길", "소재지지번주소":"성남시 분당구 삼평동"}))

    def test_duplicate_revisions_and_unkeyed_rows(self):
        old = {"개방자치단체코드":"1", "관리번호":"2", "최종수정일자":"2025-01-01", "데이터갱신일자":"2025-01-01"}
        new = {**old, "최종수정일자":"2026-01-01"}
        self.assertEqual(list(licensing.distinct_rows([new, old], "seoul", Counter())), [new])
        with self.assertRaises(ValueError):
            list(licensing.distinct_rows([old, {**old, "폐업일자":"2025-01-01"}], "seoul", Counter()))
        self.assertEqual(list(licensing.distinct_rows([old, old, new], "seongnam", Counter())), [old, new])

    def test_public_aggregate_has_no_row_level_fields(self):
        data = json.loads((ROOT / "public/data/clinic/licensing.json").read_text("utf8"))
        self.assertEqual(set(data), {"version","sources","districts"})
        self.assertEqual(data["version"], 2)
        self.assertEqual(set(data["sources"]), {"seoul","seongnam","seoulHospital"})
        self.assertEqual(len(data["districts"]), 28)
        for record in data["districts"].values():
            self.assertEqual(set(record), {"source","years"})
            source = data["sources"][record["source"]]
            self.assertEqual(set(source), {"asOf","url","publicAllowed","label","license"})
            self.assertIs(source["publicAllowed"], True)
            end_year = date.fromisoformat(source["asOf"]).year
            self.assertEqual(set(record["years"]), {str(end_year - i) for i in range(3)})
            for groups in record["years"].values():
                kinds = set(licensing.TYPES.values())
                if record["source"] == "seoul":
                    kinds.update(licensing.HOSPITAL_TYPES.values())
                self.assertEqual(set(groups), kinds)
                for counts in groups.values():
                    self.assertEqual(set(counts), {"licensed","closed"})
                    self.assertTrue(all(type(v) is int and v >= 0 for v in counts.values()))

    def test_official_hospital_subtypes_exclude_dentistry(self):
        self.assertIsNone(licensing.HOSPITAL_TYPES.get('치과병원'))
        self.assertEqual(licensing.HOSPITAL_TYPES['정신병원'], 'hospital')
        self.assertEqual(licensing.HOSPITAL_TYPES['요양병원(일반요양병원)'], 'hospital')
        self.assertEqual(licensing.HOSPITAL_TYPES['한방병원'], 'koreanHospital')


if __name__ == "__main__":
    unittest.main()
