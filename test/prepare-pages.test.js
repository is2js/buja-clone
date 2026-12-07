import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {preparePages,PUBLIC_PROFILE} from '../scripts/prepare-pages.mjs';
import {clinicPages} from '../scripts/clinic-pages.mjs';

const version='v-0123456789abcd';
const meta=(id)=>({publicAllowed:true,url:'https://www.data.go.kr/data/'+id+'/fileData.do',label:id,license:'이용허락범위 제한 없음',status:'available',asOf:'2026-09-30'});
const clinicIndex={version:1,status:'available',sources:{
  facilities:meta('15051059'),shops:meta('15083033'),populationLegal:meta('15099158'),populationAdmin:meta('15097972')},
  coverageBounds:[[127,37.4,127.2,37.6]],regionsFile:version+'/regions.json',unlocatedFile:version+'/unlocated.json',
  unlocatedCount:0,shopCategories:['음식'],shards:[],shopShards:[{file:version+'/shops/6350-1875.json',count:1,bounds:[127,37.5,127.02,37.52]}],diagnostics:{}};
const clinicContext={version:1,sources:{bus:meta('15067528'),parking:{...meta('15012896'),url:'https://www.data.go.kr/data/15012896/standard.do',publicAllowed:false}},
  points:[{id:'bus:stop',kind:'bus',name:'공개 정류장',coordinate:[127.01,37.51]},{id:'private',name:'LOCAL_RECORD',kind:'parking'}],flowByAdmin:{}};
const licensing={version:2,sources:{
  seoul:{...meta('seoul'),url:'https://data.seoul.go.kr/dataList/OA-16480/S/1/datasetView.do'},
  seoulHospital:{...meta('seoulHospital'),url:'https://data.seoul.go.kr/dataList/OA-16479/S/1/datasetView.do'},
  seongnam:{...meta('seongnam'),url:'https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=CD7VWRMULOS3BCNVZ89H28804964&infSeq=1'}},
  districts:{'41135':{source:'seongnam',years:{'2025':{clinic:{licensed:5,closed:2},koreanClinic:{licensed:3,closed:1}}}}}};

async function fixture(t) {
  const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'buja-pages-test-')));
  t.after(async()=>{
    const actual=await fs.realpath(root);
    assert.equal(actual,path.resolve(root));
    assert.ok(path.basename(actual).startsWith('buja-pages-test-'));
    assert.equal(path.dirname(actual),await fs.realpath(os.tmpdir()));
    await fs.rm(actual,{recursive:true,force:true});
  });
  const files={
    'index.html':'<html>public application</html>',
    'assets/app.js':'console.log("public");',
    'data/geo.json':'{}','data/legal.json':'{}','data/gtx-public.json':'{}','data/gtx-coordinates.json':'{}','data/clinic-metro.json':'{}','data/sample-3d.json':'{}',
    'opening-guide/index.html':'<main>개원 후보지 분석</main>',
    'gimhae-guide/index.html':'<main>김해 개원 후보지</main>',
    'namhae-guide/index.html':'<main>남해군청 개원 후보지</main>',
    'clinic-location-study/index.html':'<main>한의원 입지 비교</main>',
    'opening-priority/index.html':'<main>우선 개원 지역 분석</main>',
    'opening-guide/help/index.html':'<main>처음 사용하는 분을 위한 임장 가이드</main>',
    'data/SOURCES.md':'Independent source notices','data/real/businesses.json':'{"businessesByRegion":{}}',
    'data/buildings/manifest.json':'{"source":{"license":"ODbL-1.0"}}',
    'data/walking/seoul-hanam.json':'{"source":{"license":"ODbL-1.0"}}',
    'data/real/apartments/index.json':'{}',
    'data/real/transactions.json':'{"byRegion":{"legal:123":{"price":987654321}}}',
    'data/real/transactions-other.json':'{"byRegion":{"legal:456":{"price":123456789}}}',
    'data/demo.json':'{"price":333333333}',
    '.env.local':'PRIVATE_VALUE_MUST_NOT_PUBLISH',
    'data/clinic/core/index.json':JSON.stringify(clinicIndex),
    ['data/clinic/core/'+clinicIndex.regionsFile]:'{}',
    ['data/clinic/core/'+clinicIndex.unlocatedFile]:'[]',
    ['data/clinic/core/'+clinicIndex.shopShards[0].file]:'[[127.01,37.51,0]]',
    'data/clinic/context.json':JSON.stringify(clinicContext),
    'data/clinic/licensing.json':JSON.stringify(licensing),
    'data/clinic/개업임장-후보지.json':'{"candidates":[{"memo":"private"}]}',
    'data/clinic/core/v-ffffffffffffff/regions.json':'{"draft":true}',
  };
  for (const [name,body]of Object.entries(files)) {const file=path.join(root,'dist',name);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,body);}
  await fs.mkdir(path.join(root,'scripts'));
  for(const name of ['build-osm-buildings.py','build-walking-graph.py','building_publish.py'])await fs.writeFile(path.join(root,'scripts',name),'# published OSM transformation\n');
  return root;
}

test('hashed road assets must match the reviewed regional source byte for byte',async t=>{
  const root=await fixture(t);
  const asset='assets/namhae-abc12345.json';
  const file=path.join(root,'dist',asset);
  const source=new URL('../src/gimhae-guide/road-backdrop/namhae.json',import.meta.url);
  await fs.copyFile(source,file);
  const {outputDir}=await preparePages({projectRoot:root});
  assert.deepEqual(await fs.readFile(path.join(outputDir,asset)),await fs.readFile(source));
  await fs.writeFile(file,'{}');
  await assert.rejects(preparePages({projectRoot:root}),/공개 도로 원본/);
});

test('public artifact withholds local transactions and excludes unknown/private files',async t=>{
  const root=await fixture(t),result=await preparePages({projectRoot:root}),out=result.outputDir;
  for(const name of ['transactions.json','transactions-other.json']) {
    const value=JSON.parse(await fs.readFile(path.join(out,'data/real',name),'utf8'));
    assert.equal(value.status,'withheld');assert.equal(value.publicProfile,PUBLIC_PROFILE);assert.equal(value.asOf,null);assert.deepEqual(value.byRegion,{});assert.deepEqual(value.months,[]);
  }
  assert.match(await fs.readFile(path.join(root,'dist/data/real/transactions.json'),'utf8'),/987654321/);
  assert.match(await fs.readFile(path.join(out,'opening-guide/index.html'),'utf8'),/개원 후보지 분석/);
  assert.match(await fs.readFile(path.join(out,'gimhae-guide/index.html'),'utf8'),/김해 개원 후보지/);
  assert.match(await fs.readFile(path.join(out,'namhae-guide/index.html'),'utf8'),/남해군청 개원 후보지/);
  assert.match(await fs.readFile(path.join(out,'clinic-location-study/index.html'),'utf8'),/한의원 입지 비교/);
  assert.match(await fs.readFile(path.join(out,'opening-priority/index.html'),'utf8'),/우선 개원 지역 분석/);
  assert.match(await fs.readFile(path.join(out,'opening-guide/help/index.html'),'utf8'),/임장 가이드/);
  await assert.rejects(fs.access(path.join(out,'.env.local')));
  await assert.rejects(fs.access(path.join(out,'data/demo.json')));
  assert.match(await fs.readFile(path.join(out,'DATA-LICENSES.md'),'utf8'),/opendatacommons\.org\/licenses\/odbl\/1-0/);
  assert.match(await fs.readFile(path.join(out,'DATA-LICENSES.md'),'utf8'),/15099159/);
  assert.equal(JSON.parse(await fs.readFile(path.join(out,'release-profile.json'),'utf8')).transactionsWithheld,true);
  const pointer=JSON.parse(await fs.readFile(path.join(root,'work/pages-output.json'),'utf8'));
  assert.equal(path.resolve(root,pointer.outputDir),out);assert.equal(pointer.profile,PUBLIC_PROFILE);
  const clinic=await clinicPages(out,out,{audit:true});
  assert.equal(clinic.version,version);
  const context=JSON.parse(await fs.readFile(path.join(out,'data/clinic/context.json'),'utf8'));
  assert.equal(context.sources.parking.status,'unavailable');
  assert.deepEqual(context.points.map(p=>p.id),['bus:stop']);
  await assert.rejects(fs.access(path.join(out,'data/clinic/개업임장-후보지.json')));
  await assert.rejects(fs.access(path.join(out,'data/clinic/core/v-ffffffffffffff/regions.json')));
});

test('clinic release accepts a registered opening date and rejects impossible or post-snapshot dates',async t=>{
  const root=await fixture(t);
  const dir=path.join(root,'dist/data/clinic/core');
  const record={id:'0123456789abcdef0123',name:'예시의원',address:'',kind:'clinic',typeLabel:'의원',
    coordinate:null,departments:[],legalCode:null,adminCode:null};
  const save=openedOn=>fs.writeFile(path.join(dir,clinicIndex.unlocatedFile),JSON.stringify([{...record,openedOn}]));
  await fs.writeFile(path.join(dir,'index.json'),JSON.stringify({...clinicIndex,unlocatedCount:1}));
  await save('2026-03-18');
  const {outputDir}=await preparePages({projectRoot:root});
  const published=JSON.parse(await fs.readFile(path.join(outputDir,'data/clinic/core',clinicIndex.unlocatedFile),'utf8'));
  assert.equal(published[0].openedOn,'2026-03-18');
  for (const date of ['2026-02-30','2026-10-01']) {
    await save(date);
    await assert.rejects(preparePages({projectRoot:root}),/심평원 등록 개설일/);
  }
});

test('public clinic release rejects a dental hospital formerly pooled with medical hospitals',async t=>{
  const root=await fixture(t);
  const core=path.join(root,'dist/data/clinic/core');
  const record={id:'0123456789abcdef0123',name:'검증용 기관',address:'',kind:'hospital',typeLabel:'치과병원',
    coordinate:null,departments:[],legalCode:null,adminCode:null};
  await fs.writeFile(path.join(core,clinicIndex.unlocatedFile),JSON.stringify([record]));
  await fs.writeFile(path.join(core,'index.json'),JSON.stringify({...clinicIndex,unlocatedCount:1}));
  await assert.rejects(preparePages({projectRoot:root}),/의료기관 기본정보/);
});

test('clinic source export supports a public-only checkout and excludes local fields and prior versions',async t=>{
  const root=await fixture(t),dist=path.join(root,'dist'),base=path.join(dist,'data/clinic');
  await clinicPages(dist,dist,{source:true});
  assert.doesNotMatch(await fs.readFile(path.join(base,'context-public.json'),'utf8'),/LOCAL_RECORD/);
  const allow=await fs.readFile(path.join(base,'core/.gitignore'),'utf8');
  assert.match(allow,/!\/v-0123456789abcd\/shops\/6350-1875\.json/);assert.doesNotMatch(allow,/ffffffff/);
  await fs.unlink(path.join(base,'context.json'));
  const result=await preparePages({projectRoot:root});
  assert.equal((await clinicPages(result.outputDir,result.outputDir,{audit:true})).shards,1);
  const bad={...clinicIndex,sources:{...clinicIndex.sources,facilities:{...clinicIndex.sources.facilities,publicAllowed:false}}};
  await fs.writeFile(path.join(base,'core/index.json'),JSON.stringify(bad));
  await assert.rejects(preparePages({projectRoot:root}),/공개 미승인/);
});

test('clinic release rejects manifest redirection and unknown fields in permitted shards',async t=>{
  const root=await fixture(t),base=path.join(root,'dist/data/clinic/core'),index=path.join(base,'index.json');
  await fs.writeFile(index,JSON.stringify({...clinicIndex,unlocatedFile:'../../.env.local'}));
  await assert.rejects(preparePages({projectRoot:root}),/버전 경로/);
  await fs.writeFile(index,JSON.stringify(clinicIndex));
  await fs.writeFile(path.join(base,clinicIndex.shopShards[0].file),JSON.stringify([[127.01,37.51,0,{memo:'private'}]]));
  await assert.rejects(preparePages({projectRoot:root}),/상권 좌표/);
});

test('public parking uses the separately reviewed input in local and public-only builds',async t=>{
  const root=await fixture(t), dist=path.join(root,'dist'), base=path.join(dist,'data/clinic');
  const input=path.join(root,'work/clinic-context-input/parking-public.json');
  const ggUrl='https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=JHB0Z0DW2XWE342WQLR312739290&infSeq=1';
  const point={id:'parking:seoul:site42',kind:'parking',name:'공영주차장',coordinate:[127.01,37.51],asOf:'2026-10-31',spaces:12};
  const gg={...point,id:'parking:gg:site29',name:'성남시 주차장',coordinate:[127.12,37.43]};
  const approved={source:{...meta('parking'),url:'https://data.seoul.go.kr/dataList/OA-13122/S/1/datasetView.do',note:ggUrl,count:2},points:[point,gg]};
  await fs.mkdir(path.dirname(input),{recursive:true}); await fs.writeFile(input,JSON.stringify(approved));
  const local=structuredClone(clinicContext);local.sources.parking.publicAllowed=true;
  await fs.writeFile(path.join(base,'context.json'),JSON.stringify(local));
  await clinicPages(dist,dist,{source:true});
  const projected=JSON.parse(await fs.readFile(path.join(base,'context-public.json'),'utf8'));
  assert.deepEqual(projected.points.map(p=>p.id),['bus:stop',point.id,gg.id]);
  assert.equal(projected.sources.parking.url,approved.source.url);
  await fs.unlink(input);
  for(const publicOnly of [false,true]){
    if(publicOnly)await fs.unlink(path.join(base,'context.json'));
    const {outputDir}=await preparePages({projectRoot:root});
    const result=JSON.parse(await fs.readFile(path.join(outputDir,'data/clinic/context.json'),'utf8'));
    assert.deepEqual(result,projected);
    const credits=await fs.readFile(path.join(outputDir,'DATA-LICENSES.md'),'utf8');
    assert.ok(credits.includes(approved.source.url) && credits.includes(ggUrl));
    await clinicPages(outputDir,outputDir,{audit:true});
  }
  for(const bad of [
    {...approved,source:{...approved.source,publicAllowed:false}},
    {...approved,source:{...approved.source,url:local.sources.parking.url}},
    {...approved,source:{...approved.source,note:'missing second provider'}},
    {...approved,points:[{...point,id:'parking:local:42'}]},
    {...approved,points:[{...point,memo:'private'}]},
  ]){
    await fs.writeFile(input,JSON.stringify(bad));
    await assert.rejects(clinicPages(dist,dist,{source:true}),/개업 임장 공개 자료 확인 실패/);
  }
});

test('clinic licensing publishes district-year counts with both attributions and rejects facility-level records',async t=>{
  const root=await fixture(t),{outputDir}=await preparePages({projectRoot:root});
  const file='data/clinic/licensing.json', contents=JSON.parse(await fs.readFile(path.join(outputDir,file),'utf8'));
  assert.deepEqual(contents,licensing);
  const credits=await fs.readFile(path.join(outputDir,'DATA-LICENSES.md'),'utf8');
  assert.ok(Object.values(licensing.sources).every(s=>credits.includes(s.url)));
  for(const district of [
    {source:'seongnam',years:{'2025':{koreanClinic:{licensed:2,closed:1,address:'private'}}}},
    {source:'seoul',years:{}},
  ]){
    await fs.writeFile(path.join(root,'dist',file),JSON.stringify({...licensing,districts:{'41135':district}}));
    await assert.rejects(preparePages({projectRoot:root}),/인허가/);
  }
});

test('unreviewed output and arbitrary output paths are preserved and rejected',async t=>{
  const root=await fixture(t),out=path.join(root,'work/pages-dist');
  await fs.mkdir(out,{recursive:true});await fs.writeFile(path.join(out,'user-file.txt'),'keep');
  await assert.rejects(preparePages({projectRoot:root}),/보존/);
  assert.equal(await fs.readFile(path.join(out,'user-file.txt'),'utf8'),'keep');
  await assert.rejects(preparePages({projectRoot:root,outputDir:root}),/제한/);
});

test('known artifacts are replaced reversibly and stray metrics fail before replacement',async t=>{
  const root=await fixture(t),first=await preparePages({projectRoot:root});
  await fs.writeFile(path.join(first.outputDir,'keep-evidence.txt'),'previous version');
  const second=await preparePages({projectRoot:root});
  assert.equal(await fs.readFile(path.join(second.previousDir,'pages-dist/keep-evidence.txt'),'utf8'),'previous version');
  await fs.writeFile(path.join(root,'dist/data/legal.json'),'{"regions":[{"price":123}]}');
  await assert.rejects(preparePages({projectRoot:root}),/실거래 지표/);
  assert.equal(JSON.parse(await fs.readFile(path.join(second.outputDir,'release-profile.json'),'utf8')).profile,PUBLIC_PROFILE);
});
