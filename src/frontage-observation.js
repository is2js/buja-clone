import {frontageKey, frontageRecord, koreanMinute, readFrontage} from './frontage-records.js';

const changed = 'buja-frontage-changed';
const format = new Intl.NumberFormat('ko-KR');
const template = document.createElement('template');
template.innerHTML = `
  <style>
    :host{display:block;color:inherit;font:inherit}
    :host([hidden]){display:none}
    details{border-top:1px solid color-mix(in srgb,currentColor 22%,transparent);padding:6px 0}
    summary{cursor:pointer;font-size:12px;font-weight:600} summary strong{font:inherit}
    p,li,label{font-size:12px;line-height:1.5} p{margin:6px 0}
    ul{list-style:none;padding:0;margin:4px 0} li{display:flex;align-items:baseline;gap:8px;padding:2px 0;overflow-wrap:anywhere}
    form{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(115px,100%),1fr));gap:5px 8px;margin:8px 0}
    label{display:grid;gap:2px} input,button{font:inherit;color:inherit}
    input{width:100%;min-width:0;box-sizing:border-box;border:1px solid color-mix(in srgb,currentColor 45%,transparent);border-radius:4px;background:transparent;padding:5px}
    button{border:1px solid currentColor;border-radius:4px;cursor:pointer;padding:4px 8px;background:transparent;justify-self:start}
    button[type=submit],label.wide{grid-column:1/-1} li button{font-size:11px;white-space:nowrap}
  </style>
  <details>
    <summary>상가 앞 보행량 · <strong></strong></summary>
    <p>이 기관의 건물 앞에서 직접 센 통행 횟수를 기록하세요. 이 브라우저에만 저장됩니다.</p>
    <ul aria-label="내 현장 기록"></ul>
    <form>
      <label class="wide">관찰 지점<input name="point" maxlength="60" placeholder="예: 건물 정문 앞" required></label>
      <label class="wide">관찰 종료 (한국시간)<input name="end" type="datetime-local" required></label>
      <label>관찰 시간 (분)<input name="minutes" type="number" inputmode="numeric" min="1" max="1440" value="15" required></label>
      <label>통행 횟수 (건)<input name="count" type="number" inputmode="numeric" min="0" required></label>
      <button type="submit">내 관찰 저장</button>
    </form>
    <p role="status"></p>
  </details>`;

class FrontageObservation extends HTMLElement {
  constructor(){
    super();
    const root=this.attachShadow({mode:'open'});
    root.append(template.content.cloneNode(true));
    this.details=root.querySelector('details');
    this.form=root.querySelector('form');
    this.status=root.querySelector('[role="status"]');
    this.form.addEventListener('submit',event=>this.save(event));
    this.details.addEventListener('toggle',()=>{
      if(this.details.open) {
        if(!this.form.elements.end.value)this.form.elements.end.value=koreanMinute();
      }
    });
    this.sync=event=>{
      if(event.type === changed ? event.detail===this.key : !event.key || event.key.startsWith(this.key)) this.renderRecords();
    };
  }
  connectedCallback(){
    window.addEventListener(changed,this.sync);
    window.addEventListener('storage',this.sync);
    this.hidden=!this.key;
    this.renderRecords();
  }
  disconnectedCallback(){
    window.removeEventListener(changed,this.sync);
    window.removeEventListener('storage',this.sync);
  }
  set facility(value){
    const key=frontageKey(value);
    if(this.key===key)return;
    this.key=key;
    this.hidden=!key;
    this.details.open=false;
    this.form.reset();
    this.status.textContent='';
    this.renderRecords();
  }
  save(event){
    event.preventDefault();
    if(!this.key)return;
    const row=frontageRecord(Object.fromEntries(new FormData(this.form)));
    if(!row){this.status.textContent='관찰 지점과 이미 지난 종료 시각, 관찰 시간 및 횟수를 확인하세요.';return;}
    try {localStorage.setItem(this.key+crypto.randomUUID(),JSON.stringify(row));}
    catch {this.status.textContent='이 브라우저에 저장할 수 없습니다. 저장 공간과 설정을 확인하세요.';return;}
    this.form.elements.count.value='';
    this.status.textContent='이 기관의 현장 기록을 저장했습니다.';
    window.dispatchEvent(new CustomEvent(changed,{detail:this.key}));
  }
  renderRecords(){
    if(!this.key)return;
    const root=this.shadowRoot, list=root.querySelector('ul'), summary=root.querySelector('strong');
    list.replaceChildren();
    let rows;
    try {rows=readFrontage(localStorage,this.key);}
    catch {summary.textContent='이 브라우저의 현장 기록을 읽을 수 없음';return;}
    const measure=row=>row.minutes+'분간 '+format.format(row.count)+'건';
    summary.textContent=rows.length ? '내 실측 '+measure(rows[0]) : '실측 자료 없음 · 현장 기록';
    for(const row of rows){
      const li=document.createElement('li'), remove=document.createElement('button');
      remove.type='button';remove.textContent='삭제';
      const label=row.end.replace('T',' ')+' 종료 · '+row.point+' · '+measure(row);
      remove.setAttribute('aria-label',label+' 기록 삭제');
      remove.addEventListener('click',()=>{
        try {localStorage.removeItem(row.id);}
        catch {this.status.textContent='현장 기록을 삭제할 수 없습니다.';return;}
        this.status.textContent='선택한 현장 기록을 삭제했습니다.';
        window.dispatchEvent(new CustomEvent(changed,{detail:this.key}));
      });
      li.append(label,remove);list.append(li);
    }
  }
}

customElements.define('frontage-observation',FrontageObservation);
