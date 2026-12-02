import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import {visibleRoadPaths} from '../src/gimhae-guide/road-backdrop.js';
import {toXY} from '../src/map-projection.js';

const examples={gimhae:[128.865,35.267],namhae:[127.892616,34.837545]};
for(const [slug,[lon,lat]] of Object.entries(examples)){
  test(slug+' offline street data draws local roads once, and none outside coverage',()=>{
    const p=JSON.parse(fs.readFileSync(new URL('../src/gimhae-guide/road-backdrop/'+slug+'.json',import.meta.url)));
    const [x,y]=toXY(lon,lat);
    const paths=visibleRoadPaths(p,{x:x-8,y:y-8,w:16,ratio:1,pixelWidth:520});
    assert.ok(paths.length>=2 && paths.every(row=>/^M[0-9]/.test(row.d)));
    assert.ok(!paths.some(row=>/NaN|Infinity/.test(row.d)));
    const [outsideX,outsideY]=toXY(125,37);
    assert.deepEqual(visibleRoadPaths(p,{x:outsideX,y:outsideY,w:10,ratio:1,pixelWidth:500}),[]);
    assert.match(p.asOf,/^\d{4}-\d\d-\d\d$/);
  });
}
