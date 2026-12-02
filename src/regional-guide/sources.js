import evidence from './institution-data.json' with {type:'json'};
import routes from './walks.json' with {type:'json'};
import {propertySources} from './property.js';

export function regionalSources(region){
  const flow=region==='gimhae' ? [
    {label:'김해시 행정동별 방문인구 · 관측월',asOf:evidence.gimhaeFlow.month,url:evidence.gimhaeFlow.url},
    {label:'행정동 경계 · 과거 통계의 코드·이름 대조',asOf:evidence.gimhaeFlow.boundaryDate,url:evidence.gimhaeFlow.boundaryUrl},
  ] : [
    {label:'행정안전부 인구감소지역 생활인구 · 남해군',asOf:Object.keys(evidence.namhaeFlow.months).sort().at(-1),url:evidence.namhaeFlow.url},
    {label:'국토교통부 전국 버스정류장',asOf:evidence.namhaeStops.asOf,url:evidence.namhaeStops.url},
  ];
  const salesYears=Object.keys(evidence.provinceSales).sort();
  return [...propertySources(region),...flow,
    ...Array.from(new Set(salesYears.map(y=>evidence.provinceSales[y].url)),url=>({label:'국가데이터처 서비스업조사 · 경남 일반의원·한의원',asOf:salesYears.filter(y=>evidence.provinceSales[y].url===url).join('·')+'년',url})),
    {label:'© OpenStreetMap 기여자 · 보행 경로 (ODbL)',asOf:routes.source.asOf.slice(0,10),url:routes.source.url},
    {label:'Terrain Tiles / Mapzen · USGS 지형 자료 조회',asOf:routes.source.demChecked,url:routes.source.terrainUrl},
  ];
}
export function uniqueSources(rows){
  return [...new Map(rows.map(s=>[s.url,s])).values()];
}
