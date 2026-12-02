import data from './gg-clinic-sales-data.json' with {type:'json'};

export function gyeonggiClinicMarket(row) {
  const match = data.byProvider[row?.id];
  if (!Array.isArray(match) || match[1] !== row.kind) return null;
  const [name, type, estimates] = data.areas[match[0]];
  const [amount, transactions] = estimates[row.kind];
  const industry = row.kind === 'clinic' ? '일반의원' : '한의원';
  return {name, type, amount, transactions, industry, period:data.year+'년 '+data.quarter+'분기'};
}
