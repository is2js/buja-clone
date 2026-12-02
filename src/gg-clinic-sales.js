import data from './gg-clinic-sales-data.json' with {type:'json'};
import {annualSales} from './market-annual-sales.js';

export function gyeonggiClinicMarket(row) {
  const match = data.byProvider[row?.id];
  if (!Array.isArray(match) || match[1] !== row.kind) return null;
  const [name, type, estimates] = data.areas[match[0]];
  const history = estimates[row.kind];
  const [amount, transactions] = history[String(data.year)+data.quarter] ?? [null, null];
  const amounts = Object.fromEntries(Object.entries(history).map(([period, [gross]]) => [period, gross]));
  const industry = row.kind === 'clinic' ? '일반의원' : '한의원';
  return {name, type, amount, transactions, industry, period:data.year+'년 '+data.quarter+'분기',
    annual:annualSales(amounts, data.year)};
}
