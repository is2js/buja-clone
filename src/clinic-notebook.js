import {guideRadii} from './opening-guide/radii.js';

export const CLINIC_KINDS = Object.freeze({koreanClinic:'한의원', clinic:'의원', koreanHospital:'한방병원', hospital:'양방병원'});
// Keep original category IDs for existing notebooks and labels for nearby pharmacies.
export const FACILITY_LABELS = Object.freeze({...CLINIC_KINDS, pharmacy:'약국', dentalClinic:'치과의원', other:'기타 의료기관'});
export function isFieldFacility(row) {
  return Boolean(row && (row.kind==='pharmacy' || Object.hasOwn(CLINIC_KINDS,row.kind)) &&
    row.typeLabel!=='치과병원' && row.typeLabel!=='치과의원');
}
export const NOTEBOOK_KEY = 'buja.clinic.fieldbook.v1';
export const STATUS = ['미확인','확인','문제 있음','해당 없음'];
export const CHECKS = [
  ['arrival','찾아오는 길',[['station','정류장·역 출구에서 걸린 시간'],['crossing','횡단·언덕·입구 단차'],['lift','엘리베이터·휠체어 이동'],['parking','하차 위치·주차 지원'],['sign','길 양쪽에서 간판 시인성']]],
  ['street','시간대별 상권',[['weekday','평일 점심 유동·이동 방향'],['evening','퇴근 시간대 유동'],['saturday','토요일 유동'],['vacancy','공실·실제 영업 점포']]],
  ['rooms','진료 공간',[['layout','접수·대기·진료실 동선'],['beds','치료실 프라이버시·베드 배치'],['linen','세탁·보관 공간']]],
  ['herbs','뜸·원내 탕전',[['vent','배기 경로·냄새'],['water','급배수·설비'],['work','임대인 설비 공사 동의']]],
  ['lease','임대·개설',[['contract','임대조건·부가세·견적일'],['consent','간판·인테리어 공사 동의'],['register','건축물대장 용도·평면도'],['authority','관할 기관 확인일·담당 부서 답변']]]
];
export const COSTS = [['deposit','보증금'],['rent','월세'],['management','월 관리비'],['premium','권리금'],['parkingFee','월 주차비']];
export const SLOTS = ['A','B','C'];
export const RADII = [300,...guideRadii];
const str = (s,max) => typeof s === 'string' ? s.slice(0,max) : '';
export function costValue(value) {
  if(typeof value!=='number' && (typeof value!=='string' || !value.trim()))return null;
  const n=Number(value);
  return Number.isFinite(n) && n>=0 ? n : null;
}
export function validCoordinate(p) {
  return Array.isArray(p) && p.length===2 && p.every(Number.isFinite) && Math.abs(p[0])<=180 && Math.abs(p[1])<=90;
}
export function makeCandidate(id, coordinate, name, district) {
  return {id,coordinate:[...coordinate],name:name||'후보 '+id,district,department:'koreanClinic',herbs:false,checks:{},costs:{},notes:'',visited:''};
}
export function checkedNotebook(value) {
  if (!value || value.version !== 1 || !Array.isArray(value.candidates) || value.candidates.length>3 || !RADII.includes(value.radius)) throw new Error('지원하는 임장 기록 파일인지 확인하세요.');
  const used=new Set();
  const candidates=value.candidates.map(row=>{
    if (!row || !SLOTS.includes(row.id) || used.has(row.id) || !validCoordinate(row.coordinate)) throw new Error('후보 번호나 위치가 올바르지 않습니다.');
    used.add(row.id);
    const out=makeCandidate(row.id,row.coordinate,str(row.name,70),str(row.district,5));
    out.notes=str(row.notes,3000); out.visited=str(row.visited,16);
    out.department=Object.hasOwn(FACILITY_LABELS,row.department) ? row.department : 'koreanClinic';
    out.herbs=row.herbs===true;
    for (const [, , items] of CHECKS) for (const [key] of items) {
      const v=row.checks?.[key];
      if (v && STATUS.includes(v.status)) out.checks[key]={status:v.status,memo:str(v.memo,500)};
    }
    for (const [key] of COSTS) {
      const v=row.costs?.[key];
      const num=costValue(v);
      if(num!==null)out.costs[key]=num;
    }
    return out;
  });
  return {version:1,radius:value.radius,candidates};
}
export function visibleChecks(row) {return CHECKS.filter(([id])=>id!=='herbs'||row.herbs);}
export function outstanding(row) {
  const missing=[],problems=[];
  for (const [, ,items] of visibleChecks(row)) for (const [key,label] of items) {
    const status=row.checks[key]?.status || '미확인';
    if(status==='문제 있음') problems.push(label);
    if(status==='미확인') missing.push(label);
  }
  return {missing,problems};
}

