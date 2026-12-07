# 개원 후보지 데이터 갱신 지침

개원 임장 자료를 갱신하거나 후보지·비교역을 추가할 때는 아래 순서로 **심평원 분기 명부, 공단·보건소 운영 명부, 서울·경기 인허가 및 분기 이후 개별 확인분**을 함께 점검한다. 점수·현장 판단 기준을 바꿀 때도 같은 자료의 기간·종별·좌표 범위를 먼저 확인한다. 원천별 수집 범위와 예외는 [명부 대조](docs/clinic-roster-checks.md), [인허가·폐업](docs/clinic-licensing.md), [후보지 점수](docs/opening-guide-ranking.md)를 읽는다.

## 수집과 재생성

1. 심평원의 최신 배포 분기를 `src/opening-guide-data.json`의 `sources[hira].asOf`와 대조한다. 분기가 바뀌면 [후보지 원천](docs/opening-guide-data.md)과 [신고 인력](docs/clinic-staffing.md) 절차로 메인 지도·후보지·인력의 분기를 먼저 맞춘다. 명부 대조에는 같은 분기의 `work/clinic-input/hira.bin`과 `hira.meta.json`이 필요하다.
2. 실제 조사일과 포털이 공표한 원본 기준일을 구분한다. 서울시 의원 인허가 CSV, 경기데이터드림 의원 인허가 CSV, 공단 병(의)원 찾기와 후보지 관할 명부를 다시 읽는다. 현재 관할은 성남 분당, 용인 수지·기흥, 수원, 서울 강남·서초와 인접 생활권이다. 후보 범위가 달라지면 공단 검색 구역과 지자체 목록도 맞춘다. 세대·기관 수를 재집계할 범위에는 500m, 1km, 1.5km가 모두 들어간다.
3. 경기 일괄자료 이후의 폐업은 `CLOSURE_NOTICES`, 개별 등록 날짜는 `VERIFIED_DATES`, 경희롭다한의원 등 별도 확인 건은 `src/clinic-directory-updates.json`에서 원문을 대조한다. 신규·정정·충돌 근거와 확인일을 해당 항목에 기록한다. 지난 확인분을 그대로 쓰면 그 항목의 기존 확인일을 유지한다. 새 분기에서 같은 기관이 수록되거나 운영 상태가 바뀌면 보완분과 분기 행을 대조한다.

프로젝트 루트에서 Python 3.11 이상, `requests`, `beautifulsoup4`, `pyproj`, `curl`을 사용한다. PowerShell 변수 `$checkedOn`에 실제 조회일, `$ggThrough`에 이번 경기 파일의 공식 기준일을 `YYYY-MM-DD`로 지정한다. 예를 들어 2026-12-02 조사에 사용한 경기 파일의 기준일은 2026-05-14였다. 한 명령이 실패하면 해당 원천을 복구한 후 다음 단계로 진행한다.

```powershell
python scripts/context-clinic-fetch.py seoullicensing
python scripts/context-clinic-fetch.py gglicensing
python scripts/build-seoul-clinic-events.py work/clinic-context-input/seoullicensing --checked-on $checkedOn
python scripts/build-candidate-gg-clinic-events.py --through $ggThrough --checked $checkedOn
python scripts/check-opening-clinic-rosters.py --checked-on $checkedOn --seoul-permits work/clinic-context-input/seoullicensing
```

생성 대상은 `src/opening-guide/`의 `seoul-clinic-events.json`, `clinic-license-events.json`, `clinic-roster-checks.json`이다. 서울 명부 대조와 서울 인허가 추출에는 같은 CSV를 사용한다. 공단·지자체 캐시는 `work/clinic-rosters/<조회일>/`에 있다. 다른 날짜의 캐시를 새 확인분으로 복사하면 확인일이 틀어진다. 부분 실패 시 마지막으로 검증된 산출물과 기준일을 보존하고 미확인 지역·출처를 기록한다.

## 완료 전 확인

우선 개원 지역 페이지는 [비교와 재생성 절차](docs/opening-priority.md)대로 27개 기점의 임대료 구획, 근접 주소, 기관 운영 명부, 출근 도로 연결점을 함께 확인한다. 현장 견적이 없는 곳에 시도 평균을 채워 순위를 만들지 않는다. 개인 자금과 실제 거주지를 공개 데이터에 포함하지 않는다.

같은 페이지의 수지구청·오리·동천·판교대장 [광고별 갱신 절차](docs/opening-priority.md#실제-임대-광고)에 따라 원문 거래 상태와 금액·담당 전화·건물 위치를 광고마다 갱신한다. 동주소 분할·통임대, 관리비 출처 충돌과 주소 비공개를 점검하고 원문 확인일을 실제 대조한 건에만 갱신한다.

신분당선·수인분당선·판교대장 기관별 비교도 같은 개폐업 명부를 사용한다. [입지 비교 조사 절차](docs/clinic-location-study.md)에 따라 환승역을 포함한 서울·경기 기점, 분석 기관과 인접 마커, 소진공 양 시도 업소, 심평원 분기, 단지·보행 자료를 대조한다. 금융 원표의 시도·기준 분기와 주소·좌표를 맞추고, 각 노선에서 기점과 선택 기관이 함께 보이는지 확인한다. 비교 카드에 개인 입력 견적이나 실적을 기본 공개 값으로 저장하지 않는다.

김해·남해 자료를 갱신하면 [지역 임장 지도와 보행](docs/regional-field-guide.md), [의료기관별 네 카드](docs/regional-institution-cards.md), [건물 용도·기관별 배후 아파트](docs/regional-property-evidence.md), [첫 답사 상권과 입점 문의 주소](docs/regional-street-review.md)도 함께 갱신한다. 매출은 같은 업종·연도의 사업체 수를 분모로 표시하고 김해 방문인구와 남해 군 전체 체류인구의 기준 기간을 남긴다. 변경한 기관 명부의 좌표로 주변 약국·병원·배후단지·경로·문의 순위를 다시 계산하고, 2D/3D 지도에서 현재 선택한 기관과 카드가 일치하는지 확인한다. OSM 원본을 교체하면 두 지역의 정적 도로도 재생성하고, 기본 타일이 차단된 화면에서 확인한다.

남해군청 전용 가이드를 갱신할 때는 [읍·면·법정리별 산식과 의료기관 대조](docs/namhae-guide.md), [지리 자료](docs/namhae-geography.md), [인구·상권·중개사](docs/namhae-market.md)의 원천과 날짜를 함께 확인한다. 등록주소별 공급과 대표점 기준 반경을 각각 다시 계산하고, 두 기준의 법정리가 다른 의료기관은 중복 집계하지 않는다. 행정안전부 남해군 인허가와 공단·심평원 명부를 다시 대조해 개폐업과 미확인 기간을 표시한다.

김해 전용 페이지를 갱신할 때는 [김해권 자료와 순위](docs/gimhae-guide.md), [김해 역사와 승하차](docs/gimhae-transit.md), [김해 배후단지 대조](docs/gimhae-catchment.md)를 함께 읽는다. 김해시·경남 명부와 현 진영역 주소(김해대로 809)를 기준으로 세 반경을 다시 집계한다. 서울·경기 인허가의 확인 날짜나 폐업 건수를 김해 자료에 적용하면 안 된다.

- 최근 개설·폐업의 조사 기간, 지역별 일괄자료 종료일, 개별 확인일을 표시한다. 일괄자료 종료일 이후 일부만 확인한 지역의 0건은 **해당 반경에서 확인한 기록 0건**으로 표시한다. 연도가 바뀌면 자료 기간, `NEW`와 폐업 표식, 점수 설명, 테스트가 같은 연도를 가리키는지 확인한다.
- 같은 등록 회차의 폐업일·상태를 확인한다. 동명 기관, 상호 변경, 다른 호실의 재개설, 이전·휴업·전출을 구분한다. 같은 주소만으로 기관을 합치거나 운영 명부 검색 누락만으로 폐업을 추가하면 수치가 달라진다. 명부·개별 등록 상태가 충돌하면 [근거 문서](docs/clinic-licensing.md)에 남긴다.
- 2026-12-02 기준 사례를 다음 조사 결과와 비교한다. 수내역의 경희롭다한의원과 서진한의원은 같은 건물의 서로 다른 등록 회차다. 광교중앙역·상현역 인근 온새움한의원은 수원시 도로명주소와 시립 좌표가 일치한다. 상호 변경 기관은 `replacesId`가 이전 마커를 대체하는지 본다. 실제 신고가 달라졌으면 기존 숫자를 고정하는 대신 변경 근거와 날짜를 남긴다.
- 간이지도·2D·3D의 `NEW` 표시, 폐업 점선, 반경별 집계, 기관 상세의 공개 주소·대표전화·출처·확인일을 확인한다.
- 점수표와 종합정보에서는 같은 반경·연도의 **한의원** 개설과 폐업을 각각 집계한다. 연내 개설 뒤 폐업한 등록 회차는 양쪽에 한 번씩 포함한다. 정형·통증 의원 모드에서는 인접 경쟁 한의원으로 명시한다. 현재는 현장 확인 지표로 제공하며 합산 배점은 보류한다. 점수 전환은 [산식과 판단 근거](docs/opening-guide-ranking.md)에 따라 같은 기간·종별의 모수와 관측 범위, 기존 공급점수와의 중복, 다음 기간 자료에서의 검증 결과를 갖춘 뒤 재검토한다.
- [후보지 안내](docs/opening-guide.md), 명부·인허가 문서와 공개 출처 표기의 변경분을 맞춘다. 원본 응답과 키는 로컬에 두고 공개 허용된 가공 파일을 검증한다. 아래 명령은 집계·점수 회귀와 실제 Pages 산출물을 검사한다.

```powershell
python -m unittest discover -s test -p "clinic_*_test.py"
node --test test/*.test.js
npm run build:pages
```
