import data from './gg-clinic-sales-data.json' with {type:'json'};

export function gyeonggiClinicMarket(row) {
  if (row?.kind !== 'koreanClinic') return null;
  const entry = data.areas[data.byProvider[row.id]];
  if (!Array.isArray(entry)) return null;
  const [name, type, amount, transactions] = entry;
  return {name, type, amount, transactions, period:data.year+'년 '+data.quarter+'분기'};
}
