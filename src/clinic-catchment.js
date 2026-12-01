import {isFieldFacility, validCoordinate} from './clinic-notebook.js';
import {radiusLabel} from './opening-guide/radii.js';
import {loadApartmentCatchmentData,getApartmentCatchment} from './apartment-catchment.js';

const number=new Intl.NumberFormat('ko-KR');

export class FacilityCatchment {
  constructor(refresh,load=loadApartmentCatchmentData,calculate=getApartmentCatchment) {
    this.refresh=refresh;
    this.load=load;
    this.calculate=calculate;
    this.revision=0;
  }

  select(row,radiusM,retry=false) {
    const center=row?.coordinate;
    const eligible=isFieldFacility(row) && row.kind!=='pharmacy' && validCoordinate(center);
    const key=eligible ? JSON.stringify([row.name,center,radiusM]) : '';
    if (this.key===key && !retry) return;
    this.key=key;
    const revision=++this.revision;
    this.state=eligible ? {center,radiusM,name:row.name,result:null,loading:true} : null;
    if (!eligible) return;
    return this.load().then(dataset=>{
      if (this.revision!==revision) return;
      this.state.result=this.calculate(dataset,center,radiusM);
    }).catch(()=>{
      if (this.revision===revision) this.state.failed=true;
    }).finally(()=>{
      if (this.revision!==revision) return;
      this.state.loading=false;
      this.refresh();
    });
  }
}

export function facilityCatchmentSummary(state) {
  if (!state) return '';
  const radius=radiusLabel(state.radiusM);
  const start=state.name+' 중심 직선 '+radius+' · ';
  if (state.loading) return start+'배후 아파트를 확인하고 있습니다.';
  if (state.failed) return start+'배후 아파트 자료를 불러오지 못했습니다.';
  const result=state.result;
  if (!result?.complexes.length) {
    return start+(result?.status==='available' && result.households===0 ? '0세대 · 단지 0곳' : '반경 내 위치가 확인된 아파트 자료 없음');
  }
  const total=result.complexes.length;
  const homes=Number.isFinite(result.households) ? '등록 '+number.format(result.households)+'세대' : '등록 세대수 미확인';
  const counted=result.missingCount ? '단지 '+number.format(total)+'곳 중 '+number.format(total-result.missingCount)+'곳 세대수 확인'
    : '단지 '+number.format(total)+'곳';
  return [start+'배후 아파트 '+homes,counted,result.status==='partial' ? '부분 집계' : ''].filter(Boolean).join(' · ');
}
