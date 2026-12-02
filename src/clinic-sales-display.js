const number = new Intl.NumberFormat('ko-KR', {maximumFractionDigits:2});

export function wonInTenMillions(won) {
  if (won === 0) return '0원';
  const tenMillions = Math.floor(won / 10_000_000);
  if (!tenMillions) return '1천만 원 미만';
  const hundredMillions = Math.floor(tenMillions / 10);
  const remainder = tenMillions % 10;
  return [hundredMillions && number.format(hundredMillions)+'억', remainder && remainder+'천만'].filter(Boolean).join(' ')+' 원';
}

export function describeSalesYear(year, record, inWon) {
  const measured = !!record?.months && Number.isFinite(record.monthlyAverage) && record.monthlyAverage >= 0;
  const label = year+'년 '+(measured && record.months < 12 ? '공개분 월평균' : '월평균');
  if (!measured) return {label, value:'자료 없음', coverage:'', measured};
  const quarters = record.quarters.join('·')+'분기';
  const value = inWon ? wonInTenMillions(record.monthlyAverage) : number.format(record.monthlyAverage)+' (단위 미기재)';
  return {label, value, coverage:quarters+' · '+record.months+'개월', measured};
}
