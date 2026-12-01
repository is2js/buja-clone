import test from 'node:test';
import assert from 'node:assert/strict';
import {readRooms, roomRecord} from '../src/opening-guide/visit-rooms.js';

const candidate = {id:'example', coordinate:[127.1,37.3], label:'상가 A', status:'unverified'};
test('a marked location can stay unverified and a ledger entry identifies its unit, use and date',()=>{
  assert.equal(roomRecord(candidate).status,'unverified');
  assert.equal(roomRecord({...candidate,status:'ledger'}),null);
  assert.equal(roomRecord({...candidate,status:'review'}).status,'review');
  const entry={...candidate,status:'ledger',address:'예시로 1',unit:'2층 201호',use:'의원',checkedOn:'2026-12-01'};
  assert.equal(roomRecord(entry).use,'의원');
  assert.equal(roomRecord(entry).firstClassVerified,false);
  assert.equal(roomRecord({...entry,firstClassVerified:true}).firstClassVerified,true);
  assert.equal(roomRecord({...candidate,firstClassVerified:true}).firstClassVerified,false);
  assert.equal(roomRecord({...entry,firstClassVerified:true,unit:''}),null);
  assert.equal(roomRecord({...entry,unit:' '}),null);
  assert.equal(roomRecord({...entry,coordinate:[37.3,127.1]}),null);
});
test('a damaged entry and another station do not hide a saved room or add it to the wrong site',()=>{
  const prefix='buja.opening-guide.room.v1/';
  const rows=new Map([[prefix+'a/example',JSON.stringify(candidate)],[prefix+'a/broken','{'],
    [prefix+'a/mismatch',JSON.stringify(candidate)],[prefix+'b/example',JSON.stringify({...candidate,label:'상가 B'})]]);
  const storage={length:rows.size,key:i=>[...rows.keys()][i],getItem:k=>rows.get(k)};
  assert.deepEqual(readRooms(storage,'a').map(r=>r.label),['상가 A']);
  assert.deepEqual(readRooms(storage,'b').map(r=>r.label),['상가 B']);
});
