import test from 'node:test';
import assert from 'node:assert/strict';
import guide from '../src/opening-guide-data.json' with {type:'json'};
import {catalogLineColors,catalogLines,compactOpeningMonth} from '../src/opening-guide/catalog.js';

test('catalog distinguishes both Bundang lines, connecting routes and the Daejang bus stop', () => {
  const candidates = [...guide.sites, ...guide.comparisonSites];
  for (const site of candidates) {
    for (const line of catalogLines(site)) assert.match(catalogLineColors[line], /^#[\dA-F]{6}$/);
  }
  const linesFor = id => catalogLines(candidates.find(site=>site.id===id));
  assert.deepEqual(new Set(linesFor('migeum')), new Set(['신분당선','수인분당선']));
  assert.deepEqual(new Set(linesFor('seongnam')), new Set(['경강선','GTX-A']));
  assert.deepEqual(linesFor('daejang'), ['버스']);
  assert.notEqual(catalogLineColors['수인분당선'],catalogLineColors['신분당선']);
});

test('the desktop directory abbreviates the HIRA registration month and keeps unknown explicit', () => {
  assert.equal(compactOpeningMonth('2026-03-01'), '26. 03');
  assert.equal(compactOpeningMonth('1999-12-31'), '99. 12');
  for (const value of [null, undefined, '', '2026-13-01']) assert.equal(compactOpeningMonth(value), '미상');
});
