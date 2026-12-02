import '../opening-guide-rent.js';
import {CHECKS} from '../clinic-notebook.js';

const fields=['label','address','unit','visited','use','verification','deposit','rent','fees','access','note'];
const storageKey=(area,id)=>'buja.regional-visit.v1/'+encodeURIComponent(area)+'/'+id;
function readRows(area){
  const prefix=storageKey(area,'');
  const rows=[];
  for(let i=0;i<localStorage.length;i++){
    const key=localStorage.key(i);
    if(!key?.startsWith(prefix))continue;
    try {
      const r=JSON.parse(localStorage.getItem(key));
      if(r?.id && key===storageKey(area,r.id) && typeof r.label==='string')rows.push(r);
    }catch{/* Keep other saved rooms readable. */}
  }
  return rows.sort((a,b)=>(b.visited||'').localeCompare(a.visited||'') || a.label.localeCompare(b.label,'ko'));
}

class RegionalVisitBook extends HTMLElement{
  connectedCallback(){
    if(this.form)return;
    this.innerHTML='<details class="rg-details"><summary>후보 호실 수첩 · 방문 기록</summary><small data-scope></small><div class="rg-saved"></div>'+
      '<button type="button" data-new>호실 추가</button><form class="rg-room" hidden>'+
      '<label>호실 이름<input name="label" required maxlength="100"></label><label>방문일<input type="date" name="visited"></label>'+
      '<label>도로명주소<input name="address" maxlength="180"></label><label>층·호<input name="unit" maxlength="60"></label>'+
      '<label>대장상 층·호 용도<input name="use" maxlength="120"></label><label>용도 확인 단계<select name="verification"><option>미확인</option><option>대장 열람</option><option>관할 부서 상담</option></select></label>'+
      '<label>보증금 (만원)<input type="number" min="0" step="any" name="deposit"></label><label>월세 (만원)<input type="number" min="0" step="any" name="rent"></label><label>월 관리비 (만원)<input type="number" min="0" step="any" name="fees"></label>'+
      '<label>하차·주차·승강기<input name="access" maxlength="200"></label><label class="rg-wide">현장 메모<textarea name="note" rows="2" maxlength="1200"></textarea></label>'+
      '<details class="rg-wide"><summary>현장에서 확인한 항목</summary><div data-checks></div></details>'+
      '<div class="rg-wide"><button type="submit">호실 저장</button> <button type="button" data-cancel>닫기</button> <button type="button" data-remove hidden>저장 기록 삭제</button></div></form>'+
      '<p role="status"></p></details><opening-rent-check></opening-rent-check>';
    this.form=this.querySelector('form');this.list=this.querySelector('.rg-saved');this.message=this.querySelector('[role=status]');
    this.pending=new Map();
    const checks=this.querySelector('[data-checks]');
    for(const [key,title,items] of CHECKS){
      const group=document.createElement('fieldset');group.dataset.group=key;
      const legend=document.createElement('legend');legend.textContent=title;group.append(legend);
      for(const [id,text] of items){
        const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.dataset.check=id;
        label.append(input,text);group.append(label);
      }
      checks.append(group);
    }
    this.querySelector('[data-new]').onclick=()=>this.edit({});
    this.querySelector('[data-cancel]').onclick=()=>{this.form.hidden=true;this.pending.delete(this.area);};
    this.querySelector('[data-remove]').onclick=()=>this.remove();
    this.form.onsubmit=e=>{e.preventDefault();this.save();};
    this.addEventListener('focusin',()=>{if(this.form.hidden)this.reload();},{once:true});
  }
  setArea(region,id,name,practice){
    this.connectedCallback();
    this.querySelector('[data-group=herbs]').hidden=practice==='western' || practice==='clinic';
    const area=region+'/'+id;
    if(area===this.area)return;
    if(this.area && !this.form.hidden)this.pending.set(this.area,this.draft());
    this.area=area;this.name=name;
    this.querySelector('[data-scope]').textContent=name+' · 이 브라우저에 저장';
    this.querySelector('opening-rent-check').setCandidate(area,name);
    this.form.hidden=true;this.message.textContent='';this.reload();
    if(this.pending.has(area))this.edit(this.pending.get(area));
  }
  reload(){
    try{this.rows=readRows(this.area);}catch{this.rows=[];this.message.textContent='기기 저장소를 열 수 없습니다.';}
    this.list.replaceChildren(...this.rows.map(row=>{
      const b=document.createElement('button');b.type='button';
      b.textContent=[row.label,row.unit,row.visited].filter(Boolean).join(' · ');
      b.onclick=()=>this.edit(row);return b;
    }));
  }
  startAddress(address){
    this.querySelector('details').open=true;
    this.edit({label:address.name || '',address:address.address || ''});
    this.scrollIntoView({block:'nearest'});
  }
  edit(row){
    this.id=row.id || crypto.randomUUID();this.form.reset();
    for(const key of fields)if(row[key])this.form.elements[key].value=row[key];
    for(const input of this.form.querySelectorAll('[data-check]'))input.checked=row.checks?.includes(input.dataset.check)===true;
    this.querySelector('[data-remove]').hidden=!this.rows.some(r=>r.id===this.id);
    this.form.hidden=false;this.message.textContent='';this.form.elements.label.focus({preventScroll:true});
  }
  draft(){return {id:this.id,checks:[...this.form.querySelectorAll('[data-check]:checked')].map(i=>i.dataset.check),
    ...Object.fromEntries(fields.map(k=>[k,this.form.elements[k].value.trim()]))};}
  save(){
    const row=this.draft();
    if(!row.label){this.message.textContent='호실 이름을 입력하세요.';return;}
    if(row.verification!=='미확인' && (!row.address || !row.unit || !row.use)){
      this.message.textContent='용도를 확인한 호실은 주소, 층·호, 확인한 용도를 입력하세요.';return;
    }
    try{localStorage.setItem(storageKey(this.area,row.id),JSON.stringify(row));}
    catch{this.message.textContent='기기에 저장하지 못했습니다. 입력한 내용을 확인하세요.';return;}
    this.pending.delete(this.area);this.form.hidden=true;this.reload();this.message.textContent=row.label+' 저장됨';
  }
  remove(){
    if(!window.confirm('이 호실의 저장 기록을 삭제할까요?'))return;
    try{localStorage.removeItem(storageKey(this.area,this.id));}
    catch{this.message.textContent='삭제하지 못했습니다.';return;}
    this.form.hidden=true;this.pending.delete(this.area);this.reload();this.message.textContent='기록을 삭제했습니다.';
  }
}
customElements.define('regional-visit-book',RegionalVisitBook);
