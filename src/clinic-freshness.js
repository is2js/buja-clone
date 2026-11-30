export const CLINIC_VERIFY_URL = 'https://www.hira.or.kr/ra/hosp/getHealthMap.do';

const koreaDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function facilityFreshness(source, now = new Date()) {
  const asOf = source?.asOf;
  const unknown = { asOf: null, ageDays: null, label: '기준일 미확인' };
  if (typeof asOf !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(asOf)) return unknown;
  const start = Date.parse(asOf + 'T00:00:00Z');
  if (!Number.isFinite(start) || new Date(start).toISOString().slice(0, 10) !== asOf) return unknown;
  const day = Date.parse(koreaDate.format(now) + 'T00:00:00Z');
  const ageDays = (day - start) / 86400000;
  if (ageDays < 0) return { asOf, ageDays: null, label: asOf + ' · 기준일 확인 필요' };
  const relative = ageDays === 0 ? '당일 자료' : ageDays.toLocaleString('ko-KR') + '일 전';
  return { asOf, ageDays, label: asOf.replaceAll('-', '.') + ' 기준 · ' + relative };
}

export function clinicPermitGuide(kind) {
  if (kind === 'clinic' || kind === 'koreanClinic') {
    return { label: '의원급 개설신고 구비서류', url: 'https://www.gov.kr/mw/AA020InfoCappView.do?CappBizCD=14600000065' };
  }
  if (kind === 'hospital' || kind === 'koreanHospital') {
    return { label: '병원급 개설허가 구비서류', url: 'https://www.gov.kr/mw/AA020InfoCappView.do?CappBizCD=14600000063' };
  }
  return null;
}
