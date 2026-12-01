import assert from 'node:assert/strict';
import test from 'node:test';
import {frontageKey,frontageRecord,koreanMinute,readFrontage} from '../src/frontage-records.js';

const place={kind:'koreanClinic',name:'예시한의원',coordinate:[127.11,37.35]};
const input={end:'2025-12-01T17:30',point:' 정문 횡단보도 ',minutes:'15',count:'0'};

test('the same facility shares observations across maps while homonyms and co-located practices stay separate',()=>{
  assert.equal(frontageKey(place),frontageKey({...place,meters:300,district:'성남시'}));
  assert.notEqual(frontageKey(place),frontageKey({...place,coordinate:[127.12,37.35]}));
  assert.notEqual(frontageKey(place),frontageKey({...place,name:'다른한의원'}));
  assert.equal(frontageKey({...place,kind:'pharmacy'}),'');
  assert.equal(frontageKey({...place,coordinate:null}),'');
});

test('on-site counts preserve a measured zero, time interval and location; invalid or future entries are rejected',()=>{
  const latest='2025-12-02T18:20';
  assert.equal(koreanMinute(new Date('2025-12-01T15:00:00Z')),'2025-12-02T00:00');
  assert.deepEqual(frontageRecord(input,latest),{end:input.end,point:'정문 횡단보도',minutes:15,count:0});
  for(const invalid of [{count:''},{count:'-1'},{count:'2.5'},{minutes:0},{point:' '},{end:'2025-11-31T17:30'},{end:'2025-12-03T10:00'}])
    assert.equal(frontageRecord({...input,...invalid},latest),null);
});

test('history is ordered by observation time and isolated from adjacent facilities and corrupt storage',()=>{
  const key=frontageKey(place);
  const rows={
    [key+'a']:JSON.stringify(input), [key+'b']:JSON.stringify({...input,end:'2025-12-02T09:30',count:'12'}),
    [key+'c']:'{', [frontageKey({...place,name:'옆 의원'})+'a']:JSON.stringify(input),
  };
  const storage={length:Object.keys(rows).length,key:i=>Object.keys(rows)[i],getItem:id=>rows[id]};
  assert.deepEqual(readFrontage(storage,key).map(row=>row.count),[12,0]);
});
