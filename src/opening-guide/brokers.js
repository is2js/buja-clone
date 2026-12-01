import {guideRadii} from './radii.js';

const registry='https://www.data.go.kr/data/15107745/standard.do';
const seoul='https://data.seoul.go.kr/dataList/OA-23037/S/1/datasetView.do';
const directory='https://irts.molit.go.kr/usr/cmn/main/home/RtecsLreaSearch.do';

export async function loadBrokers(siteId,radius) {
  const files=import.meta.glob('./broker-data/*.json',{import:'default'});
  const file=files['./broker-data/'+siteId+'.json'];
  if (!file || !guideRadii.includes(Number(radius))) throw new Error('후보지 중개사무소 범위를 확인할 수 없습니다.');
  const rows=await file();
  const today=Math.floor(Date.now()/86400000);
  return rows.filter(row=>row.meters<=Number(radius)).map(row=>{
    const lookup=new URL(directory);
    lookup.searchParams.set('searchKeyword',row.name);
    lookup.searchParams.set('sidoCd',row.source==='seoul'?'11':'41');
    const lastCheck=Math.floor(Date.parse(row.phoneAsOf)/86400000);
    const phone=row.phoneSourceUrl && today-lastCheck>365 ? null : row.phone;
    return {...row,phone,kind:'broker',sourceUrl:row.source==='seoul'?seoul:registry,lookupUrl:lookup.href};
  });
}
