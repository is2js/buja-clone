import Alpine from 'alpinejs';
import {priorityData,profiles,rankCandidates} from './model.js';
import {comparableRent,quoteScenario} from './decision.js';
import {visitAdvice} from './editorial.js';
import {compareOffers,amount} from './rental-comparison.js';
import './rental.css';
import drives from './drives.json' with {type:'json'};
import './field-map.js';
import './budget.js';
import '../opening-guide/style.css';
import './style.css';

const format=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:1});
const fmt=(v,s='')=>Number.isFinite(v)?format.format(v)+s:'자료 미확인';
const catalog=new Map(priorityData.sites.map(c=>[c.id,c]));
const rankings=new Map();
const options=Object.entries(profiles).map(([id,p])=>({id,label:p.label}));
const rentText=s=>Number.isFinite(s.rent.monthlyManwon)?fmt(s.rent.monthlyManwon,'만원'):'현장 견적 필요';
const publicPoint=(name,point)=>encodeURIComponent(name)+','+point[1]+','+point[0];
const missing=s=>s.parts.filter(part=>part.points===null).map(part=>part.label).join(' · ');
const files=Object.values(import.meta.glob('./listings/*.json',{eager:true,import:'default'}));
const currentRentals=compareOffers(priorityData.sites,files);

Alpine.data('openingPriority',()=>({
  data:priorityData, options, driveData:drives, profile:'capital', from:'', selectedId:'', quotes:{}, heldOpen:false,
  originOptions:[...catalog.values()].sort((a,b)=>a.name.localeCompare(b.name,'ko')),
  init(){
    const query=new URLSearchParams(location.search),requested=query.get('profile');
    if(options.some(o=>o.id===requested))this.profile=requested;
    this.selectedId=catalog.has(query.get('site'))?query.get('site'):this.complete[0].id;
    this.heldOpen=!this.selected.complete;
  },
  get origin(){return catalog.get(this.from)?.coordinate || priorityData.origin.coordinate;},
  get originLabel(){return catalog.get(this.from)?.name || priorityData.origin.label;},
  get ranking(){
    const key=this.profile+'/'+this.from;
    if(!rankings.has(key))rankings.set(key,rankCandidates(this.profile,{origin:this.origin}));
    return rankings.get(key);
  },
  get complete(){return this.ranking.filter(c=>c.complete);},
  get incomplete(){return this.ranking.filter(c=>!c.complete);},
  get selected(){return this.ranking.find(c=>c.id===this.selectedId) || this.complete[0];},
  depositLimit:'',
  get rentalChoices(){
    return this.depositLimit ? compareOffers(priorityData.sites,files,undefined,Number(this.depositLimit)) : currentRentals;
  },
  get rentalGroup(){return this.rentalChoices.find(c=>c.id===this.selectedId);},
  get eligibleCalls(){return this.rentalChoices.filter(c=>c.callRank!==null).length;},
  get rentalAreas(){
    return this.rentalChoices.map(c=>({...c,baseline:this.ranking.find(s=>s.id===c.id)?.rank}))
      .sort((a,b)=>(a.callRank??99)-(b.callRank??99) || (a.priceRank??99)-(b.priceRank??99));
  },
  openOffers(id){
    this.select(id,false);
    this.$nextTick(()=>document.getElementById('listings').scrollIntoView({block:'start'}));
  },
  amount,
  get drive(){
    const route=drives.sites[this.selected.id];
    return route && route.coordinate.every((n,i)=>n===this.selected.coordinate[i]) && Number.isFinite(route.outM)?route:null;
  },
  get verdict(){
    const s=this.selected;
    if(!s.complete)return s.rent.kind==='unknown'
      ? s.name+'은 기점에 대응하는 공공 조사 임차료가 없습니다. 공개 매물이 있는 지역은 개별 광고 금액과 통근·배후 자료를 함께 살펴보세요.'
      : s.name+'은 신고 진료과목 등 비교 자료가 일부 빠져 있어 순위를 보류했습니다. 운영 중인 경쟁 기관을 현장에서 대조하세요.';
    if(s.id==='suji-gu-office')return '먼저 풍덕천동의 주거지 연결 상가에 전화할 만합니다. 확인된 주거 배후와 2층 임차비가 함께 유리합니다. 정형·통증 의원이 많아 같은 시간대 통증 환자가 어느 건물로 들어가는지가 관건입니다.';
    if(s.id==='ori')return '분당 남쪽에서는 구미동의 기존 주거 상가를 먼저 검토할 만합니다. 미금역과 같은 임대료 조사상권에 속하면서 주변 한의원 수가 적습니다. 큰 도로를 건너야 하는 단지는 실제 내원권에서 빠질 수 있습니다.';
    if(s.id==='gwanggyo-jungang')return '주거 배후와 일부 거리의 2층 임차비가 장점입니다. 출근 거리가 길어지므로 견적 절감액과 두 사람의 주간 왕복 시간을 함께 비교할 후보입니다.';
    if(s.id==='migeum')return '입주 이후 가까운 곳에서 야간진료를 운영할 때 검토할 만합니다. 환승역 주변 한의원 밀집도가 높아, 출구 정면 호실보다 단지와 바로 이어지는 건물의 주차·승강기 조건부터 확인하세요.';
    const ordered=[...s.parts].sort((a,b)=>b.points/b.max-a.points/a.max);
    return s.name+'에서 비교상 가장 유리한 항목은 '+ordered[0].label+'입니다. '+ordered.at(-1).label+' 항목은 아래 근거와 실제 호실 조건을 대조해 보세요.';
  },
  get advice(){return visitAdvice(this.selected);},
  get quoteLimit(){return comparableRent(this.selected,this.complete[0]?.score,this.profile,this.origin);},
  get scenario(){return quoteScenario(this.selected,this.quotes[this.selectedId],this.profile,this.origin,this.ranking);},
  get clinicUrl(){
    const id=this.selected.id;
    if(!this.selected.guideId || id==='seongnam')return '';
    return '../clinic-location-study/?'+new URLSearchParams({anchor:id,radius:'1000'})+'#clinics';
  },
  get directions(){
    return 'https://map.kakao.com/link/by/car/'+publicPoint(this.originLabel,this.origin)+'/'+publicPoint(this.selected.name,this.selected.coordinate);
  },
  fmt,rentText,missing,
  select(id,scroll=true){
    if(!catalog.has(id))return;
    this.selectedId=id;
    if(!this.selected.complete)this.heldOpen=true;
    this.sync();
    if(scroll && matchMedia('(max-width: 760px)').matches)this.$nextTick(()=>document.getElementById('candidate')?.scrollIntoView({behavior:'instant'}));
  },
  changeBasis(){
    this.selectedId=this.complete[0].id;this.heldOpen=false;this.sync();
  },
  sync(){
    const url=new URL(location.href);
    // Only public candidate and ranking mode are shareable. Private financial and origin inputs stay in memory.
    url.searchParams.set('site',this.selectedId);url.searchParams.set('profile',this.profile);
    history.replaceState(history.state,'',url);
  },
}));
Alpine.start();
