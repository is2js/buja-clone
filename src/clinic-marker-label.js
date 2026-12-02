export function compactOpeningMonth(date) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])-\d{2}$/.exec(date || '');
  return match ? match[1].slice(-2) + '. ' + match[2] : '미상';
}

export function clinicDateLabel(row, compact = false) {
  const label = row?.supplemental?.dateKind === 'permit' ? '인허가일' : '개설일';
  const value = compact ? compactOpeningMonth(row?.openedOn) : row?.openedOn || '미상';
  return label + ' ' + value;
}

export function clinicCoverage(asOf, rows) {
  const additions = rows.filter(row=>row.supplemental);
  const lastChecked = additions.reduce((latest,row)=>row.supplemental.checkedOn > latest ? row.supplemental.checkedOn : latest,'');
  const extra = '이후 개별 확인 ' + additions.length + '곳' + (lastChecked ? ' (최근 확인 ' + lastChecked + ')' : '');
  return ['심평원 목록 ' + (asOf ? asOf + ' 기준' : '기준일 미확인'), extra].join(' · ');
}

export function clinicSupplementLabel(row) {
  const source = row?.supplemental;
  return source ? [source.sourceLabel, source.checkedOn && source.checkedOn + ' 개별 확인'].filter(Boolean).join(' · ') : '';
}

export function clinicMarkerLabel(name, openedOn, dateKind) {
  const month = compactOpeningMonth(openedOn);
  const label = dateKind === 'permit' ? '인허가' : '개설';
  return name + ' · ' + (month === '미상' ? label + '일 미상' : label + ' ' + month);
}

export function is2026ClinicOpening(row) {
  if (!['clinic','koreanClinic'].includes(row?.kind) || row.typeLabel==='치과의원' || !/^2026-\d{2}-\d{2}$/.test(row.openedOn)) return false;
  const day = new Date(row.openedOn + 'T00:00:00Z');
  return Number.isFinite(day.getTime()) && day.toISOString().slice(0,10) === row.openedOn;
}

export function clinicPreviewLines(rows, limit = rows.length) {
  const lines = rows.slice(0,limit).map(row=>({
    label: row.kind === 'pharmacy' ? row.name + ' · 약국' : clinicMarkerLabel(row.name,row.openedOn,row.supplemental?.dateKind),
    newOpening: is2026ClinicOpening(row),
    ...(row.supplemental?.dateKind === 'permit' ? {permit:true} : {}),
  }));
  if (lines.length < rows.length) lines.push({label:'외 ' + (rows.length-lines.length) + '곳'});
  return lines;
}

export const clinicPreviewText = lines => lines.map(line=>line.label + (line.newOpening ? ' · NEW' : '')).join('\n');

export function createOpeningBadge(permit = false) {
  const badge=document.createElement('span');
  badge.className='clinic-new-badge';
  badge.setAttribute('role','img');
  badge.title=permit ? '2026년 인허가' : '2026년 개설';
  badge.setAttribute('aria-label',badge.title);
  badge.textContent='NEW';
  return badge;
}

export function renderClinicPreview(element, lines) {
  element.replaceChildren();
  for (const [index,line] of lines.entries()) {
    element.append((index ? '\n' : '')+line.label);
    if (line.newOpening) element.append(' ',createOpeningBadge(line.permit));
  }
}
