# 김해·남해 임장 지도 배경 도로

기본 2D 지도는 OpenStreetMap 타일을 요청한다. 화면 안의 타일을 받지 못하면 해당 가이드의 정적 도로 파일을 불러와 타일 아래에 그린다. 이후 도착한 정상 타일이 같은 영역의 도로를 덮는다. 파일 안의 경계 상자 바깥, 원천에 도로가 없는 곳, 축소 배율에서 생략된 골목에는 이를 안내한다.

자료는 © OpenStreetMap 기여자의 2026-11-03 대한민국 배포본을 가공한 데이터베이스다. 각 JSON은 Open Database License 1.0으로 제공한다. [원천 PBF · Geofabrik](https://download.geofabrik.de/asia/south-korea.html) · [OpenStreetMap 저작권 및 라이선스](https://www.openstreetmap.org/copyright) · [ODbL 원문](https://opendatacommons.org/licenses/odbl/1-0/)

김해는 128.68–129.02°E, 35.14–35.40°N, 남해는 127.68–128.20°E, 34.65–35.07°N 안의 도로를 추출한다. 멀리 떨어진 부속도서 등 이 범위 밖은 미수록이다. `highway` 태그를 간선·일반도로·골목과 보행로로 구분하고, 경로의 양 끝을 보존하면서 약 3m 이내에서 선을 단순화했다. 축소할수록 골목·일반도로 순으로 생략한다. 저장 선형에서 도보시간·통행 가능 여부를 추정하지 않는다.

프로젝트에서 pyosmium을 쓸 수 있는 Python으로 `python scripts/build-regional-road-backdrop.py work/route-input/south-korea-latest.osm.pbf`를 실행한다. 각 파일의 `asOf`는 PBF 헤더 기준일이다. 좌표는 0.00001° 정수로 양자화했고 첫 점 이후에는 차분을 기록한다. `cells`는 0.025° 격자와 선 번호를 잇는다. 갱신 후 두 지역의 타일을 차단한 화면, 정상 타일 화면, 출처 날짜를 다시 확인한다.
