import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mapProjection } from '../src/map.js';

const geo = JSON.parse(readFileSync(new URL('../public/data/geo.json', import.meta.url), 'utf8'));

test('survey areas preserve the pinned SGIS bends on both sides of a shared dong border', () => {
  // These source vertices had been simplified away in both adjacent dongs.
  const bends = [
    {coordinate:[127.13595631909016, 37.40967560648059], codes:['4113564000', '4113563000']},
    {coordinate:[126.93205580894296, 37.503781956110494], codes:['1159055000', '1159066000']},
  ];
  assert.deepEqual(geo.source.unsimplifiedCodePrefixes, ['11', '4113']);
  for (const {coordinate, codes} of bends) {
    const pair = mapProjection.toXY(...coordinate).map(value => value.toFixed(2)).join(',');
    for (const code of codes) {
      const vertices = geo.dong[code].d.split(/[MLZ]/);
      assert.ok(vertices.includes(pair), `${code} should keep ${pair} on its shared outline`);
    }
  }
});
