import assert from 'node:assert/strict';
import test from 'node:test';
import {brokerGroups,BrokerMapLayer} from '../src/opening-guide/broker-map.js';

test('the map groups nearby offices without losing an office and exposes the exact selected coordinate',()=>{
  const rows=[[127,37],[127,37],[127.02,37.01],[126,36],null]
    .map((coordinate,id)=>({id:String(id),coordinate}));
  const project=([lon,lat])=>({x:25+1000*(lon-127),y:25+1000*(lat-37)});
  const grouped=brokerGroups(rows,project,160,120,null);
  assert.deepEqual(grouped.map(g=>g.rows.map(r=>r.id)),[['0','1','2']]);
  const chosen=brokerGroups(rows,project,160,120,'1');
  assert.deepEqual(chosen.map(g=>g.rows.map(r=>r.id)),[['0','2'],['1']]);
  assert.deepEqual(chosen.at(-1).coordinate,rows[1].coordinate);
  assert.equal(chosen.at(-1).selected,true);
});

test('a late office response cannot populate the next candidate or turn a fetch error into an empty catchment',async()=>{
  const pending=[];
  const host={site:{id:'first'},radius:500,querySelector:()=>null};
  const layer=new BrokerMapLayer(host,()=>new Promise((resolve,reject)=>pending.push({resolve,reject})));
  const first=layer.ensure();
  assert.equal(layer.ensure(),first);
  host.site={id:'next'};
  layer.reset();
  const next=layer.ensure();
  await Promise.resolve();
  pending[0].resolve([{id:'stale'}]);await first;
  assert.deepEqual(layer.rows,[]);assert.equal(layer.ready,false);
  pending[1].reject(new Error('network'));await next;
  assert.equal(layer.failed,true);assert.equal(layer.ready,false);
  layer.retry();const retry=layer.request;
  await Promise.resolve();pending[2].resolve([]);await retry;
  assert.equal(layer.failed,false);assert.equal(layer.ready,true);
});

test('when two list selections wait for the same map data, the latest user choice stays selected',async()=>{
  let resolve;
  const opened=[];
  const host={site:{id:'station'},radius:500,querySelector:()=>null,scrollIntoView(){}};
  const layer=new BrokerMapLayer(host,()=>new Promise(done=>{resolve=done;}));
  layer.choose=([row])=>opened.push(row.id);
  const first=layer.focus('first'),second=layer.focus('second');
  await Promise.resolve();
  resolve([{id:'first'},{id:'second'}]);
  await Promise.all([first,second]);
  assert.deepEqual(opened,['second']);
});
