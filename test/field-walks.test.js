import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {distanceMeters} from '../src/walking.js';
import {firstShopArea,shopAreasForRadius} from '../src/opening-guide/shop-areas.js';
import {guideRadii} from '../src/opening-guide/radii.js';

const json=p=>JSON.parse(readFileSync(new URL('../src/'+p,import.meta.url)));
const guide=json('opening-guide-data.json');
test('walk cards use the displayed shop and each individual provider as separate destinations',()=>{
  for(const site of [...guide.sites,...guide.comparisonSites]){
    const snap=json('opening-guide/field-walks/'+site.id+'.json');
    const areas=json('opening-guide/shop-areas/'+site.id+'.json');
    assert.deepEqual(snap.starts[0].coordinate,site.coordinate);
    assert.equal(snap.shopDate,areas.asOf);
    for(const radius of guideRadii){
      const stop=snap.stops[radius], best=firstShopArea(shopAreasForRadius(areas,radius).areas,site.coordinate);
      if(!best){assert.equal(stop,undefined);continue;}
      assert.equal(stop.cell,best.id);
      assert.deepEqual(stop.coordinate,best.coordinate);
      check(snap,stop,best.coordinate);
      if(stop.path){
        const length=stop.path.slice(1).reduce((n,p,i)=>n+distanceMeters(stop.path[i],p),0);
        assert.ok(Math.abs(length-stop.meters)<3);
      }
    }
    for(const row of site.nearby.filter(r=>['clinic','hospital','koreanClinic','koreanHospital'].includes(r.kind))){
      check(snap,snap.facilities[row.coordinate.join(',')],row.coordinate);
    }
  }
});
function check(snap,row,end){
  const origin=snap.starts[row.origin];
  assert.equal(row.direct,Math.round(distanceMeters(origin.coordinate,end)));
  if(row.reason){assert.equal(row.meters,undefined);assert.equal(row.uphill,undefined);return;}
  assert.ok(row.meters>0);
  assert.ok(row.snap.every(v=>v>=0&&v<=50));
  if(row.uphill!=null)assert.ok(row.meters>=60 && row.uphill>=0 && row.up>=0 && row.down>=0);
}
