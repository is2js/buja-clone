import test from 'node:test';
import assert from 'node:assert/strict';
import {fitOpeningMap, openingMapRadius, revealOpeningPlace} from '../src/opening-guide/linked-map-view.js';
import {clinicSvg} from '../src/clinic-map.js';
import {mapProjection,tileMarkup} from '../src/map.js';

test('candidate extents contain their real radius and use the main map tiles at desktop and phone size', () => {
  for(const point of [[127.045,37.302],[127.1028,37.3387],[127.11949,37.394709]]) {
    for(const radius of [500,1000]) {
      const circle=openingMapRadius(point,radius);
      for(const size of [{width:330,height:300},{width:1040,height:450}]) {
        const view=fitOpeningMap(circle,size);
        assert.deepEqual(revealOpeningPlace(view,point),view);
        assert.match(tileMarkup(view),/https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png/);
        assert.ok(circle.points.every(([x,y])=>x>view.x && x<view.x+view.w && y>view.y && y<view.y+view.w*view.ratio));
        const next=revealOpeningPlace(view,[127,37]);
        assert.equal(next.w,view.w);
        assert.ok(Math.abs(mapProjection.toLL(next.x+next.w/2,next.y+next.w*next.ratio/2)[1]-37)<1e-8);
      }
    }
  }
  assert.equal(openingMapRadius(null,500),null);
  assert.equal(fitOpeningMap(null,{width:360,height:300}),null);
});

test('institutions sharing a map point stay individually selectable when base tiles are absent', () => {
  const coordinate=[127.11949,37.394709];
  const view=fitOpeningMap(openingMapRadius(coordinate,500),{width:360,height:300});
  const rows=['clinic','koreanClinic','hospital','koreanHospital'].map(kind=>({kind,coordinate,name:kind}));
  const {groups,markup}=clinicSvg({active:true,points:rows},view,mapProjection);
  assert.deepEqual(groups[0].rows,rows);
  assert.match(markup,/data-clinic-group="0"/);
});
