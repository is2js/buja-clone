import {distanceMeters} from '../walking.js';

export const reviewAreas = ['suji-gu-office','ori','dongcheon','daejang'];
const money = value => Number.isFinite(value) && value >= 0;
const dateValue = day => Date.parse(day + 'T00:00:00Z');
const dayMs = 86400000;
export const koreaToday = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0,10);
export const amount = n => money(n) ? new Intl.NumberFormat('ko-KR',{maximumFractionDigits:2}).format(n)+'만원' : '확인 필요';

export function readOffer(item,site,asOf=koreaToday()) {
  const point=item.coordinate;
  const mapped=['building','approx'].includes(item.geoKind) && point?.length===2 && point.every(Number.isFinite);
  const distance=mapped?Math.round(distanceMeters(site.coordinate,point)):null;
  const monthly=money(item.rent) && money(item.fee)?Math.round((item.rent+item.fee)*100)/100:null;
  const days=(dateValue(asOf)-dateValue(item.checkedOn))/dayMs;
  let availability='공개 광고 · 통화 전';
  if(item.status==='closed')availability='거래 종료';
  else if(item.status!=='advertised')availability='지난 광고';
  else if(!(days>=0 && days<=30) || item.advertisedOn>asOf)availability='원문 재확인 필요';
  const current=availability==='공개 광고 · 통화 전';
  const reasons=[];
  if(!current)reasons.push(availability);
  if(item.comparisonHold)reasons.push(item.comparisonHold);
  if(distance===null || distance>1000)reasons.push(distance===null?'거리 미확인':'기점 1km 밖');
  if(item.aboveGround!==true)reasons.push('지상 단일층 확인 필요');
  if(!money(item.netM2) || item.netM2<70 || item.netM2>165)reasons.push('전용 70~165㎡ 범위 밖 또는 미확인');
  if(!money(item.deposit) || monthly===null)reasons.push('보증금·월세·관리비 확인 필요');
  const priceComparable=!reasons.length;
  if(!['first','clinic-ad'].includes(item.clinicEvidence))reasons.push('호실 용도 확인 우선');
  if(!item.broker || !item.phone)reasons.push('담당 중개사 전화 미확인');
  return {...item,siteId:site.id,distance,monthly,availability,current,priceComparable,
    direct:!item.broker && item.source?.includes('직거래'),callReady:!reasons.length,reasons};
}

function cheapest(a,b) {
  return a.monthly-b.monthly || a.deposit-b.deposit || b.netM2-a.netM2 || a.id.localeCompare(b.id);
}

// Each area contributes one offer per comparison, regardless of the number of ads collected.
export function compareOffers(sites,files,asOf=koreaToday(),depositLimit=Infinity) {
  const groups=reviewAreas.map(id=>{
    const site=sites.find(s=>s.id===id),file=files.find(f=>f.siteId===id);
    const items=(file?.items || []).map(item=>readOffer(item,site,asOf));
    const withinBudget=items.filter(item=>money(item.deposit) && item.deposit<=depositLimit);
    const cheapestPrice=withinBudget.filter(item=>item.priceComparable).sort(cheapest)[0];
    const firstCall=withinBudget.filter(item=>item.callReady).sort(cheapest)[0];
    const directClinic=withinBudget.filter(item=>item.priceComparable && item.direct && ['first','clinic-ad'].includes(item.clinicEvidence)).sort(cheapest)[0];
    const preferred=[...new Set([firstCall,directClinic,...items])].filter(Boolean);
    return {id,name:site.name,checkedOn:file?.checkedOn,items:preferred,cheapestPrice,firstCall,directClinic,priceRank:null,callRank:null};
  });
  for(const [field,rank] of [['cheapestPrice','priceRank'],['firstCall','callRank']]) {
    const eligible=groups.filter(c=>c[field]).sort((a,b)=>cheapest(a[field],b[field]));
    eligible.forEach((c,i)=>{
      const previous=eligible[i-1];
      c[rank]=previous && previous[field].monthly===c[field].monthly && previous[field].deposit===c[field].deposit ? previous[rank] : i+1;
    });
  }
  return groups;
}
