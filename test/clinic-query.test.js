import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compareAt, countLabel, districtAt, nearbyRows, quality, regionKey} from '../src/clinic-data.js';

const read = async file => JSON.parse(await readFile(new URL('../public/data/'+file, import.meta.url),'utf8'));

test('pilot district and the two neighborhood keys agree with real Gumi/Dongwon geography', async () => {
  const geo=await read('geo.json');
  assert.equal(districtAt([127.116,37.348],geo),'41135');
  assert.equal(districtAt([126.978,37.5665],geo).slice(0,2),'11');
  assert.equal(districtAt([129.0756,35.1796],geo),'');
  assert.equal(districtAt([NaN,37.348],geo),'');
  const index=await read('clinic/core/index.json');
  const rows=await read('clinic/core/'+index.regionsFile);
  const gumi=rows[regionKey({kind:'legal',code:'legal:4113511400'})];
  const gumiOne=rows[regionKey({kind:'dong',code:'4113566500'})];
  const dongwon=rows['legal:4113511300'];
  assert.ok(gumi && gumiOne && dongwon);
  assert.notEqual(gumi,gumiOne);
  if(index.sources.populationLegal.asOf==='2026-10-31') {
    assert.equal(gumi.population.total,43295);
    assert.equal(dongwon.population.age65Plus,210);
  }
  if(index.sources.facilities.asOf==='2026-09-30') {
    assert.equal(gumi.facilities.koreanClinic,24);
    assert.equal(gumiOne.facilities.koreanClinic,14);
    assert.equal(dongwon.facilities.koreanClinic || 0,0);
  }
});

test('candidate radius spans neighboring tiles, includes co-located institutions and excludes missing points', async t => {
  const base=[127.0199,37.4];
  const located=(id,lon,kind,legalCode)=>({id,name:id,coordinate:[lon,base[1]],kind,legalCode});
  const left=located('한의원 A',base[0],'koreanClinic','A');
  const same=located('약국 B',base[0],'pharmacy','A');
  const near=located('한의원 C',127.0201,'koreanClinic','B');
  const mid=located('의원 D',127.0245,'clinic','B');
  const far=located('한방병원 E',127.0295,'koreanHospital','B');
  const dental=located('치과의원',base[0],'dentalClinic','A');
  const dentalHospital={...located('치과병원',base[0],'hospital','A'),typeLabel:'치과병원'};
  const publicCenter=located('보건소',base[0],'other','A');
  const outside=located('병원 F',127.04,'hospital','B');
  const missing={id:'주소만 있음',kind:'clinic',name:'좌표 없음',coordinate:null};
  const fixtures={
    'fac-a':[left,same,missing,dental,dentalHospital,publicCenter], 'fac-b':[near,mid,far,outside],
    'shop-a':[[...left.coordinate,0]], 'shop-b':[[...near.coordinate,0],[...mid.coordinate,1],[...outside.coordinate,1]],
  };
  const leftBox=[127,37.39,127.02,37.41], rightBox=[127.02,37.39,127.05,37.41];
  const descriptor=(key,bounds)=>({file:'test-radius/'+key,bounds});
  const manifest={shards:[descriptor('fac-a',leftBox),descriptor('fac-b',rightBox)],
    shopShards:[descriptor('shop-a',leftBox),descriptor('shop-b',rightBox)],shopCategories:['소매','음식']};
  t.mock.method(globalThis,'fetch',async url=>{
    const key=String(url).split('/').at(-1);
    if(!(key in fixtures)) return new Response(null,{status:503});
    return Response.json(fixtures[key]);
  });
  const ctx={points:[{...mid,kind:'bus'}]};
  const candidate={id:'A',coordinate:base};
  const r300=await compareAt(candidate,300,manifest,ctx);
  assert.deepEqual(r300.counts,{koreanClinic:2,pharmacy:1});
  assert.equal(r300.shopCount,2);
  assert.deepEqual(r300.access,[]);
  const r500=await compareAt(candidate,500,manifest,ctx);
  assert.equal(r500.counts.clinic,1);
  assert.equal(r500.counts.koreanHospital,undefined);
  assert.equal(r500.access[0].id,mid.id);
  assert.ok(r500.access[0].meters>300 && r500.access[0].meters<500);
  assert.deepEqual(Object.fromEntries(r500.shops),{'소매':2,'음식':1});
  const r1k=await compareAt(candidate,1000,manifest,ctx);
  assert.equal(r1k.counts.koreanHospital,1);
  assert.equal(r1k.counts.hospital,undefined);
  assert.equal(r1k.medicalFailure,false);
  const broken={...manifest,shards:[...manifest.shards,descriptor('missing-fac',rightBox)]};
  const partial=await compareAt(candidate,300,broken,ctx);
  assert.equal(partial.medicalFailure,true);
  assert.equal(partial.shopFailure,false);
  assert.equal(partial.counts.koreanClinic,2);
});

test('missing, failed, partial, and published zero counts remain distinct', () => {
  const ok={status:'available'},partial={status:'partial'};
  assert.equal(countLabel(undefined,ok),'0곳');
  assert.notEqual(countLabel(0,ok,true),'0곳');
  assert.notEqual(countLabel(0,null),'0곳');
  assert.match(countLabel(5,partial),/5곳.*일부/);
  assert.match(countLabel(2,ok,true),/2곳/);
  assert.equal(quality(undefined),'자료 없음');
  assert.deepEqual(nearbyRows([{coordinate:null,name:'주소 전용'}],[127.1,37.4],500),[]);
});

