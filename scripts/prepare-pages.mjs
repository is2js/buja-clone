// Produce a deliberately scoped public artifact without changing local datasets.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { clinicPages } from './clinic-pages.mjs';
import openingGuide from '../src/opening-guide-data.json' with {type: 'json'};
import directoryUpdates from '../src/clinic-directory-updates.json' with {type: 'json'};
import rosterChecks from '../src/opening-guide/clinic-roster-checks.json' with {type:'json'};
import seoulEvents from '../src/opening-guide/seoul-clinic-events.json' with {type:'json'};
import ggEvents from '../src/opening-guide/clinic-license-events.json' with {type:'json'};
import gimhaeTransit from '../src/gimhae-transit.json' with {type:'json'};
import gimhaeHousing from '../src/gimhae-catchment.json' with {type:'json'};
import gimhaeClinics from '../src/gimhae-clinics.json' with {type:'json'};
import gimhaeTrade from '../src/gimhae-shops.json' with {type:'json'};
import gimhaeBrokers from '../src/gimhae-brokers.json' with {type:'json'};
import {regionalSources,uniqueSources} from '../src/regional-guide/sources.js';

export const PUBLIC_PROFILE = 'github-pages-public-v1';
export const WITHHELD_TRANSACTIONS = ['data/real/transactions.json','data/real/transactions-other.json'];
const FILES = ['index.html','opening-guide/index.html','opening-guide/help/index.html','gimhae-guide/index.html','namhae-guide/index.html','clinic-location-study/index.html','opening-priority/index.html','data/geo.json','data/legal.json','data/gtx-public.json','data/gtx-coordinates.json','data/clinic-metro.json','data/sample-3d.json','data/SOURCES.md','data/real/businesses.json'];
const DIRECTORIES = ['assets','data/buildings','data/walking','data/real/apartments'];
const METRIC_FIELDS = new Set(['price','score','transactions','jeonse','change1','change3','change6','monthlyCounts','commercialByRegion','deals','series','history','rentMedian','monthlyRentMedian']);

export function transactionPlaceholder() {
  return {
    status:'withheld',publicProfile:PUBLIC_PROFILE,asOf:null,updatedAt:null,
    source:'공개판 실거래 자료 미제공',months:[],byRegion:{},commercialByRegion:{},businessesByRegion:{},coverage:[],
    notice:'공개판에는 계약일 기준 로컬 실거래 집계와 그 점수를 포함하지 않습니다. 제공기관의 외부 공개 기준을 확인하고 독립 수집 자료로 교체할 예정입니다.',
    sourceUrl:'https://rt.molit.go.kr/pt/xls/xls.do',
    publicationGuidanceUrl:'https://rt.molit.go.kr/pt/info/info.do',
    alternativeSourceUrl:'https://www.data.go.kr/data/3050988/fileData.do',
  };
}

function assertNoMetricPayload(value, source) {
  if (!value || typeof value!=='object') return;
  for (const [key,child] of Object.entries(value)) {
    if (METRIC_FIELDS.has(key) && child!=null && (typeof child!=='object' || Object.keys(child).length)) throw new Error(`공개판 허용 자료에 실거래 지표가 있습니다: ${source} (${key})`);
    if (child && typeof child==='object') assertNoMetricPayload(child,source);
  }
}
async function exists(file) { try {await fs.access(file);return true;} catch {return false;} }
async function renameArtifact(from,to) {
  for (let attempt=0;;attempt++) {
    try {await fs.rename(from,to);return;}
    catch(error) {
      if (!['EPERM','EBUSY','EACCES'].includes(error.code) || attempt>=3) throw error;
      // Windows virus scanners and indexers may briefly hold newly written files.
      await new Promise(resolve=>setTimeout(resolve,250*(attempt+1)));
    }
  }
}
async function copyPublicTree(from,to,relative='') {
  const stat=await fs.lstat(from);
  if (stat.isSymbolicLink()) throw new Error(`심볼릭 링크는 배포하지 않습니다: ${relative}`);
  if (stat.isDirectory()) {
    await fs.mkdir(to,{recursive:true});
    const names=await fs.readdir(from);
    for (const name of names) {
      if (name.startsWith('.') || /^(?:node_modules|work)$/i.test(name)) throw new Error(`배포 허용 목록 밖의 항목입니다: ${relative}/${name}`);
    }
    let index=0;
    await Promise.all(Array.from({length:Math.min(8,names.length)},async()=>{
      while (index<names.length) {const name=names[index++];await copyPublicTree(path.join(from,name),path.join(to,name),`${relative}/${name}`);}
    }));
    return;
  }
  if (!stat.isFile()) throw new Error(`일반 파일이 아닙니다: ${relative}`);
  if (relative.startsWith('data/')) {
    if (!/\.(?:json|md)$/i.test(relative)) throw new Error(`공개 데이터 파일 형식을 확인하세요: ${relative}`);
    if (relative.endsWith('.json')) assertNoMetricPayload(JSON.parse(await fs.readFile(from,'utf8')),relative);
  } else if (relative.startsWith('assets/') && relative.endsWith('.json')) {
    const region=/^assets\/(gimhae|namhae)-[\w-]+\.json$/.exec(relative)?.[1];
    if (!region) throw new Error(`공개 도로 자료 목록에 없는 파일입니다: ${relative}`);
    const source=new URL(`../src/gimhae-guide/road-backdrop/${region}.json`,import.meta.url);
    const [asset,reviewed]=await Promise.all([fs.readFile(from),fs.readFile(source)]);
    if (!asset.equals(reviewed)) throw new Error(`공개 도로 원본과 다른 파일입니다: ${relative}`);
  } else if (relative.startsWith('assets/') && !/\.(?:js|css|woff2?|ttf|png|jpe?g|svg|webp|avif|gif|ico)$/i.test(relative)) {
    throw new Error(`허용하지 않은 빌드 자산 형식입니다: ${relative}`);
  }
  await fs.mkdir(path.dirname(to),{recursive:true});
  await fs.copyFile(from,to);
}

const LICENSE_NOTICE = `# 공개판 데이터 출처와 이용 조건\n\n이 배포물은 전국 지도·3D 건물·공개 단지 목록을 확인하는 학습용 공개판입니다. 로컬 계약일 실거래 집계와 원본 사이트의 가공 시세·뉴스는 포함하지 않습니다.\n\n- 건물과 시범 보행망: © OpenStreetMap contributors, [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). [Geofabrik 대한민국 추출본](https://download.geofabrik.de/asia/south-korea.html)을 건물 타일/보행 그래프로 가공했습니다. 가공 데이터 자체와 처리 스크립트를 이 배포물의 data/buildings, data/walking, data/processing에서 제공합니다. OSM 파생 데이터베이스는 ODbL 1.0으로 제공합니다. 앱 코드 전체의 라이선스를 의미하지 않습니다.\n- 배경 타일: © [OpenStreetMap 기여자](https://www.openstreetmap.org/copyright). 현재 화면의 대화형 조회만 사용하며 [타일 이용 정책](https://operations.osmfoundation.org/policies/tiles/)의 캐시·Referer·출처표시를 유지합니다. 사전 일괄 다운로드·오프라인 타일 배포는 제공하지 않습니다. 서비스 보장은 없습니다.\n- 고도: Terrain Tiles / Mapzen; SRTM 및 GMTED2010 data courtesy of the U.S. Geological Survey. [자료 목록](https://registry.opendata.aws/terrain-tiles/), [원자료별 출처와 조건](https://github.com/tilezen/joerd/blob/master/docs/attribution.md). 저해상도 고도이며 현장 측량이나 세부 보행 가능성을 보증하지 않습니다.\n- 전국 단지: 한국부동산원 [기본정보](https://www.data.go.kr/data/15106861/fileData.do)·[동정보](https://www.data.go.kr/data/15106866/fileData.do), 이용허락범위 제한 없음.\n- 단지 대표 좌표: [서울시 공동주택](https://data.seoul.go.kr/dataList/OA-15818/S/1/datasetView.do), 공공누리 제1유형(출처표시); [하남시](https://www.data.go.kr/data/3047304/fileData.do), [달서구](https://www.data.go.kr/data/15054183/fileData.do), [광산구](https://www.data.go.kr/data/15100132/fileData.do)는 이용허락범위 제한 없음. 실제 출입구를 뜻하지 않습니다.\n- 상권 집계: 소상공인시장진흥공단 [상가(상권)정보](https://www.data.go.kr/data/15083033/fileData.do), 이용허락범위 제한 없음. 업소·업종 집계이며 거래가격·임대료·매출 통계가 아닙니다.\n- 행정/법정 경계와 GTX: 이 배포물의 [data/SOURCES.md](data/SOURCES.md)와 각 파일의 출처·기준일을 확인하세요. 별도 공개 프로필 점검을 통과한 파일만 게시합니다.\n\n브이월드 키와 로컬 프록시는 포함하지 않습니다. 공개판은 OSM 정적 건물을 사용하므로 로컬 브이월드가 보완한 건물과 표시 범위가 다를 수 있습니다.\n`;

export async function preparePages({projectRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),inputDir,outputDir,githubOutput}={}) {
  projectRoot=path.resolve(projectRoot);
  inputDir=path.resolve(inputDir || path.join(projectRoot,'dist'));
  const work=path.join(projectRoot,'work');
  outputDir=path.resolve(outputDir || path.join(work,'pages-dist'));
  // No caller-supplied filesystem path is ever recursively deleted or moved.
  if (outputDir!==path.join(work,'pages-dist')) throw new Error('출력은 프로젝트 work/pages-dist로 제한합니다.');
  if (inputDir===outputDir || !inputDir.startsWith(projectRoot+path.sep)) throw new Error('빌드 입력 경로를 확인하세요.');
  for (const entry of [...FILES,...DIRECTORIES]) if (!await exists(path.join(inputDir,entry))) throw new Error(`필수 빌드 입력이 없습니다: ${entry}`);
  await fs.mkdir(work,{recursive:true});
  const realProject=await fs.realpath(projectRoot), realWork=await fs.realpath(work);
  if (realWork!==path.join(realProject,'work') || (await fs.lstat(inputDir)).isSymbolicLink()) throw new Error('입력·출력의 실제 경로를 확인하세요.');
  if (await exists(outputDir)) {
    let previous;
    try {previous=JSON.parse(await fs.readFile(path.join(outputDir,'release-profile.json'),'utf8'));} catch {throw new Error('기존 pages-dist가 이 스크립트 산출물인지 확인할 수 없습니다. 보존합니다.');}
    if (previous.profile!==PUBLIC_PROFILE || previous.generatedBy!=='scripts/prepare-pages.mjs') throw new Error('기존 pages-dist가 확인된 산출물이 아니므로 보존합니다.');
    if ((await fs.lstat(outputDir)).isSymbolicLink()) throw new Error('출력 경로가 심볼릭 링크입니다.');
  }
  const stage=await fs.mkdtemp(path.join(work,'pages-candidate-'));
  const clinic=await clinicPages(inputDir,stage);
  for (const entry of [...FILES,...DIRECTORIES]) await copyPublicTree(path.join(inputDir,entry),path.join(stage,entry),entry);
  for (const entry of WITHHELD_TRANSACTIONS) {
    await fs.mkdir(path.dirname(path.join(stage,entry)),{recursive:true});
    await fs.writeFile(path.join(stage,entry),JSON.stringify(transactionPlaceholder()));
  }
  for (const entry of ['data/buildings/manifest.json','data/walking/seoul-hanam.json']) {
    const file=path.join(stage,entry),data=JSON.parse(await fs.readFile(file,'utf8'));
    data.source={...data.source,license:'ODbL-1.0',licenseTextUrl:'https://opendatacommons.org/licenses/odbl/1-0/'};
    await fs.writeFile(file,JSON.stringify(data));
  }
  await fs.mkdir(path.join(stage,'data/processing'),{recursive:true});
  for (const name of ['build-osm-buildings.py','build-walking-graph.py','building_publish.py']) await fs.copyFile(path.join(projectRoot,'scripts',name),path.join(stage,'data/processing',name));
  const profile={profile:PUBLIC_PROFILE,generatedBy:'scripts/prepare-pages.mjs',generatedAt:new Date().toISOString(),publicProfile:true,transactionsWithheld:true,withheldFiles:WITHHELD_TRANSACTIONS,reason:transactionPlaceholder().notice,localDataChanged:false,vworldCredentialsIncluded:false};
  await fs.writeFile(path.join(stage,'release-profile.json'),JSON.stringify(profile,null,2)+'\n');
  const railCredits='- 국가철도공단 [도시철도 역사](https://www.data.go.kr/data/15013205/standard.do) 및 [노선 순서](https://www.data.go.kr/data/15013203/standard.do) · 이용허락범위 제한 없음. 서울특별시 [역사 좌표 자료](https://www.data.go.kr/data/15171250/fileData.do) · 공공누리 제1유형. 서울특별시 [수도권 노선도](https://english.seoul.go.kr/wp-content/uploads/2025/09/route-map.pdf)와 대조한 역 간 직선 개략도입니다.';
  const clinicCredits=[railCredits,...clinic.sourceFiles.map(s=>`- [${s.label}](${s.url}) · ${s.license} · 자료 기준 ${s.asOf || '미상'}`)].join('\n');
  const guideCredits = [
    '- 국토교통부 [건축물대장 표제부](https://www.data.go.kr/data/15044720/fileData.do)의 건물 주용도와 기타용도를 소상공인시장진흥공단 [상가(상권)정보](https://www.data.go.kr/data/15083033/fileData.do)의 주소 대표점에 연결했습니다. 건물 단위의 표기이며 개별 임차 호실은 대장을 별도로 확인합니다.',
    '- 서울특별시 [부동산중개업 정보](https://data.seoul.go.kr/dataList/OA-23037/S/1/datasetView.do) 및 지방자치단체의 [전국공인중개사사무소 표준데이터](https://www.data.go.kr/data/15107745/standard.do)에서 후보지 인근 등록 사무소의 위치와 공개 업무전화만 추출했습니다. 원천과 자료 시점은 각 사무소에 표시합니다.',
    '- 용인시 [청년우대 착한부동산 중개사무소 목록](https://www.yongin.go.kr/user/bbs/BD_selectBbs.do?q_bbsCode=1001&q_bbscttSn=20230817163739889&q_clCode=1) · 공공누리 제1유형. [용인청년포털의 최신 명단](https://youth.yongin.go.kr/web/main/youthPolicy/view?bizId=A2026021000000000000055001)과 전화번호가 일치하는 사무소의 업무 유선을 등록 위치에 연결했습니다. 수원·성남의 추가 대표전화는 화면에서 해당 사무소가 고지한 연락처와 대조일을 확인할 수 있습니다.',
    '- 첫 답사 상권·의료기관 경로 및 출입구는 © OpenStreetMap 기여자의 자료를 가공했습니다. [가공 JSON](https://github.com/is2js/buja-clone/tree/main/src/opening-guide/field-walks) · [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) · [고도 자료 Terrain Tiles / Mapzen · USGS](https://registry.opendata.aws/terrain-tiles/)',
    '- 서울신용보증재단·서울특별시 [추정매출-상권](https://data.seoul.go.kr/dataList/OA-15572/S/1/datasetView.do) · 이용허락범위 제한 없음. 상권 전체의 일반의원·한의원 업종별 분기 추정액을 연도별로 합산해 수록 분기의 월평균을 계산합니다.',
    '- 경기도·경기도시장상권진흥원 [발달·골목상권 추정 매출](https://www.data.go.kr/data/15106677/openapi.do) · 이용허락범위 제한 없음. 경기데이터드림의 상권 경계와 일반의원·한의원 업종별 분기 거래 건수 및 금액을 연결하고 수록 분기의 월평균을 원자료 단위로 계산합니다.',
    ...openingGuide.sources.map(s => `- [${s.label}](${s.url}) · ${s.license}`),
    ...directoryUpdates.map(({name,supplemental:s}) =>
      `- ${name} · ${s.checkedOn} 개별 확인. [기관명·주소](${s.facilitySourceUrl}) · [등록 날짜](${s.sourceUrl}) · [지도 위치·진료과목](${s.mapSourceUrl})`),
    ...[...seoulEvents.coverage,...ggEvents.coverage].map(s=>
      `- [${s.sourceLabel}](${s.sourceUrl}) · ${s.through} 기준. 등록된 인허가·폐업일과 좌표를 후보지 반경별로 집계했습니다. 후속 개별 확인의 출처는 해당 기관에 표시합니다.`),
    `- [국민건강보험공단 병(의)원 찾기](https://www.nhis.or.kr/nhis/healthin/retrieveMdcAdminSknsClinic.do) · ${rosterChecks.checkedOn} 확인. 지자체 등 대조 명부: ${Object.values(rosterChecks.boards).map(s=>'['+s.label+']('+s.url+')').join(' · ')}`,
    '- 서울신용보증재단·서울특별시 [길단위인구-상권](https://data.seoul.go.kr/dataList/OA-15568/S/1/datasetView.do) 및 [상권 영역](https://data.seoul.go.kr/dataList/OA-15560/F/1/datasetView.do) · 이용허락범위 제한 없음. 의료기관 위치가 속한 상권의 분기 추정치를 표시합니다.',
    '- 경기도 [시군구 행정동별 시간대별 유동인구](https://www.data.go.kr/data/15151641/fileData.do) · 공공누리 제1유형. 같은 값이 여러 동에 반복되는 지역은 원천의 한계를 표시합니다.',
    '- 서울특별시 [역별 승하차](https://data.seoul.go.kr/dataList/OA-12914/F/1/datasetView.do) · 국토교통부 [정류장별 이용량](https://www.data.go.kr/data/15071607/fileData.do) · 이용허락범위 제한 없음. 같은 기간의 관측분을 역별 일평균으로 집계했습니다.',
  ].join('\n');
  await fs.writeFile(path.join(stage,'DATA-LICENSES.md'),LICENSE_NOTICE+'\n## 서울·성남 개업 임장\n\n기관 기본정보·인구·업종 좌표·교통·시간대별 통계를 지도 비교용으로 가공했습니다. 각 자료의 기준일 및 적용 지역은 데이터 출처 카드에 표시합니다. 후보지와 현장 기록은 사용자의 기기에 저장됩니다.\n\n'+clinicCredits+'\n\n## 광교–판교 개원 후보지 분석\n\n기관 위치·업종·지역통계를 후보지별로 재집계했습니다. 항목별 기준일과 방법은 [전용 페이지](opening-guide/#sources)에서 확인할 수 있습니다.\n\n'+guideCredits+'\n');
  await fs.writeFile(path.join(stage,'.nojekyll'),'');
  const gimhaeSources = [gimhaeClinics.source,gimhaeClinics.coverage.nhis,gimhaeClinics.licensing.source,gimhaeTrade.source,gimhaeBrokers.source,
    ...Object.values(gimhaeHousing.sources),...gimhaeTransit.sources];
  await fs.appendFile(path.join(stage,'DATA-LICENSES.md'), '\n## 김해 개원 임장\n\n[가야대역·김해 생활권 가이드](gimhae-guide/#sources)의 공식 자료를 역별로 재집계했습니다.\n\n'+
    gimhaeSources.map(s=>`- [${s.label || s.name}](${s.url}) · ${s.asOf || s.checkedOn}${s.license?' · '+s.license:''}`).join('\n')+'\n');
  await fs.appendFile(path.join(stage,'DATA-LICENSES.md'), '\n## 남해군 개원 임장\n\n국토교통부·브이월드 행정구역도(공공누리 제1유형)를 단순화했고, 행정안전부 행정표준코드와 대조했습니다. 행정안전부 주민등록 인구·세대, 소상공인시장진흥공단 상권, 건강보험심사평가원·국민건강보험공단 및 지자체 인허가를 읍·면·법정리별로 집계했습니다. [표시 자료별 원문과 기준일](namhae-guide/#sources) · [경계 원천](https://www.data.go.kr/data/15059008/openapi.do) · [이용 조건](https://www.kogl.or.kr/info/licenseType1.do)\n');
  const regional=uniqueSources([...regionalSources('gimhae'),...regionalSources('namhae')]);
  await fs.appendFile(path.join(stage,'DATA-LICENSES.md'), '\n## 신분당선·수인분당선·판교대장 한의원 입지 비교\n\n[기관별 원천과 기준일](clinic-location-study/#sources) · [조사 범위와 방법](https://github.com/is2js/buja-clone/blob/main/docs/clinic-location-study.md). 기관 주변 지표와 공개 상권·업종 통계를 사용하며, 사용자가 입력한 임차료·매출은 브라우저에 저장합니다.\n');
  await fs.appendFile(path.join(stage,'DATA-LICENSES.md'),'\n## 우선 개원 지역 분석\n\n[후보별 출처](opening-priority/#sources) · [비교 방식](https://github.com/is2js/buja-clone/blob/main/docs/opening-priority.md). 차량 도로망은 © OpenStreetMap contributors (ODbL 1.0), FOSSGIS OSRM. 시나리오 입력은 이 탭의 메모리에서만 사용합니다.\n');
  await fs.appendFile(path.join(stage,'DATA-LICENSES.md'),'\n## 김해·남해 기관 카드와 현장 지도\n\n'+
    regional.map(s=>'- ['+s.label+']('+s.url+') · '+s.asOf).join('\n')+
    '\n\n© OpenStreetMap 기여자. [경로 가공 데이터](https://github.com/is2js/buja-clone/blob/main/src/regional-guide/walks.json) · [대체 배경 도로 데이터](https://github.com/is2js/buja-clone/tree/main/src/gimhae-guide/road-backdrop) · [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) · [재생성 절차](https://github.com/is2js/buja-clone/blob/main/docs/regional-field-guide.md)\n');
  // Preserve an old verified artifact as a reversible sibling before replacing it.
  // Windows may keep a complete directory locked; use the complete unique
  // candidate in that case, never merge it into an old or unreviewed directory.
  let previousDir=null, actualOutput=stage, canPromote=true;
  if (await exists(outputDir)) {
    previousDir=await fs.mkdtemp(path.join(work,'pages-previous-'));
    try {await renameArtifact(outputDir,path.join(previousDir,'pages-dist'));}
    catch(error) {if(!['EPERM','EBUSY','EACCES'].includes(error.code))throw error;previousDir=null;canPromote=false;}
  }
  if (canPromote) {
    try {await renameArtifact(stage,outputDir);actualOutput=outputDir;}
    catch(error) {
      if (!['EPERM','EBUSY','EACCES'].includes(error.code)) {
        if(previousDir && !await exists(outputDir)) await renameArtifact(path.join(previousDir,'pages-dist'),outputDir);
        throw error;
      }
    }
  }
  const relativeOutput=path.relative(projectRoot,actualOutput).split(path.sep).join('/');
  await fs.writeFile(path.join(work,'pages-output.json'),JSON.stringify({outputDir:relativeOutput,profile:PUBLIC_PROFILE},null,2)+'\n');
  if (githubOutput) await fs.appendFile(githubOutput,`pages_dir=${relativeOutput}\n`);
  return {outputDir:actualOutput,requestedOutputDir:outputDir,relativeOutput,profile:PUBLIC_PROFILE,transactionsWithheld:true,previousDir};
}

if (process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  preparePages({githubOutput:process.env.GITHUB_OUTPUT}).then(result=>console.log(JSON.stringify(result))).catch(error=>{console.error(error.message);process.exitCode=1;});
}
