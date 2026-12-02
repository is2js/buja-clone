// Quarter keys are YYYYQ. A published zero covers three months; an absent quarter covers none.
export function annualSales(quarterAmounts, year) {
  function summarize(targetYear) {
    const quarters = [1, 2, 3, 4].filter(q => Number.isSafeInteger(quarterAmounts[String(targetYear) + q]));
    const months = quarters.length * 3;
    const total = months ? quarters.reduce((sum, q) => sum + quarterAmounts[String(targetYear) + q], 0) : null;
    return {year:targetYear, quarters, months, total, monthlyAverage:months ? total / months : null};
  }
  const latest = summarize(year);
  const previous = summarize(year - 1);
  return {latest, previous:previous.months ? previous : null};
}
