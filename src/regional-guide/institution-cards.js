import data from './institution-data.json';
import walks from './walks.json';
import transit from '../gimhae-transit.json';
import {measureTrip,salesForKind} from './institution-model.js';
import {wonInTenMillions} from '../clinic-sales-display.js';
import './institution-cards.css';

const fmt=new Intl.NumberFormat('ko-KR');
const distance=m=>m<1000?fmt.format(Math.round(m))+'m':(m/1000).toFixed(2)+'km';
const tradeUrl='https://with.giba.or.kr/';
const staffUrl='https://www.data.go.kr/data/15051059/fileData.do';
const sourceLink=(label,url)=>({label,url});
function el(tag,txt){const node=document.createElement(tag);if(txt!=null)node.textContent=txt;return node;}

function card(title,lead,caption,lines,sources){
  const box=el('details');
  const summary=el('summary');
  summary.append(el('span',title),el('strong',lead),el('small',caption));
  box.append(summary);
  const content=el('div');
  for(const line of lines)content.append(el('p',line));
  for(const source of sources){
    const a=el('a',source.label+' ↗');a.href=source.url;a.target='_blank';a.rel='noopener noreferrer';content.append(a);
  }
  box.append(content);
  return box;
}

function staffing(provider,asOf){
  const practitioner=provider.kind==='koreanClinic'?'한의사':'의사';
  const kind=provider.kind==='koreanClinic'?'한의원':'일반의원';
  const series=salesForKind(data.provinceSales,provider.kind);
  const latest=series[0];
  const heads=Number.isInteger(provider.staff)?practitioner+' '+fmt.format(provider.staff)+'명':'신고 인력 자료 없음';
  const reference=latest?latest.year+'년 경남 '+kind+' 평균 월매출 '+wonInTenMillions(latest.monthly):'경남 동종업종 매출 자료 없음';
  const lines=['개별 기관 신고 매출 및 대표원장 수는 공개 자료에서 확인되지 않았습니다.',
    '심평원 '+asOf+' 신고 인력에는 봉직의가 포함될 수 있습니다.'+(provider.closedOn?' 폐업 이력에 표시된 인력은 해당 분기 기록입니다.':''),
    '국가데이터처 서비스업조사의 경상남도 해당 업종 연간 매출액을 같은 연도 사업체 수와 12개월로 나눈 비교값입니다. 개별 호실·기관의 실적은 별도로 확인하세요.'];
  for(const item of series)lines.push(item.year+'년 · 경남 '+kind+' '+fmt.format(item.businesses)+'곳 · 사업체당 월평균 '+wonInTenMillions(item.monthly)+' (천만 원 미만 절삭)');
  const sources=[sourceLink('심평원 의료기관 현황',staffUrl),...Array.from(new Set(series.map(s=>s.url)),url=>sourceLink('KOSIS 경남 업종별 매출 원표',url)),sourceLink('경남 상권정보에서 상권 매출 확인',tradeUrl)];
  if(provider.closedOn) {
    lines.unshift(provider.closedOn+' 폐업한 기관입니다. 업종 매출 비교값은 같은 도 전체 사업체의 통계입니다.');
    return card('폐업 이력 · 과거 의료인력과 업종 참고',heads,reference,lines,sources);
  }
  return card('심평원 신고 의료인력 · 매출',heads,reference,lines,sources);
}

function footfall(region,provider){
  if(region==='gimhae'){
    const flow=data.gimhaeFlow;
    const area=flow.areas[flow.byPoint[provider.coordinate?.join(',')]];
    return card('주변 유동 · 행정동 참고',area?'일평균 '+fmt.format(area.dailyVisitors)+'명':'자료 없음',
      area?area.name+' 방문인구 · '+flow.month+' 과거 관측':'행정동 관측값 연결 미확인',
      ['김해시 공개 관측의 마지막 완전월인 '+flow.month+'에 관측한 '+flow.days+'일의 행정동별 방문인구 평균입니다.',
        '기관 대표점이 속한 2026년 행정동 경계를 당시 통계의 동 코드·이름과 대조했습니다. 실제 점포 앞 시간대별 보행량은 현장에서 확인하세요.'],
      [sourceLink('김해시 성연령별 유동인구',flow.url),sourceLink('통계청·행정동 경계 가공 출처',flow.boundaryUrl),sourceLink('경남 상권정보에서 최근 유동 확인',tradeUrl)]);
  }
  const flow=data.namhaeFlow;
  const entries=Object.entries(flow.months).sort(([a],[b])=>a.localeCompare(b));
  const [month,count]=entries.at(-1);
  return card('주변 유동 · 남해군 전체 참고',fmt.format(count)+'명',month+' 월간 체류인구',
    ['행정안전부·국가데이터처 인구감소지역 생활인구 공표값입니다. 한 달에 하루 이상 하루 3시간 이상 머문 타 지역 거주자를 집계합니다.',
      entries.map(([m,n])=>m+' '+fmt.format(n)+'명').join(' · '),
      '군 전체의 계절 변동을 읽는 지표입니다. 읍·면·리나 기관 앞의 일평균 보행량은 확인할 자료가 없습니다.'],
    [sourceLink('행정안전부 월별 생활인구 원표',flow.url),sourceLink('경남 상권정보 건물별 유동 확인',tradeUrl)]);
}

function publicTransport(region,anchor,provider){
  if(region==='gimhae'){
    const stat=transit.stations.find(s=>s.id===anchor?.id);
    const traffic=stat?.traffic;
    const source=transit.sources.find(s=>s.id===traffic?.sourceId);
    return card('선택 역 승하차 참고',Number.isFinite(traffic?.daily)?fmt.format(traffic.daily)+'건/일':'자료 없음',
      stat?stat.name+' · '+traffic.period:'기준역 미선택',
      traffic?['승차 '+fmt.format(traffic.boarded)+'건, 하차 '+fmt.format(traffic.alighted)+'건 · '+traffic.scope,
        '승차·하차 합계의 일평균입니다. 환승·왕복이 포함되며 역에서 기관으로 오는 인원은 따로 확인해야 합니다.']:[],
      source?[sourceLink(source.name,source.url)]:[]);
  }
  const stops=data.namhaeStops;
  const stop=stops.byPoint[provider.coordinate?.join(',')];
  return card('가까운 버스정류장',stop?stop.name:'위치 자료 없음',stop?'기관에서 직선 '+distance(stop.meters):'위치 연결 미확인',
    ['국토교통부 '+stops.asOf+' 수집 · 남해군 정류장 '+fmt.format(stops.count)+'곳의 대표점과 비교했습니다.',
      '정류장별 승하차 인원은 자료 없음. 운행 방향·배차와 도로 횡단 여부는 실제 방문 시 확인하세요.'],[sourceLink('국토교통부 전국 버스정류장 위치',stops.url)]);
}

function trip(anchor,provider){
  const {meters,route}=measureTrip(anchor,provider,walks);
  const measured=Number.isFinite(route?.meters);
  const lead=measured?'도보 약 '+route.minutes+'분':Number.isFinite(meters)?'직선 '+distance(meters):'좌표 자료 없음';
  const name=anchor?.name || '기준점';
  const caption=measured?distance(route.meters)+' · '+route.origin:name+' 기준 · 검증된 보행 경로 없음';
  const lines=[];
  const sources=[];
  if(measured){
    lines.push('시속 4km를 적용한 예상 시간입니다. 횡단 대기·건물 출입구 이동 시간은 별도로 확인하세요.');
    lines.push(Number.isFinite(route.uphill)?'약 60m 구간 최대 오르막 '+route.uphill+'% · 누적 상승 '+route.up+'m / 하강 '+route.down+'m':'경로의 유효 고도 표본이 부족해 경사 측정을 보류합니다.');
    lines.push('보행망 '+walks.source.asOf.slice(0,10)+' · 고도 확인 '+walks.source.demChecked+' · 대표점과 보행망 연결 거리 '+route.snap.join('m / ')+'m');
    sources.push(sourceLink('OpenStreetMap 기여자 · ODbL',walks.source.url),sourceLink('Terrain Tiles 고도 자료',walks.source.terrainUrl));
  }else lines.push('연결된 보행망에서 경로를 검증하지 못했습니다. 실제 도보 시간과 경사 자료 없음.');
  if(Number.isFinite(meters)){
    if(measured)lines.push(name+' 대표점과 기관 대표점 간 직선거리 '+distance(meters));
    const point=(label,[lng,lat])=>encodeURIComponent(label)+','+lat+','+lng;
    const start=measured?route.start:anchor.coordinate;
    sources.push(sourceLink('현재 도보 길찾기','https://map.kakao.com/link/by/walk/'+point(measured?route.origin:name,start)+'/'+point(provider.name,provider.coordinate)));
  }
  return card(name+'에서 선택 기관까지',lead,caption,lines,sources);
}

class RegionalInstitutionCards extends HTMLElement {
  setContext({region,provider,anchor,asOf}){
    this.hidden=!provider;
    if(!provider){this.signature=null;this.replaceChildren();return;}
    const signature=[region,provider.id,provider.coordinate?.join(','),provider.staff,provider.closedOn,anchor?.id,anchor?.name,anchor?.coordinate?.join(','),asOf].join('|');
    if(this.signature===signature)return;
    this.signature=signature;
    this.setAttribute('role','group');this.setAttribute('aria-label',provider.name+' 의료인력과 입지 상세');
    this.replaceChildren(staffing(provider,asOf),footfall(region,provider),publicTransport(region,anchor,provider),trip(anchor,provider));
  }
}
if(!customElements.get('regional-institution-cards'))customElements.define('regional-institution-cards',RegionalInstitutionCards);
