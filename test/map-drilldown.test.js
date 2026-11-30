import test from 'node:test';
import assert from 'node:assert/strict';
import { createMapController } from '../src/map.js';
import { createMapRegionNavigation, summarizeDongMetrics } from '../src/map-region-navigation.js';
import { indexRegionChoices } from '../src/region-index.js';

// Contiguous example districts let us check both siblings and the active parent's children.
const box = [0, 0, 100, 100];
const outline = 'M0,0L100,0L100,100L0,100Z';
const namedDistrict = (code, name, area) => ({code, name, area, kind:'gu'});
const districts = [
  namedDistrict('41131', '성남시 수정구', '41'), namedDistrict('41135', '성남시 분당구', '41'),
  namedDistrict('41450', '하남시', '41'), namedDistrict('11710', '송파구', '11'),
];
const admin = {code:'4113567000', name:'구미1동', area:'41', guCode:'41135', kind:'dong'};
const legal = {code:'legal:4113511300', name:'동원동', area:'41', guCode:'41135', kind:'legal', bbox:box, path:outline};
const missing = {...legal, code:'legal:test-missing', name:'미확보 동', path:null, bbox:null};

function fixture() {
  const regionList = [...districts, admin];
  const legalRegions = [legal, missing];
  const regions = Object.fromEntries(regionList.map(item => [item.code, item]));
  const gu = Object.fromEntries(districts.map(d => [d.code, {n:d.name, s:d.area, d:outline, b:box, c:[50,50]}]));
  const choices = indexRegionChoices(regionList, legalRegions);
  const app = {...createMapController(), ...createMapRegionNavigation(),
    area:'41', areaName:'경기', selectedCity:'', selectedGu:'', selectedDong:'', boundaryMode:'legal',
    metric:'score', mapDisplay:'2d', mapApartments:false, mapGtx:false,
    data:{regions, legalRegions, geo:{sido:{'41':{b:box,n:'경기'}, '11':{b:box,n:'서울'}}, gu,
      dong:{[admin.code]:{n:admin.name,g:admin.guCode,d:outline,c:[50,50]}}}, legalByCode:{[legal.code]:legal,[missing.code]:missing}},
    gyeonggiCities:choices.cities, get currentCity(){return choices.cities.find(c=>c.code === this.selectedCity);},
    get gyeonggiDistricts(){return choices.districtsByArea[this.area];},
    get focusDongs(){return (this.boundaryMode === 'legal' ? choices.legalByDistrict : choices.adminByDistrict)[this.selectedGu] || [];},
    get mapSelectedRegion(){return this.data.legalByCode[this.selectedDong] || this.data.regions[this.selectedDong || this.selectedGu];},
    clearCategoryDetails(){this.legalWarning='';},
    backToDistrictList(){this.focusGuGroup(this.currentCity.districts.map(d=>d.code));},
  };
  return app;
}

const targetPath = (svg, attr, code) => new RegExp('<path[^>]* ' + attr + '="' + code + '"').test(svg);

test('dong summary uses direct observations, preserves zero counts and respects the public profile', () => {
  const region = {...legal, transactions:0, sampleCount:1, price:3456, period:'최근 3개월',
    businesses:{count:50, asOf:'2026-09-30'}, commercial:{transactions:1}};
  assert.match(summarizeDongMetrics(region), /최근 3개월 아파트 매매 0건.*상권 업소 50곳/);
  assert.doesNotMatch(summarizeDongMetrics(region), /중앙값/);
  assert.match(summarizeDongMetrics({...region, transactions:64, sampleCount:64}), /3.3㎡당 중앙값 3,456만원/);
  assert.match(summarizeDongMetrics({...region, transactions:null}), /상업·업무용 매매 1건.*50곳/);
  assert.equal(summarizeDongMetrics(region, true), '상권 업소 50곳 (2026-09-30)');
  assert.match(summarizeDongMetrics(admin), /법정동 기준/);
  assert.match(summarizeDongMetrics(legal), /아직 없습니다/);
  assert.equal(summarizeDongMetrics(districts[0]), '');
});

test('2D boundaries follow city, district and dong stages independently of score availability', () => {
  const app = fixture();
  app.renderMap();
  assert.ok(targetPath(app.mapMarkup, 'data-city', '4113'));
  assert.ok(!targetPath(app.mapMarkup, 'data-code', '41135'));
  assert.ok(!targetPath(app.mapMarkup, 'data-code', legal.code));
  app.selectedCity = '4113';
  app.focusGuGroup(['41131','41135']);
  assert.ok(targetPath(app.mapMarkup, 'data-code', '41135'));
  app.selectMapRegion(districts[1]);
  assert.ok(targetPath(app.mapMarkup, 'data-code', legal.code));
  assert.ok(!targetPath(app.mapMarkup, 'data-code', missing.code));
  assert.deepEqual(app.describeMapNavigation().choices.map(r=>r.code), [legal.code, missing.code]);
  app.selectMapRegion(legal);
  assert.match(app.mapMarkup, /class="map-selected-outline"/);
  assert.equal(app.describeMapNavigation().trail, '경기 › 성남시 › 분당구 › 동원동');
  app.goToMapParent();
  assert.equal(app.selectedGu, '41135'); assert.equal(app.selectedDong, '');
  app.goToMapParent();
  assert.equal(app.selectedCity, '4113'); assert.equal(app.selectedGu, '');
  app.goToMapParent();
  assert.equal(app.selectedCity, '');
});

test('Seoul starts with districts and administrative mode exposes only its own child codes', () => {
  const app = fixture();
  app.area='11'; app.renderMap();
  assert.ok(targetPath(app.mapMarkup, 'data-code', '11710'));
  app.area='41'; app.boundaryMode='admin'; app.focusGu('41135');
  assert.ok(targetPath(app.mapMarkup, 'data-code', admin.code));
  assert.ok(!targetPath(app.mapMarkup, 'data-code', legal.code));
  assert.deepEqual(app.describeMapNavigation().choices.map(r=>r.name), ['구미1동']);
  app.focusGu('41450');
  assert.equal(app.describeMapNavigation().trail, '경기 › 하남시');
  assert.equal(app.describeMapNavigation().parentName, '경기');
});
