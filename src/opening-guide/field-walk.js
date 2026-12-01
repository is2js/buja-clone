import './field-walk.css';
const files=import.meta.glob('./field-walks/*.json',{import:'default'});
const number=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:1});
const reasons={
  snap_too_far:'보행망 접속점이 50m 안에서 확인되지 않았습니다.',
  no_route:'공개 보행망에서 양 끝을 잇는 길이 확인되지 않았습니다.',
  uncertain_detour:'보행망의 우회가 커서 실제 보행거리를 확인하기 어렵습니다.',
  uncertain_access:'도로에 연결하기까지의 거리 오차가 커서 이 짧은 경로의 시간을 산정하기 어렵습니다.',
};

function element(tag,text){
  const el=document.createElement(tag);
  if(text)el.textContent=text;
  return el;
}
function link(text,href){
  const a=element('a',text);a.href=href;a.target='_blank';a.rel='noopener noreferrer';return a;
}
function directions(start,end,label){
  const point=(name,[lon,lat])=>encodeURIComponent(name)+','+lat+','+lon;
  return 'https://map.kakao.com/link/by/walk/'+point(start.label,start.coordinate)+'/'+point(label,end);
}

class FieldWalk extends HTMLElement {
  async setRoute(site,radius,practice,place){
    const provider=this.hasAttribute('data-provider');
    const eligible=site && (!provider || ['koreanClinic','clinic','koreanHospital','hospital'].includes(place?.kind));
    const key=eligible?JSON.stringify([site.id,radius,practice,provider&&place.name,provider&&place.coordinate]):null;
    if(key===this.key)return;
    this.key=key;this.hidden=!eligible;this.replaceChildren();
    if(!eligible)return;
    this.showStatus('답사 경로 확인 중');
    try{
      const data=await files['./field-walks/'+site.id+'.json']();
      if(this.key!==key)return;
      const row=provider?data.facilities[place.coordinate.join(',')]:data.stops[radius];
      if(!row){this.showStatus('이 목적지의 답사 경로 자료가 없습니다.');return;}
      this.replaceChildren();
      this.drawRoute(data,row,provider?place.name:'등록 업소 최다 격자',provider?place.coordinate:row.coordinate,provider?'선택 기관까지':'첫 방문 상권까지',site,radius);
      const fallback=!provider && row.reason && data.alternatives[radius]?.[practice];
      if(fallback)this.drawRoute(data,fallback,fallback.name,fallback.coordinate,'대안 · 보행망에서 확인된 비교 기관',site,radius);
    }catch{
      if(this.key===key)this.showStatus('답사 경로 파일을 불러오지 못했습니다.');
    }
  }
  showStatus(message){
    if(!this.hasAttribute('data-provider')){this.textContent=message;return;}
    const card=element('section');
    card.className='provider-fact walk-status';card.dataset.walk='';
    card.append(element('small','선택 기관까지'),element('strong',message));
    this.replaceChildren(card);
  }
  drawRoute(data,row,target,end,title,site,radius){
    const start=data.starts[row.origin], panel=element('section');
    const provider=this.hasAttribute('data-provider');
    const body=provider?element('div'):panel;
    const routeName=start.label+' → '+target;
    const known=Number.isFinite(row.meters);
    const walk=known?'보행망 '+number.format(row.meters)+'m · 도보 약 '+Math.max(1,Math.ceil(row.meters/4000*60))+'분'
      :'도보 거리·시간·경사 미확인';
    if(provider){
      panel.className='provider-fact';panel.dataset.walk='';
      const details=element('details'),summary=element('summary');
      summary.append(element('small',title),element('strong',walk));
      const ends=element('span',routeName);ends.className='provider-period';summary.append(ends);
      body.className='provider-fact-body';
      body.append(element('p','출발점과 기관 사이 직선 '+number.format(row.direct)+'m'));
      details.append(summary,body);panel.append(details);
    }else{
      panel.className='field-walk-card';
      panel.append(element('small',title),element('strong',routeName),element('p',walk+' · 직선 '+number.format(row.direct)+'m'));
    }
    if(known){
      const slope=Number.isFinite(row.uphill)?'누적 오름 '+number.format(row.up)+'m · 내림 '+number.format(row.down)+'m · 약 60m 구간 최대 오르막 '+number.format(row.uphill)+'%':
        '경사 미산정 · 60m 이상 보행 구간과 연속 고도 표본이 필요합니다.';
      body.append(element('p',slope));
    }else body.append(element('p',reasons[row.reason] || '경로 자료가 부족합니다.'));
    const controls=element('div');controls.className='field-walk-controls';
    if(row.path?.length>=2){
      const button=element('button','임장지도에 경로선 보기');button.type='button';
      button.addEventListener('click',()=>document.getElementById('survey-map')?.showFieldWalk(site.id,radius,row.path,start.label+' → '+target));
      controls.append(button);
    }
    controls.append(link('현재 도보 길찾기 ↗',directions(start,end,target)));body.append(controls);
    const more=provider?body:element('details');
    if(!provider){more.append(element('summary','종점·산정 기준'));body.append(more);}
    more.append(element('p',target==='등록 업소 최다 격자'
      ?'도착점은 100m 격자 안 등록 업소의 평균 좌표입니다. 임차할 건물의 실제 출입구까지 현장에서 다시 걸어 보세요.'
      :'도착점은 심평원 의료기관 대표 좌표입니다. 건물 입구와 진료층까지는 별도로 확인하세요.'));
    if(known)more.append(element('p','양 끝의 도로 접속 거리 '+number.format(row.snap[0])+'m / '+number.format(row.snap[1])+'m는 경로에서 제외했습니다. 시속 4km 기준이며 역사 안 이동, 신호 대기, 계단과 승강기 대기는 현장에서 더하세요.'));
    more.append(element('p','보행망 '+data.sourceDate.slice(0,10)+' UTC · 고도 자료 확인 '+data.demChecked+'. 약 30m 지형 표본으로 추정해 계단·육교·지하통로·건물 문턱의 경사는 확인할 수 없습니다.'));
    more.append(element('p','출발 '+start.coordinate.slice().reverse().join(', ')+' / 도착 '+end.slice().reverse().join(', ')));
    more.append(link('© OpenStreetMap 기여자 · ODbL','https://www.openstreetmap.org/copyright'),' · ',link('Terrain Tiles / Mapzen · USGS','https://registry.opendata.aws/terrain-tiles/'));
    if(start.osmNode)more.append(' · ',link('등록 출입구','https://www.openstreetmap.org/node/'+start.osmNode));
    this.append(panel);
  }
}

customElements.define('field-walk',FieldWalk);
