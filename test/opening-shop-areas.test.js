import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import guide from '../src/opening-guide-data.json' with {type:'json'};
import {shopAreasForRadius} from '../src/opening-guide/shop-areas.js';
import {firstShopStop} from '../src/opening-guide/first-shop-stop.js';
import {distanceMeters} from '../src/walking.js';
import {guideRadii} from '../src/opening-guide/radii.js';

const folder = new URL('../src/opening-guide/shop-areas/', import.meta.url);
const sites = [...guide.sites, ...guide.comparisonSites];
const source = guide.sources.find(entry => entry.id === 'shops');
const categories = new Set(['과학·기술','교육','보건의료','부동산','소매','수리·개인','숙박','시설관리·임대','예술·스포츠','음식','미분류']);

test('published shop grids contain only approved aggregates and reproduce every candidate ring', async () => {
  assert.equal(source.url, 'https://www.data.go.kr/data/15083033/fileData.do');
  assert.deepEqual((await readdir(folder)).sort(), sites.map(site => site.id+'.json').sort());
  for (const site of sites) {
    const snapshot = JSON.parse(await readFile(new URL(site.id+'.json',folder),'utf8'));
    assert.deepEqual(Object.keys(snapshot).sort(), ['asOf','categories','cellMeters','rings','siteId']);
    assert.equal(snapshot.siteId, site.id);
    assert.equal(snapshot.asOf, source.asOf);
    assert.equal(snapshot.cellMeters, 100);
    assert.equal(new Set(snapshot.categories).size, snapshot.categories.length);
    assert.ok(snapshot.categories.every(name => categories.has(name)));
    assert.deepEqual(Object.keys(snapshot.rings).map(Number).sort((a,b)=>a-b), guideRadii);
    for (const radius of guideRadii) {
      for (const [x, y, lng, lat, ...counts] of snapshot.rings[radius]) {
        assert.ok(Number.isInteger(x) && Number.isInteger(y) && Number.isFinite(lng) && Number.isFinite(lat));
        assert.equal(counts.length, snapshot.categories.length);
        assert.ok(counts.every(n => Number.isSafeInteger(n) && n >= 0));
        assert.ok(counts.some(n => n > 0));
      }
      const {areas, total, asOf} = shopAreasForRadius(snapshot, radius);
      assert.equal(total, site.rings[radius].shops);
      assert.equal(asOf, source.asOf);
      assert.equal(new Set(areas.map(area => area.id)).size, areas.length);
      const mix = {};
      for (const [i, area] of areas.entries()) {
        assert.ok(distanceMeters(site.coordinate,area.coordinate) <= radius + .15);
        assert.ok(!i || areas[i-1].count >= area.count);
        for (const {name,count} of area.mix) mix[name] = (mix[name] || 0) + count;
      }
      assert.deepEqual(mix, Object.fromEntries(site.rings[radius].shopMix.map(item => [item.name, item.count])));
    }
  }
});

test('an empty surveyed ring differs from an unavailable radius', () => {
  const snapshot = {categories:[], rings:{500:[]}, asOf:'2026-09-30', cellMeters:100};
  assert.deepEqual(shopAreasForRadius(snapshot, 500), {areas:[],total:0,asOf:snapshot.asOf,cellMeters:100});
  assert.throws(() => shopAreasForRadius(snapshot, 1000), /자료가 없습니다/);
});

test('first stop loads on sight, breaks equal counts by distance and discards a previous candidate response', async t => {
  let show;
  const original = Object.getOwnPropertyDescriptor(globalThis,'IntersectionObserver');
  globalThis.IntersectionObserver = class {
    constructor(listener) {show=listener;}
    observe() {}
    disconnect() {}
  };
  t.after(() => {
    if (original) Object.defineProperty(globalThis,'IntersectionObserver',original);
    else delete globalThis.IntersectionObserver;
  });
  const jobs = [];
  const component = firstShopStop((siteId,radius) => new Promise((resolve,reject) => {
    jobs.push({siteId,radius,resolve,reject});
  }));
  const site = {id:'migeum', coordinate:[127,37.5]};
  component.init();
  await component.selectShopStop(site,500);
  assert.equal(jobs.length,0);
  show([{isIntersecting:true}]);
  assert.equal(jobs.length,1);
  const newest = component.selectShopStop(site,1000);
  const data = {areas:[
    {id:'far',coordinate:[127.002,37.5],count:5,mix:[{name:'소매',count:5}]},
    {id:'near',coordinate:[127.001,37.5],count:5,mix:[{name:'교육',count:5}]},
  ],cellMeters:100,asOf:'2026-09-30'};
  jobs[1].resolve(data);
  await newest;
  jobs[0].resolve({...data,areas:[]});
  await Promise.resolve();
  assert.equal(component.stopId,'near');
  assert.match(component.stopSummary,/동쪽 직선 88m.*100m 격자.*교육 5곳.*2026-09-30/);
  const empty = component.selectShopStop({...site,id:'empty'},500);
  jobs[2].resolve({...data,areas:[]});
  await empty;
  assert.equal(component.stopId,null);
  assert.match(component.stopSummary,/0곳/);
  const failed = component.selectShopStop({...site,id:'failure'},500);
  jobs[3].reject(new Error('network'));
  await failed;
  assert.equal(component.stopId,null);
  assert.match(component.stopSummary,/불러오지 못/);
  component.destroy();
});
