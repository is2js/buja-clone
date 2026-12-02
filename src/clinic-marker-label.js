export function compactOpeningMonth(date) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])-\d{2}$/.exec(date || '');
  return match ? match[1].slice(-2) + '. ' + match[2] : '미상';
}

export function clinicDateLabel(row, compact = false) {
  if (row?.closedOn) return '폐업일 ' + (compact ? compactOpeningMonth(row.closedOn) : row.closedOn);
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

export function renderClinicContact(slot, place) {
  slot.replaceChildren();
  const roster=place?.closedOn ? null : place?.roster;
  if (roster?.address) {
    const address=document.createElement('span');
    address.textContent=roster.address;
    slot.append(address);
  }
  const digits=roster?.phone?.replace(/[^0-9]/g,'');
  if (digits && /^\d{8,11}$/.test(digits)) {
    const link=document.createElement('a');
    link.href='tel:'+digits;
    link.textContent='대표전화 '+roster.phone;
    link.setAttribute('aria-label',place.name+' 대표전화 '+roster.phone+'로 전화 걸기');
    slot.append(link);
  }
  slot.hidden=!slot.childElementCount;
}

export function clinicMarkerLabel(name, openedOn, dateKind) {
  const month = compactOpeningMonth(openedOn);
  const label = dateKind === 'permit' ? '인허가' : '개설';
  return name + ' · ' + (month === '미상' ? label + '일 미상' : label + ' ' + month);
}

export function is2026ClinicOpening(row) {
  if (row?.closedOn || !['clinic','koreanClinic'].includes(row?.kind) || row.typeLabel==='치과의원' || !/^2026-\d{2}-\d{2}$/.test(row.openedOn)) return false;
  const day = new Date(row.openedOn + 'T00:00:00Z');
  return Number.isFinite(day.getTime()) && day.toISOString().slice(0,10) === row.openedOn;
}

export function clinicGroupStatus(rows) {
  const closed = rows.filter(row=>row.closedOn).length;
  return {
    recent:rows.some(is2026ClinicOpening),
    closed:closed>0 && closed===rows.length,
    mixed:closed>0 && closed<rows.length,
  };
}

export function clinicPreviewLines(rows, limit = rows.length, selected) {
  // At shared positions, keep a closure and a new opening visible before truncating the preview.
  let ordered=rows;
  if (rows.length>limit) {
    const firstNew=rows.find(is2026ClinicOpening), firstClosed=rows.find(row=>row.closedOn);
    const featured=[...new Set([rows.includes(selected)?selected:null,firstNew,firstClosed].filter(Boolean))];
    ordered=[...featured,...rows.filter(row=>!featured.includes(row))];
  }
  const lines = ordered.slice(0,limit).map(row=>({
    label: row.closedOn ? row.name + ' · ' + clinicDateLabel(row,true) :
      row.kind === 'pharmacy' ? row.name + ' · 약국' : clinicMarkerLabel(row.name,row.openedOn,row.supplemental?.dateKind),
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
