import benchmarks from './finance-data.json' with {type:'json'};

const industryUrl = 'https://kosis.kr/statHtml/statHtml.do?orgId=101&tblId=DT_3KB9001';
const regions = {'서울':'서울특별시', '경기':'경기도'};
const marketSources = {
  '서울':'https://data.seoul.go.kr/dataList/OA-15572/S/1/datasetView.do',
  '경기':'https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=B7BIA8NM4VIXSPPQQV0132089283&infSeq=1',
};
const methodUrl = 'https://www.reb.or.kr/reb/cm/cntnts/cntntsView.do?cntntsId=1049&mi=10335';
const koreaMonth = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit'});
const industry = Object.fromEntries(Object.entries(benchmarks.industry).map(([region,years]) => [
  region, years.map(row => ({...row,
    monthlyWon:Math.round(row.salesMillionWon * 1_000_000 / row.businesses / 12), sourceUrl:industryUrl})),
]));

export function publicFinance(clinic) {
  const rent = benchmarks.rent;
  const addressRegion = clinic?.address?.trim().split(/\s+/,1)[0];
  const region = Object.keys(regions).find(key => addressRegion===key || addressRegion===regions[key]);
  const point = benchmarks.byPoint[clinic?.id];
  const samePoint = point && region===point[2] && clinic?.coordinate?.[0]===point[0] && clinic.coordinate[1]===point[1];
  const area = samePoint ? point[3] : null;
  const series = rent.byProvince[region]?.[area ?? '계'];
  const market = samePoint && point[4]!=null ? benchmarks.markets[point[4]] : null;
  const matched = Boolean(area);
  return {
    regionLabel:regions[region] ?? '지역 미확인',
    industry:industry[region] ?? [],
    market:market ? {...market, sourceUrl:marketSources[region]} : null,
    rent:{
      label:(matched ? area+' 조사상권' : region ? region+' 전체' : '지역 미확인')+' · 집합상가', period:rent.period, unit:'원/㎡·월',
      series:Object.entries(series ?? {}).map(([label,wonPerM2]) => ({label,wonPerM2})),
      matched, sourceUrl:rent.sourceUrl, boundariesUrl:rent.boundariesUrl, methodUrl,
      note:(matched ? '기관 대표좌표가 속한 조사상권의 층별 표본값입니다.' :
        region ? '조사상권과 일치하는 자료가 없어 '+regions[region]+' 전체의 층별 표본값을 표시합니다.' : '주소에서 시도를 확인할 수 없습니다.')+
        ' 임대가능면적은 전용과 공용을 합산합니다. 환산임대료에는 보증금 월환산분이 포함되며 관리비·부가세는 별도입니다.',
    },
  };
}

function numberInput(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw >= 0 ? raw : null;
  if (typeof raw !== 'string' || !/^\d+(?:\.\d+)?$/.test(raw.trim())) return null;
  const value = Number(raw.trim());
  return Number.isFinite(value) ? value : null;
}

export function estimateMonthlyRent(wonPerM2, areaM2) {
  const area = numberInput(areaM2);
  if (!Number.isFinite(wonPerM2) || wonPerM2 <= 0 || !area) return null;
  const monthly = Math.round(wonPerM2 * area);
  return Number.isSafeInteger(monthly) && monthly > 0 ? monthly : null;
}

function inputInWon(value) {
  const manwon = numberInput(value);
  if (manwon === null) return null;
  const won = Math.round(manwon * 10_000);
  return Number.isSafeInteger(won) && (won > 0 || manwon === 0) ? won : null;
}

function invalid(reason) {
  return {valid:false, reason, rentShare:null, occupancyShare:null};
}

export function compareLedger(row = {}, asOf = new Date()) {
  if (!row || !['records','scenario'].includes(row.basis)) return invalid('금액 근거를 선택하세요.');
  const month = /^\d{4}-(?:0[1-9]|1[0-2])$/;
  if (typeof row.salesMonth !== 'string' || typeof row.rentMonth !== 'string' ||
      !month.test(row.salesMonth) || !month.test(row.rentMonth)) return invalid('매출과 월세의 대상 연월을 입력하세요.');
  if (row.salesMonth !== row.rentMonth) return invalid('매출과 월세를 같은 연월 기준으로 맞추세요.');
  const currentMonth = koreaMonth.format(asOf);
  if (row.basis === 'records' && row.salesMonth >= currentMonth) return invalid('증빙 확인에는 마감된 한 달의 총매출과 월세를 입력하세요.');
  const rent = inputInWon(row.rentManwon);
  const sales = inputInWon(row.salesManwon);
  const hasFees = row.feesManwon != null && String(row.feesManwon).trim() !== '';
  const fees = hasFees ? inputInWon(row.feesManwon) : null;
  if (rent === null || sales === null) return invalid('월세와 그달 총매출을 0 이상의 금액으로 입력하세요.');
  if (hasFees && (fees === null || !Number.isSafeInteger(rent + fees))) return invalid('월 관리비를 확인하세요.');
  if (sales === 0) return {valid:true, reason:'월 총매출이 0원이어서 비율을 계산할 수 없습니다.', rentShare:null, occupancyShare:null};
  return {valid:true, reason:'', rentShare:100 * rent / sales, occupancyShare:fees === null ? null : 100 * (rent + fees) / sales};
}
