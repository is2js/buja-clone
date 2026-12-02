import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcileClinicRows,siteClinicDirectory} from '../src/clinic-lifecycle.js';
import {isRecentClinicOpening} from '../src/clinic-marker-label.js';
import {clinicReportYear, dateInClinicReport} from '../src/clinic-report-period.js';
import guide from '../src/opening-guide-data.json' with {type:'json'};

const clinic={id:'hira-old',name:'테스트한의원',kind:'koreanClinic',coordinate:[127.1,37.3],openedOn:'2024-03-05'};
const closure={...clinic,id:'licence-old',closedOn:'2026-11-02'};
const reopen={...clinic,id:'licence-new',openedOn:'2026-11-16'};
const check=(base,permits,listed=[],lookup=()=>null,date='2026-09-30')=>
  reconcileClinicRows(base,date,permits,listed,'2026-12-02',lookup);

test('closure applies to the recorded registration, including reopening in the same building',()=>{
  assert.deepEqual(check([clinic],[closure,reopen]).map(r=>r.id),[reopen.id]);
  assert.deepEqual(check([clinic],[]),[clinic]);
  assert.deepEqual(check([clinic],[{...closure,openedOn:null}]),[clinic]);
  assert.deepEqual(check([clinic],[closure],[],()=>null,'2026-12-31'),[clinic]);
  assert.equal(isRecentClinicOpening({...reopen,closedOn:'2026-11-23'}),false);
});

test('positive roster checks are not opening events and matching a permit keeps its known date',()=>{
  const roster={checkedOn:'2026-12-02',sourceUrl:'https://www.nhis.or.kr/'};
  const listed={...reopen,id:'nhis-entry',roster,openedOn:null,rosterOnly:true};
  assert.equal(isRecentClinicOpening(listed),false);
  assert.deepEqual(check([],[reopen],[listed]),[{...reopen,roster}]);
  assert.deepEqual(check([clinic],[closure],[],()=>roster),[]);
  assert.deepEqual(check([clinic],[{...closure,closedOn:'2026-09-30',statusThrough:'2026-12-01'}]),[]);
});

test('all 23 candidates have source coverage and independently measured active and closed rows',()=>{
  const sites=[...guide.sites,...guide.comparisonSites];
  const cutoff=guide.sources.find(source=>source.id==='hira').asOf;
  let active=0;
  for(const site of sites){
    const dir=siteClinicDirectory(site,cutoff,1500);
    assert.match(dir.closureCoverage,/\d{4}-\d\d-\d\d/);
    assert.ok(dir.listedFacilities.every(r=>!r.closedOn));
    assert.ok(dir.closedFacilities.every(r=>r.kind==='koreanClinic' && dateInClinicReport(r.closedOn) &&
      r.meters<=1500 && r.supplemental.sourceUrl.startsWith('https://')));
    assert.equal(new Set(dir.closedFacilities.map(r=>r.id)).size,dir.closedFacilities.length);
    assert.equal(new Set(dir.listedFacilities.map(r=>r.id)).size,dir.listedFacilities.length);
    active+=dir.listedFacilities.filter(r=>r.roster).length;
  }
  assert.ok(active>0);
});

test('a confirmed rename retains the old institution ID and drops the previous position and label',()=>{
  const renamed={...clinic,id:'nhis-current',replacesId:clinic.id,name:'새이름한의원',
    coordinate:[127.11,37.3],roster:{checkedOn:'2026-12-02'}};
  const rows=check([{...clinic,meters:14}],[],[renamed]);
  assert.equal(rows.length,1);
  assert.equal(rows[0].id,clinic.id);
  assert.equal(rows[0].name,renamed.name);
  assert.deepEqual(rows[0].coordinate,renamed.coordinate);
  assert.equal(rows[0].meters,undefined);
  assert.equal(isRecentClinicOpening(rows[0]),false);
});

test('수내 500m keeps the 2026 October opening and August closure in the same building separate', {skip:clinicReportYear!=='2026'},()=>{
  const site=[...guide.sites,...guide.comparisonSites].find(row=>row.id==='sunae');
  const directory=siteClinicDirectory(site,'2026-09-30',500);
  const current=directory.listedFacilities.find(row=>row.name==='경희롭다한의원');
  const closed=directory.closedFacilities.find(row=>row.name==='서진한의원');
  assert.equal(current.openedOn,'2026-10-19');
  assert.ok(current.roster.sourceUrl);
  assert.equal(isRecentClinicOpening(current),true);
  assert.equal(closed.closedOn,'2026-08-31');
  assert.equal(isRecentClinicOpening(closed),false);
  assert.notEqual(current.id,closed.id);
});
