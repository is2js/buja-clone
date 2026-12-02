import {test} from 'node:test';
import assert from 'node:assert/strict';
import {firstVisitEvidence} from '../src/regional-guide/street-model.js';
import {nearbyFirstKind,firstKindInArea,regionalCatchment} from '../src/regional-guide/property.js';
import {distanceMeters} from '../src/walking.js';
import geo from '../src/namhae-regions.json' with {type:'json'};
import transport from '../src/gimhae-transit.json' with {type:'json'};
import namhae from '../src/namhae-clinics.json' with {type:'json'};
import gimhae from '../src/gimhae-clinics.json' with {type:'json'};

test('each station or county office visit uses a separate physical cell and metrics around the building',()=>{
  const stations = transport.stations.map(s=>({region:'gimhae',area:{...s,coordinate:[s.lng,s.lat]},facilities:gimhae.facilities}));
  stations.push({region:'namhae',area:geo.hall,facilities:namhae.facilities});
  let visited=0;
  for(const {region,area,facilities} of stations){
    for(const radius of [500,1000,1500]){
      const premises=nearbyFirstKind(region,area.coordinate,radius);
      for(const practice of ['korean','western']){
        const r=firstVisitEvidence(region,area,radius,practice,premises);
        assert.equal(firstVisitEvidence(region,area,radius,practice,premises),r);
        assert.ok(r.buildings.length<=3);
        assert.equal(new Set(r.buildings.map(b=>b.grid)).size,r.buildings.length);
        for(const [i,b] of r.buildings.entries()){
          assert.equal(b.rank,i+1);assert.equal(b.status,'first');
          assert.ok(distanceMeters(b.coordinate,area.coordinate)<=radius);
          assert.equal(b.households,regionalCatchment(region,b.coordinate,500).households);
          const kind=practice==='korean'?'koreanClinic':'clinic';
          const competitors=facilities.filter(f=>f.kind===kind && f.coordinate && distanceMeters(f.coordinate,b.coordinate)<=500);
          assert.equal(b.direct,competitors.length);
          assert.equal(b.ratio,b.households/(1+b.direct));
          assert.ok(b.life>0);
          visited++;
        }
        for(const b of r.blocks){
          assert.equal(b.life,b.retail+b.services+b.education);
          assert.ok(b.total>=b.life && b.meters<=radius+1);
        }
      }
    }
  }
  assert.ok(visited>0);
});

test('a legal-ri selection uses the complete area and withholds entries without usable evidence',()=>{
  const code=geo.hall.riCode;
  const area={id:code,name:'서변리',coordinate:geo.hall.coordinate};
  const collection=firstKindInArea('namhae',code,area.coordinate);
  const small=firstVisitEvidence('namhae',area,500,'koreanClinic',collection,code);
  const big=firstVisitEvidence('namhae',area,1500,'koreanClinic',collection,code);
  assert.equal(small,big);
  assert.ok(small.buildings.length && small.buildings.every(b=>b.legalCode===code));
  assert.deepEqual(firstVisitEvidence('namhae',area,1000,'clinic',[],code).buildings,[]);
  assert.deepEqual(firstVisitEvidence('namhae',{coordinate:null},1000,'clinic',collection).blocks,[]);
});
