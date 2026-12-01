// Select clinic source records and publish only the files referenced by the current snapshot.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const official = id => 'https://www.data.go.kr/data/'+id;
const coreSources = {
  facilities:official('15051059/fileData.do'), shops:official('15083033/fileData.do'),
  populationLegal:official('15099158/fileData.do'), populationAdmin:official('15097972/fileData.do'),
};
const contextSources = {
  bus:official('15067528/fileData.do'), metro:official('15013205/standard.do'), parking:official('15012896/standard.do'),
  seoulFlow:'https://data.seoul.go.kr/dataList/OA-22178/S/1/datasetView.do',
  gyeonggiFlow:official('15151641/fileData.do'), licensing:official('15154874/openapi.do'),
};
const parkingUrl = 'https://data.seoul.go.kr/dataList/OA-13122/S/1/datasetView.do';
const gyeonggiParkingUrl = 'https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=JHB0Z0DW2XWE342WQLR312739290&infSeq=1';
const licensingSources = {
  seoul:'https://data.seoul.go.kr/dataList/OA-16480/S/1/datasetView.do',
  seoulHospital:'https://data.seoul.go.kr/dataList/OA-16479/S/1/datasetView.do',
  seongnam:'https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=CD7VWRMULOS3BCNVZ89H28804964&infSeq=1',
};
// Public source approval is tied to the reviewed provider, including its URL.
// A local metadata flag alone cannot introduce a new permitted source.
const approvedContext = new Set(['bus','metro','seoulFlow','gyeonggiFlow']);
const facilityKinds = ['koreanClinic','koreanHospital','clinic','hospital','pharmacy'];
const reserved = new Set(['__proto__','constructor','prototype']);
const own = (obj,key)=>Object.hasOwn(obj,key);
const object = v=>v && typeof v==='object' && !Array.isArray(v);
const integer = n=>Number.isInteger(n) && n>=0;
const assert = (value,label)=>{if(!value)throw new Error('개업 임장 공개 자료 확인 실패: '+label);};
function fields(obj,names,label) {
  assert(object(obj) && Object.keys(obj).every(k=>names.includes(k) && !reserved.has(k)),label);
}
const coord = p=>Array.isArray(p) && p.length===2 && p.every(Number.isFinite) && p[0]>=124 && p[0]<=132 && p[1]>=32 && p[1]<=39;
const box = b=>Array.isArray(b) && b.length===4 && b.every(Number.isFinite) && b[0]<b[2] && b[1]<b[3];
const textValue = v=>typeof v==='string';
const stringArray = a=>Array.isArray(a) && a.every(textValue);
const metaFields = ['status','asOf','label','url','publicAllowed','license','note','coverage','count','omittedInvalidInInput'];
function checkSource(key,value,urls,alternateUrl) {
  fields(value,metaFields,'출처 '+key);
  assert(own(urls,key) && (value.url===urls[key] || (alternateUrl && value.url===alternateUrl)) &&
    typeof value.publicAllowed==='boolean' && textValue(value.label) && textValue(value.license),'출처·이용조건 '+key);
}

function coreEntries(manifest) {
  fields(manifest,['version','status','sources','coverageBounds','regionsFile','unlocatedFile','unlocatedCount','shopCategories','shards','shopShards','diagnostics'],'core/index.json');
  assert(manifest.version===1 && manifest.status==='available' && Array.isArray(manifest.coverageBounds) && manifest.coverageBounds.every(box),'범위');
  fields(manifest.sources,Object.keys(coreSources),'core 출처 목록');
  for(const [key,url] of Object.entries(coreSources)){
    const source=manifest.sources[key]; checkSource(key,source,coreSources);
    assert(source.url===url && source.publicAllowed===true && source.asOf && ['available','ready','partial'].includes(source.status),'공개 미승인 '+key);
  }
  const ver=/^(v-[a-f\d]{14})\/regions\.json$/.exec(manifest.regionsFile)?.[1];
  assert(ver && manifest.unlocatedFile===ver+'/unlocated.json','버전 경로');
  assert(integer(manifest.unlocatedCount) && stringArray(manifest.shopCategories),'집계 필드');
  const entries=[{file:manifest.regionsFile,kind:'regions'},{file:manifest.unlocatedFile,kind:'unlocated',count:manifest.unlocatedCount}];
  for(const [key,kind] of [['shards','facilities'],['shopShards','shops']]){
    assert(Array.isArray(manifest[key]),key);
    for(const shard of manifest[key]) {
      fields(shard,['file','bounds','count'],key);
      assert(shard.file.startsWith(ver+'/'+kind+'/') && /^\d+-\d+\.json$/.test(shard.file.slice((ver+'/'+kind+'/').length)) && integer(shard.count) && box(shard.bounds),key+' 파일·범위');
      entries.push({file:shard.file,kind,count:shard.count});
    }
  }
  assert(new Set(entries.map(e=>e.file)).size===entries.length,'중복 파일');
  function numericTree(v) {
    return integer(v) || (object(v) && Object.entries(v).every(([k,n])=>/^[a-zA-Z]+$/.test(k) && !reserved.has(k) && numericTree(n)));
  }
  assert(numericTree(manifest.diagnostics),'출처 진단에는 집계 숫자만 허용');
  return {ver,entries};
}

function checkCoreFile(data,entry,manifest) {
  if(entry.kind==='regions'){
    assert(object(data),'동 통계');
    for(const [key,v] of Object.entries(data)){
      assert(/^(dong|legal):\d{10}$/.test(key),'동 코드');
      fields(v,['population','facilities','unlocated'],'동 통계 필드');
      fields(v.facilities,facilityKinds,'동 기관 수');
      assert(Object.values(v.facilities).every(integer) && integer(v.unlocated),'기관 집계');
      if(v.population!=null){fields(v.population,['total','age65Plus'],'주민등록 인구');assert(integer(v.population.total) && integer(v.population.age65Plus),'인구 집계');}
    }
    return;
  }
  assert(Array.isArray(data) && data.length===entry.count,entry.file+' 행 수');
  if(entry.kind==='shops'){
    assert(data.every(row=>Array.isArray(row) && row.length===3 && coord(row.slice(0,2)) && integer(row[2]) && row[2]<manifest.shopCategories.length),'상권 좌표·분류');
    return;
  }
  for(const v of data){
    fields(v,['id','name','kind','typeLabel','openedOn','coordinate','address','departments','legalCode','adminCode'],'의료기관 공개 필드');
    if(v.openedOn != null){
      const date = new Date(v.openedOn + 'T00:00:00Z');
      assert(typeof v.openedOn === 'string' && Number.isFinite(date.getTime()) &&
        date.toISOString().slice(0,10) === v.openedOn && v.openedOn <= manifest.sources.facilities.asOf,'심평원 등록 개설일');
    }
    assert(/^[a-f\d]{20}$/.test(v.id) && textValue(v.name) && textValue(v.address) && textValue(v.typeLabel) && facilityKinds.includes(v.kind) &&
      !['치과의원','치과병원'].includes(v.typeLabel) && stringArray(v.departments) &&
      [v.legalCode,v.adminCode].every(code=>code==null || /^\d{10}$/.test(code)) &&
      (entry.kind==='unlocated' ? v.coordinate===null : coord(v.coordinate)),'의료기관 기본정보');
  }
}

function checkedParking(value) {
  fields(value,['source','points'],'공개 주차장 원천');
  checkSource('parking',value.source,{parking:parkingUrl});
  assert(value.source.publicAllowed===true && value.source.asOf && Array.isArray(value.points),'공개 주차장 이용조건');
  const ids=new Set();
  let hasGyeonggi=false;
  for(const point of value.points){
    fields(point,['id','kind','name','coordinate','asOf','spaces','fee','hours'],'공영 주차장 필드');
    assert(point.kind==='parking' && typeof point.id==='string' && /^parking:(seoul|gg):.+/.test(point.id) && !ids.has(point.id) &&
      textValue(point.name) && point.name.trim() && coord(point.coordinate) &&
      textValue(point.asOf) && (!own(point,'spaces') || integer(point.spaces)) &&
      (!own(point,'fee') || textValue(point.fee)) && (!own(point,'hours') || textValue(point.hours)),'공영 주차장 지점');
    if(point.id.startsWith('parking:gg:'))hasGyeonggi=true;
    ids.add(point.id);
  }
  if(hasGyeonggi)assert(value.source.note?.includes(gyeonggiParkingUrl),'경기 주차장 출처 표기');
  assert(value.source.count==null || value.source.count===ids.size,'공영 주차장 지점 수');
  return value;
}

function parkingFromContext(data){
  return data?.sources?.parking?.url===parkingUrl && data.sources.parking.publicAllowed
    ? checkedParking({source:data.sources.parking,points:data.points.filter(p=>p.kind==='parking')}) : null;
}

export function publicClinicContext(data,parking=null) {
  fields(data,['version','sources','points','flowByAdmin'],'context.json');
  assert(data.version===1 && Array.isArray(data.points) && object(data.flowByAdmin),'교통·유동 형식');
  fields(data.sources,Object.keys(contextSources),'교통·유동 원천 목록');
  const sources={},published=new Set();
  if(parking)checkedParking(parking);
  for(const [key,localSource] of Object.entries(data.sources)){
    checkSource(key,localSource,contextSources,key==='parking'?parkingUrl:null);
    const s=key==='parking' && parking ? parking.source : localSource;
    if((approvedContext.has(key) || (key==='parking' && s.url===parkingUrl)) && s.publicAllowed===true) {sources[key]=s; published.add(key);}
    else sources[key]={label:s.label,url:s.url,license:s.license,publicAllowed:false,asOf:null,status:'unavailable',
      note:key==='licensing' ? '전국 인허가 API 미연결 · 서울·성남 구별 인허가·폐업 집계는 동네 요약에서 제공합니다.' : '공개판 제공 범위에 포함되지 않습니다.'};
  }
  assert(!parking || sources.parking,'주차장 출처 누락');
  const points=data.points.filter(p=>published.has(p.kind) && (!parking || p.kind!=='parking'));
  if(parking)points.push(...parking.points);
  else if(published.has('parking'))parkingFromContext(data);
  for(const p of points){
    fields(p,['id','kind','coordinate','asOf','name',...(p.kind==='metro'?['line']:p.kind==='parking'?['spaces','fee','hours']:[])],'교통 지점 공개 필드');
    assert(['bus','metro','parking'].includes(p.kind) && textValue(p.id) && textValue(p.name) && coord(p.coordinate),'교통 지점');
  }
  const flowByAdmin={};
  for(const [code,v] of Object.entries(data.flowByAdmin)){
    if(!published.has(v.source))continue;
    assert(/^\d{10}$/.test(code) && ['seoulFlow','gyeonggiFlow'].includes(v.source),'유동인구 코드');
    fields(v,['source','period','unit','bands'],'유동인구 공개 필드');
    assert(textValue(v.period) && textValue(v.unit) && Array.isArray(v.bands),'유동인구 집계');
    for(const b of v.bands){fields(b,['label','value'],'시간대별 유동');assert(textValue(b.label) && Number.isFinite(b.value),'시간대별 값');}
    flowByAdmin[code]=v;
  }
  return {version:1,sources,points,flowByAdmin};
}

function checkLicensing(data){
  fields(data,['version','sources','districts'],'의원 인허가 집계');
  assert(data.version===2 && object(data.districts),'인허가 버전');
  fields(data.sources,Object.keys(licensingSources),'의원 인허가 출처');
  for(const key of Object.keys(licensingSources)){
    const s=data.sources[key];
    checkSource(key,s,licensingSources);
    assert(s.publicAllowed===true && textValue(s.asOf) && s.asOf.length,'인허가 출처 공개 승인');
  }
  for(const [code,district] of Object.entries(data.districts)){
    fields(district,['source','years'],'인허가 지역');
    const provider=/^11\d{3}$/.test(code) ? 'seoul' : ['41131','41133','41135'].includes(code) ? 'seongnam' : null;
    assert(provider && district.source===provider && object(district.years),'인허가 관할 코드');
    for(const [year,counts] of Object.entries(district.years)){
      assert(/^20\d{2}$/.test(year),'인허가 연도');
      const kinds=provider==='seoul' ? ['clinic','koreanClinic','hospital','koreanHospital'] : ['clinic','koreanClinic'];
      fields(counts,kinds,'인허가 종별');
      assert(kinds.every(kind=>own(counts,kind)),'인허가 종별 누락');
      for(const count of Object.values(counts)){
        fields(count,['licensed','closed'],'인허가 변동');
        assert(integer(count.licensed) && integer(count.closed),'인허가 건수');
      }
    }
  }
}

async function read(file,base){
  assert(await fs.realpath(file)===path.join(await fs.realpath(base),path.relative(base,file)),'심볼릭 링크 '+path.basename(file));
  return JSON.parse(await fs.readFile(file,'utf8'));
}
async function optionalRead(file,base){
  try{return await read(file,base);}catch(error){if(error.code==='ENOENT')return null;throw error;}
}
async function save(file,data){await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,JSON.stringify(data)+'\n');}
async function listFiles(dir,prefix=''){
  const files=[];
  for(const e of await fs.readdir(dir,{withFileTypes:true})){
    const rel=prefix+e.name;
    if(e.isDirectory())files.push(...await listFiles(path.join(dir,e.name),rel+'/'));
    else {assert(e.isFile(),'배포 파일 형식');files.push(rel);}
  }
  return files;
}

// Called by the Pages preparer and independently by its final artifact audit.
export async function clinicPages(input,output,{audit=false,source=false}={}){
  const from=path.join(input,'data/clinic'), to=path.join(output,'data/clinic');
  const manifest=await read(path.join(from,'core/index.json'),input);
  const {ver,entries}=coreEntries(manifest);
  const licensing=await read(path.join(from,'licensing.json'),input);
  checkLicensing(licensing);
  const localContext=audit ? await read(path.join(from,'context.json'),input) : await optionalRead(path.join(from,'context.json'),input);
  const curated=audit ? null : await optionalRead(path.join(from,'context-public.json'),input);
  assert(localContext || curated,'교통·유동 스냅샷');
  const project=path.dirname(input);
  const parking=source ? await optionalRead(path.join(project,'work/clinic-context-input/parking-public.json'),project) : null;
  const context=publicClinicContext(localContext ?? curated, parking ?? (localContext && parkingFromContext(curated)));
  let cursor=0;
  await Promise.all(Array.from({length:8},async()=>{
    while(cursor<entries.length){
      const entry=entries[cursor++], name=path.join(from,'core',entry.file), data=await read(name,input);
      checkCoreFile(data,entry,manifest);
      if(!audit && !source)await save(path.join(to,'core',entry.file),data);
    }
  }));
  if(audit){
    assert(JSON.stringify(localContext)===JSON.stringify(context),'공개 미승인 교통·유동 자료');
    const expected=new Set(['context.json','licensing.json','core/index.json',...entries.map(e=>'core/'+e.file)]);
    const actual=await listFiles(from);
    assert(expected.size===actual.length && actual.every(f=>expected.has(f)),'임장 배포 폴더의 허용 목록 밖 파일');
  }else if(source){
    await save(path.join(to,'context-public.json'),context);
    const allowed=['*','!.gitignore','!index.json','!/'+ver+'/','!/'+ver+'/facilities/','!/'+ver+'/shops/',...entries.map(e=>'!/'+e.file)];
    await fs.writeFile(path.join(to,'core/.gitignore'),allowed.join('\n')+'\n');
  }else{
    await save(path.join(to,'core/index.json'),manifest);
    await save(path.join(to,'context.json'),context);
    await save(path.join(to,'licensing.json'),licensing);
  }
  const sourceFiles=[...Object.values(manifest.sources),...Object.values(context.sources).filter(s=>s.publicAllowed),...Object.values(licensing.sources)];
  const ggDates=context.points.filter(p=>p.id.startsWith('parking:gg:')).map(p=>p.asOf).sort();
  if(ggDates.length)sourceFiles.push({label:'경기도 주차장 정보 현황(제공표준) · 성남시 공영',url:gyeonggiParkingUrl,
    license:'상업적 이용 및 콘텐츠 변경 허용',asOf:ggDates[0]===ggDates.at(-1)?ggDates[0]:ggDates[0]+' ~ '+ggDates.at(-1)});
  return {sourceFiles,version:ver,shards:entries.length-2};
}

if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url) && process.argv.includes('--source')){
  const dir=path.join(root,'public');
  clinicPages(dir,dir,{source:true}).then(r=>console.log('공개 소스 후보 준비 완료',r.version,r.shards)).catch(e=>{console.error(e.message);process.exitCode=1;});
}
