// Seoul Metropolitan Government, RGB column for the rail lines listed in
// https://news.seoul.go.kr/culture/files/2025/05/68219503904018.57272657.pdf
// GTX-A uses the public map's GTX overlay color. Bus is a local guide symbol.
export const catalogLineColors = {
  '신분당선':'#B81B30', '수인분당선':'#ECA300', '경강선':'#0B318F',
  'GTX-A':'#8A4FB0', '2호선':'#00A23F', '3호선':'#ED6C00',
  '7호선':'#6E7E31', '9호선':'#A49D87', '버스':'#70D9C3',
};

export function catalogLines(site) {
  if (site.anchorType === 'bus') return ['버스'];
  return site.lines?.length ? site.lines : ['노선 미상'];
}

export function compactOpeningMonth(date) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])-\d{2}$/.exec(date || '');
  return match ? match[1].slice(-2) + '. ' + match[2] : '미상';
}
