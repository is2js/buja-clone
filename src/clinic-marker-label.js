export function compactOpeningMonth(date) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])-\d{2}$/.exec(date || '');
  return match ? match[1].slice(-2) + '. ' + match[2] : '미상';
}

export function clinicMarkerLabel(name, openedOn) {
  const month = compactOpeningMonth(openedOn);
  return name + ' · ' + (month === '미상' ? '개설일 미상' : '개설 ' + month);
}
