import data from './clinic-admin-footfall-data.json' with {type:'json'};

const sources = {
  seoul: {sourceName:'서울특별시 상권분석서비스 길단위인구(행정동)',sourceUrl:'https://data.seoul.go.kr/dataList/OA-22178/S/1/datasetView.do'},
  gyeonggi: {sourceName:'경기도 시군구 행정동별 시간대별 유동인구',sourceUrl:'https://www.data.go.kr/data/15151641/fileData.do'},
};
const seoulLabels = ['00~06시','06~11시','11~14시','14~17시','17~21시','21~24시'];
const ggLabels = Array.from({length:10},(_,i)=>'원천 구간 TZ'+String(i+1).padStart(2,'0'));

export function providerAdminContext(coordinate, adminCode) {
  if (!Array.isArray(coordinate) || coordinate.length!==2 || !coordinate.every(Number.isFinite)) return null;
  const [x,y] = coordinate.map(v=>Math.round(v*1e6));
  if (Math.abs(coordinate[0]*1e6-x)>1e-5 || Math.abs(coordinate[1]*1e6-y)>1e-5) return null;
  // Vite serves a JavaScript module in development; Node reads the JSON file directly.
  let low=0, high=data.points.length;
  while (low<high) {
    const mid=Math.floor((low+high)/2);
    const [lon,lat]=data.points[mid];
    if (lon<x || (lon===x && lat<y)) low=mid+1;
    else high=mid;
  }
  const point=data.points[low];
  if (!point || point[0]!==x || point[1]!==y) return null;
  const [code,adminName,index,hasSourceRow=true]=data.codes[point[2]];
  if (adminCode && code!==adminCode) return null;
  const [areaName,values]=data.areas[index];
  const gg=code.startsWith('41');
  const labels=gg ? ggLabels : seoulLabels;
  return {
    ...sources[gg ? 'gyeonggi' : 'seoul'], adminName, areaName,
    granularity:gg ? 'repeated-district' : 'admin',
    scopeLabel:gg ? '시군구 내 공통값' : '행정동 전체',
    note:gg ? (hasSourceRow ? '' : '해당 동의 원천 행이 없습니다. ')+'같은 시군구의 여러 행정동에 모든 시간대와 총계가 동일하게 수록됐습니다. 동별 유동과 원천 구간의 실제 시각은 미확인입니다.'
      : '서울시가 해당 분기에 공표한 행정동 전체의 길단위인구 추정치입니다.',
    period:data.periods[gg ? 1 : 0], unit:'명(추정)',
    total:values[0], bands:labels.flatMap((label,i)=>Number.isFinite(values[i+1]) ? [{label,value:values[i+1]}] : []),
  };
}
