import {BuildingUseMap} from '../opening-guide/building-use-map.js';
import {useLabels} from '../opening-guide/building-uses.js';

// The regional guide ranks its own eligible buildings for field visits.
export class FieldBuildingLayer extends BuildingUseMap {
  setRows(rows) {
    const items=rows || [];
    this.data = {items,ranked:items.filter(r=>r.recommendation)};
    this.selected = rows?.find(r=>r.id===this.selected?.id) || null;
    this.panel();
  }

  visibleRows(project,width,height) {
    const visible = super.visibleRows(project,width,height);
    const picked = visible.find(r=>r.id===this.selected?.id);
    const ranked = visible.filter(r=>r!==picked && r.recommendation);
    const regular = visible.filter(r=>r!==picked && !r.recommendation).slice(0,20-ranked.length-(picked?1:0));
    return [...regular,...ranked,...(picked?[picked]:[])];
  }

  panel() {
    const button = this.host.querySelector('[data-use-switch]');
    if (!button) return;
    button.hidden = !this.data?.items.length;
    button.setAttribute('aria-pressed',String(this.enabled));
    const panel = this.host.querySelector('[data-use-detail]');
    const row = this.selected;
    panel.hidden = !row;
    if (!row) return;
    panel.querySelector('strong').textContent = (row.recommendation?'답사 '+row.recommendation.rank+'순위 · ':'')+(row.name || row.address)+' · '+useLabels[row.status];
    panel.querySelector('[data-use-address]').textContent = row.address;
    panel.querySelector('[data-use-record]').textContent = '건물 주용도 '+(row.mainUse || '미확인')+
      (row.status==='mixed'?' · 기타용도에 제1종 포함':'')+' · 해당 층·호의 용도와 임대 가능 여부는 현장에서 확인하세요.';
  }
}
