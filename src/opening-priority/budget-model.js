// Inputs are in 만원. Work in whole won so a missing quote and an explicit zero remain distinct.
function won(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value).trim();
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,4})?$/.test(text)) return null;
  const amount = Math.round(Number(text.replaceAll(',', '')) * 10_000);
  return Number.isSafeInteger(amount) ? amount : null;
}

function finitePeriod(value) {
  if (!/^\d{1,2}$/.test(String(value ?? '').trim())) return null;
  const months = Number(value);
  return Number.isInteger(months) && months >= 1 && months <= 24 ? months : null;
}

export function isValidBudgetEntry(key,text) {
  return key === 'months' ? finitePeriod(text) !== null : won(text) !== null;
}

function total(...values) {
  if (!values.every(Number.isSafeInteger)) return null;
  const sum = values.reduce((a,b) => a + b, 0);
  return Number.isSafeInteger(sum) ? sum : null;
}

export function openingBudget(raw = {}) {
  const initial = total(won(raw.deposit), won(raw.premium), won(raw.setup));
  const monthly = total(won(raw.rent), won(raw.fixed), won(raw.household));
  const cash = won(raw.cash);
  const protectedCash = won(raw.protected);
  const credit = won(raw.credit);
  const months = finitePeriod(raw.months);
  const contribution = won(raw.contribution);
  let upfrontBalance = null;
  if ([initial, cash, protectedCash, credit].every(Number.isSafeInteger)) {
    // Approved startup financing can pay its eligible quoted costs; surplus cannot pay household bills.
    upfrontBalance = total(cash, -protectedCash, -initial, Math.min(credit, initial));
  }
  function remaining(monthlyContribution) {
    if (upfrontBalance === null || monthly === null || !months || monthlyContribution === null) return null;
    // Future receipts cannot bridge an opening-day shortage, even when a profitable month is assumed.
    const reserve = Math.max(0, monthly - monthlyContribution) * months;
    return total(upfrontBalance, -reserve);
  }
  return {initial, monthly, upfrontBalance, months, withoutReceipts:remaining(0), withReceipts:remaining(contribution)};
}
