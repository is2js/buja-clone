export function compactOpeningMonth(date) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])-\d{2}$/.exec(date || '');
  return match ? match[1].slice(-2) + '. ' + match[2] : '미상';
}

export function clinicMarkerLabel(name, openedOn) {
  const month = compactOpeningMonth(openedOn);
  return name + ' · ' + (month === '미상' ? '개설일 미상' : '개설 ' + month);
}

export function is2026ClinicOpening(row) {
  if (!['clinic','koreanClinic'].includes(row?.kind) || row.typeLabel==='치과의원' || !/^2026-\d{2}-\d{2}$/.test(row.openedOn)) return false;
  const day = new Date(row.openedOn + 'T00:00:00Z');
  return Number.isFinite(day.getTime()) && day.toISOString().slice(0,10) === row.openedOn;
}

export function clinicPreviewLines(rows, limit = rows.length) {
  const lines = rows.slice(0,limit).map(row=>({
    label: row.kind === 'pharmacy' ? row.name + ' · 약국' : clinicMarkerLabel(row.name,row.openedOn),
    newOpening: is2026ClinicOpening(row),
  }));
  if (lines.length < rows.length) lines.push({label:'외 ' + (rows.length-lines.length) + '곳'});
  return lines;
}

export const clinicPreviewText = lines => lines.map(line=>line.label + (line.newOpening ? ' · NEW' : '')).join('\n');

export function createOpeningBadge() {
  const badge=document.createElement('span');
  badge.className='clinic-new-badge';
  badge.setAttribute('role','img');
  badge.setAttribute('aria-label','2026년 개설');
  badge.title='2026년 개설';
  badge.textContent='NEW';
  return badge;
}

export function renderClinicPreview(element, lines) {
  element.replaceChildren();
  for (const [index,line] of lines.entries()) {
    element.append((index ? '\n' : '')+line.label);
    if (line.newOpening) element.append(' ',createOpeningBadge());
  }
}
