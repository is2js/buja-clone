import data from './data.json' with {type:'json'};
import {distanceMeters} from '../walking.js';

export const priorityData = data;
export const profiles = {
  capital:{label:'초기 자금 우선', weights:{rent:42,commute:28,housing:18,competition:12}},
  commute:{label:'통근 우선', weights:{rent:26,commute:47,housing:17,competition:10}},
  housing:{label:'주거 배후 우선', weights:{rent:25,commute:23,housing:38,competition:14}},
};
export const scoreRules = [
  {id:'rent',label:'임차 부담',rule:'임대가능면적 100㎡ 집합상가 2층 월 환산임대료. 100만원 이하는 만점, 300만원 이상은 0점이며 그 사이는 선형 환산합니다.'},
  {id:'commute',label:'직주 근접',rule:'선택한 출발점부터 기점까지 직선 2km 이하는 만점, 15km 이상은 0점이며 그 사이는 선형 환산합니다. 실제 출퇴근 시간은 별도 확인이 필요합니다.'},
  {id:'housing',label:'확인 아파트 배후',rule:'기점 1km 안에 위치와 세대수를 확인한 단지 합계를 사용합니다. 12,000세대에서 만점에 이릅니다. 단독·다세대 주거와 입주율은 현장에서 확인하세요.'},
  {id:'competition',label:'인접 진료 공급',rule:'1km 안 한의원 5→35곳, 정형·통증 신고 의원 3→25곳 사이에서 각각 만점→0점으로 낮춥니다. 직접 경쟁 80%, 인접 진료 20%를 반영합니다.'},
];
const rising = (n,low,high)=>Math.max(0,Math.min(1,(n-low)/(high-low)));
const falling = (n,low,high)=>1-rising(n,low,high);
const oneDecimal = n=>Math.round(n*10)/10;
const validCount = n=>Number.isFinite(n) && n>=0;

export function assessCandidate(site, profileId='capital', origin=priorityData.origin.coordinate) {
  const profile=profiles[profileId];
  if (!profile) throw new Error('알 수 없는 비교 기준');
  if (!Array.isArray(origin) || origin.length!==2 || !origin.every(Number.isFinite) ||
      Math.abs(origin[0])>180 || Math.abs(origin[1])>90) throw new Error('출발점 좌표 확인 필요');
  const km=distanceMeters(origin,site.coordinate)/1000;
  const values={
    rent: validCount(site.rent.monthlyManwon) ? falling(site.rent.monthlyManwon,100,300) : null,
    commute:falling(km,2,15),
    housing:validCount(site.households) ? rising(site.households,0,12000) : null,
    // Once observed adjacent supply already reaches the zero-point threshold,
    // additional unclassified departments cannot change this component.
    competition:validCount(site.korean) && validCount(site.western) && (site.departmentMissing===0 || site.western>=25)
      ? .8*falling(site.korean,5,35)+.2*falling(site.western,3,25) : null,
  };
  const parts=scoreRules.map(rule=>{
    const max=profile.weights[rule.id], fraction=values[rule.id];
    return {...rule,max,points:fraction===null?null:oneDecimal(max*fraction)};
  });
  const score=oneDecimal(parts.reduce((sum,part)=>sum+(part.points ?? 0),0));
  const upperScore=oneDecimal(score+parts.reduce((sum,part)=>sum+(part.points===null?part.max:0),0));
  return {...site,profileId,rank:null,score,upperScore,complete:parts.every(part=>part.points!==null),
    commuteKm:oneDecimal(km),parts};
}

export function rankCandidates(profileId='capital', {origin=priorityData.origin.coordinate}={}) {
  const rows=priorityData.sites.map(site=>assessCandidate(site,profileId,origin)).sort((a,b)=>
    Number(b.complete)-Number(a.complete) ||
    (a.complete ? b.score-a.score : b.upperScore-a.upperScore) || a.id.localeCompare(b.id));
  for(let i=0;i<rows.length && rows[i].complete;i++) {
    rows[i].rank=i>0 && rows[i].score===rows[i-1].score ? rows[i-1].rank : i+1;
  }
  return rows;
}
