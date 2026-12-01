const number = new Intl.NumberFormat('ko-KR');

export function housingText(housing) {
  if (!housing || housing.status === 'unavailable') return '자료 없음';
  if (housing.households == null) return '확인 세대수 없음';
  const amount = number.format(housing.households) + '세대';
  return housing.status === 'partial' ? amount + ' 확인 · 부분 집계' : amount;
}

export function housingCoverage(housing) {
  if (!housing || housing.status === 'unavailable') return '이 반경의 단지 위치·세대수 자료가 없습니다.';
  const missing = housing.missingCount ? ' · 세대수 미확인 ' + number.format(housing.missingCount) + '개 단지' : '';
  const counts = '반경에 포함된 단지 ' + number.format(housing.complexCount) + '곳' + missing + '.';
  return housing.status === 'partial' ? counts + ' 누락 가능성이 있어 확인된 단지만 표시합니다.' : counts;
}

export function sameHousingSnapshot(summary,result) {
  return !!summary && summary.status===result.status && summary.households===result.households &&
    summary.complexCount===result.complexes.length && summary.missingCount===result.missingCount &&
    summary.source===result.source && summary.asOf===result.asOf;
}
