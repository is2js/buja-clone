import {guideRadii} from './radii.js';

export const useLabels={first:'주용도 제1종',mixed:'제1종 포함'};

export async function loadBuildingUses(site,radius) {
  const files=import.meta.glob('./building-use-data/*.json',{import:'default'});
  const load=files['./building-use-data/'+site?.id+'.json'];
  if (!load || !guideRadii.includes(radius)) throw new Error('후보지와 반경을 확인하세요.');
  const data=await load();
  if(data.siteId!==site.id)throw new Error('건물 용도 자료의 후보가 다릅니다.');
  return {...data,items:data.items.filter(row=>row.meters<=radius)};
}
