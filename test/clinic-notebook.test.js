import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {CLINIC_KINDS,checkedNotebook,makeCandidate,outstanding,visibleChecks} from '../src/clinic-notebook.js';
import {createClinicController} from '../src/clinic-ui.js';

const sample = (id='A') => makeCandidate(id,[127.116,37.348],'구미동 후보','41135');
const notebook = (candidates=[sample()]) => ({version:1,candidates,radius:500});
const asFile = body => ({value:'selected',files:[{size:Buffer.byteLength(body),text:async()=>body}]});

test('four opening types are selectable and previous candidate types round-trip without relabelling', () => {
  assert.deepEqual(CLINIC_KINDS,{koreanClinic:'한의원',clinic:'의원',koreanHospital:'한방병원',hospital:'양방병원'});
  for (const department of ['dentalClinic','other','pharmacy']) {
    const previous={...sample(),department,notes:'기존 계약 상담',costs:{rent:175}};
    assert.deepEqual(checkedNotebook(notebook([previous])).candidates[0],previous);
  }
});

test('export produces the versioned private JSON backup with every candidate and the shared radius', async t => {
  const app=createClinicController();
  const a=sample(), b=sample('B');
  a.notes='임대인 협의 결과';
  b.checks.lift={status:'확인',memo:'승강기 현장 확인'};
  app.clinicApplyBook({...notebook([a,b]),radius:300});
  const original=Object.getOwnPropertyDescriptor(globalThis,'document');
  const anchor={click:t.mock.fn()};
  Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:()=>anchor}});
  t.after(()=>original ? Object.defineProperty(globalThis,'document',original) : delete globalThis.document);
  let saved;
  t.mock.method(URL,'createObjectURL',blob=>{saved=blob;return 'blob:clinic-backup-test';});
  app.clinicExport();
  assert.equal(anchor.click.mock.callCount(),1);
  assert.ok(anchor.download.endsWith('.json'));
  assert.equal(saved.type,'application/json');
  assert.deepEqual(checkedNotebook(JSON.parse(await saved.text())),app.clinicBook());
});

test('validated notebook keeps field evidence, zero rent, and conditional Korean medicine checks', () => {
  const a=sample();
  a.costs={rent:0,deposit:8000,management:23.5};
  a.visited='2026-12-01T14:30';
  a.notes='횡단 및 하차 위치 확인';
  a.checks={sign:{status:'확인',memo:'골목 입구에서 확인'},lift:{status:'문제 있음',memo:'2층까지 계단만 있음'},
    vent:{status:'미확인',memo:'배기 공사 협의 중'}};
  a.herbs=false;
  const output=checkedNotebook(JSON.parse(JSON.stringify(notebook([a]))));
  assert.deepEqual(output.candidates[0],a);
  assert.notEqual(output.candidates[0].checks,a.checks);
  assert.ok(!visibleChecks(a).some(([key])=>key==='herbs'));
  assert.ok(outstanding(a).problems.some(s=>s.includes('엘리베이터')));
  assert.ok(!outstanding(a).missing.some(s=>s.includes('배기')));
  a.herbs=true;
  assert.ok(outstanding(a).missing.some(s=>s.includes('배기')));
  assert.ok(!outstanding(a).missing.some(s=>s.includes('엘리베이터')));
});

test('invalid version, duplicate pins, too many slots, bad radius and invalid coordinates cannot import', () => {
  const book=notebook();
  for(const invalid of [null,{...book,version:2},{...book,radius:75},
    notebook([sample(),sample()]),notebook([sample('D')]),notebook([sample('A'),sample('B'),sample('C'),sample('D')]),
    notebook([{...sample(),coordinate:[127,Infinity]}]),notebook([{...sample(),coordinate:['127','37']}])]){
    assert.throws(()=>checkedNotebook(invalid));
  }
  const a=sample();
  a.checks={sign:{status:'확인',memo:'a'.repeat(800)},register:{status:'모름',memo:'ignored'},unexpected:{status:'확인',memo:''}};
  a.costs={rent:-1,deposit:null,management:true,premium:23};
  a.notes='b'.repeat(3100);
  const out=checkedNotebook(notebook([a])).candidates[0];
  assert.deepEqual(out.costs,{premium:23});
  assert.deepEqual(Object.keys(out.checks),['sign']);
  assert.equal(out.checks.sign.memo.length,500);
  assert.equal(out.notes.length,3000);
});

test('read, review, and confirm backup before replacing field work, with pilot district recomputed', async () => {
  const geo=JSON.parse(await readFile(new URL('../public/data/geo.json',import.meta.url),'utf8'));
  const app=createClinicController();
  app.data={geo};
  let saves=0;
  app.clinicSave=()=>{saves++;};
  const old=sample();
  old.notes='기존 임장 기록';
  app.clinicApplyBook(notebook([old]));
  const b=sample('B'); b.district='00000';b.notes='수기 답사';b.costs={rent:0};b.herbs=true;
  const book={...notebook([b]),radius:1000};
  const source=asFile(JSON.stringify(book));
  await app.clinicReadImport(source);
  assert.equal(source.value,'');
  assert.equal(app.clinicCurrent.notes,'기존 임장 기록');
  assert.equal(saves,0);
  assert.equal(app.clinicImport.candidates[0].district,'41135');
  app.clinicConfirmImport();
  assert.equal(app.clinicCurrent.id,'B');
  assert.equal(app.clinicRadius,1000);
  assert.equal(saves,1);
  assert.equal(app.clinicCurrent.costs.rent,0);
  assert.equal(app.clinicCurrent.notes,'수기 답사');
  assert.deepEqual(checkedNotebook(JSON.parse(JSON.stringify(app.clinicBook()))),app.clinicBook());
  await app.clinicReadImport(asFile('{invalid'));
  assert.equal(app.clinicImport,null);
  await app.clinicReadImport(asFile(JSON.stringify(notebook([{...old,coordinate:[129.0756,35.1796]}]))));
  assert.equal(app.clinicImport,null);
  assert.equal(app.clinicCurrent.id,'B');
  assert.equal(saves,1);
});

test('moving a candidate preserves notes and lease evidence; A/B/C limit and removal confirmation remain intact', async () => {
  const geo=JSON.parse(await readFile(new URL('../public/data/geo.json',import.meta.url),'utf8'));
  const app=createClinicController();
  app.clinicActive=true;app.data={geo};
  app.clinicRedraw=()=>{};app.clinicSave=()=>{};app.clinicCompare=()=>{};
  for(const id of ['A','B','C']) {
    app.clinicPickPoint([127.116,37.348],id+' 후보');
    assert.equal(app.clinicSelectedId,id);
  }
  app.clinicPickPoint([127.116,37.348],'4번째');
  assert.equal(app.clinicCandidates.length,3);
  app.clinicUpdate('notes','원장 현장 확인');
  app.clinicSetCost('rent','0');
  app.clinicSetCheck('lift','status','문제 있음');
  app.clinicPicking='C';
  app.clinicPickPoint([127.117,37.348]);
  assert.equal(app.clinicCurrent.notes,'원장 현장 확인');
  assert.equal(app.clinicCost(app.clinicCurrent,'rent'),'0만원');
  assert.equal(app.clinicCurrent.checks.lift.status,'문제 있음');
  app.clinicRemove('C');
  assert.equal(app.clinicCandidates.length,3);
  app.clinicRemove('C');
  assert.deepEqual(app.clinicCandidates.map(c=>c.id),['A','B']);
});

