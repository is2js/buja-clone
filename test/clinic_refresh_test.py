import csv
import tempfile
import unittest
from pathlib import Path
from runpy import run_path
from unittest.mock import patch


SCRIPTS = Path(__file__).resolve().parents[1] / 'scripts'
read_seoul_permits = run_path(str(SCRIPTS/'check-opening-clinic-rosters.py'))['read_seoul_permits']
make_gg_snapshot = run_path(str(SCRIPTS/'build-candidate-gg-clinic-events.py'))['make_snapshot']


def write_csv(path, rows):
    with path.open('w', encoding='cp949', newline='') as target:
        writer = csv.DictWriter(target,fieldnames=rows[0].keys())
        writer.writeheader()
        writer.writerows(rows)


class ClinicRefreshTest(unittest.TestCase):
    def test_seoul_roster_checks_the_input_date(self):
        row = {'데이터갱신일자':'2026-12-01 10:10:10','사업장명':'테스트한의원','도로명주소':'서울특별시 서초구 강남대로 1',
               '의료기관종별명':'한의원','상세영업상태명':'영업중','폐업일자':''}
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory)/'seoullicensing'
            write_csv(source,[row])
            self.assertTrue(read_seoul_permits(source,'2026-12-02','2026-12-01'))
            with self.assertRaises(ValueError):
                read_seoul_permits(source,'2026-12-02','2026-11-29')
            with self.assertRaises(ValueError):
                read_seoul_permits(source,'2026-11-29')

    def test_gyeonggi_preserves_the_individual_check_date(self):
        row = {'사업장명':'테스트한의원','의료기관종별명':'한의원','인허가일자':'2024-01-15','영업상태명':'영업중',
               '폐업일자':'','위도':'37.37845','경도':'127.1142','소재지도로명주소':'수내로 1','소재지지번주소':''}
        bulk = {**row,'사업장명':'일괄확인한의원','영업상태명':'폐업','폐업일자':'2026-02-02'}
        notice = ('테스트한의원','2024-01-15','수내로 1','2026-07-01','2026-11-25','개별 근거','https://example.test/permit')
        with tempfile.TemporaryDirectory() as directory, patch.dict(make_gg_snapshot.__globals__,CLOSURE_NOTICES=[notice]):
            folder = Path(directory)
            write_csv(folder/'gglicensing',[bulk,row])
            old = make_gg_snapshot(folder,'2026-05-14','2026-11-24')
            self.assertEqual([r['name'] for r in old['events']],['일괄확인한의원'])
            fresh = make_gg_snapshot(folder,'2026-05-14','2026-12-02')
            individual = next(r for r in fresh['events'] if r['name']=='테스트한의원')
            self.assertEqual(individual['closedOn'],'2026-07-01')
            self.assertEqual(individual['supplemental']['checkedOn'],'2026-11-25')
