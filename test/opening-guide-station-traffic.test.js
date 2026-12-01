import assert from 'node:assert/strict';
import test from 'node:test';
import guide from '../src/opening-guide-data.json' with {type:'json'};
import traffic from '../src/opening-guide/station-traffic.json' with {type:'json'};

test('every rail candidate uses its own listed lines in a common observation period', () => {
  const sites = [...guide.sites, ...guide.comparisonSites];
  const [start, end] = traffic.period.split('~').map(d => Date.parse(d));
  assert.equal((end - start) / 86400000 + 1, traffic.days);
  assert.ok(traffic.days > 0);
  assert.deepEqual(Object.keys(traffic.sites).sort(), sites.map(s => s.id).sort());
  const sources = new Set(traffic.sources.map(s => s.id));
  for (const site of sites) {
    const usage = traffic.sites[site.id];
    if (site.anchorType === 'bus') {
      assert.equal(usage.status, 'not-applicable');
      assert.equal(usage.dailyEvents, null);
      assert.deepEqual(usage.lines, []);
      continue;
    }
    assert.equal(usage.status, 'available', site.name);
    assert.deepEqual(usage.missingLines, []);
    assert.deepEqual(usage.lines.map(l => l.name), site.lines);
    let lineSum = 0;
    for (const line of usage.lines) {
      assert.ok(sources.has(line.sourceId), site.name);
      assert.ok(Number.isSafeInteger(line.dailyEvents) && line.dailyEvents >= 0, site.name);
      lineSum += line.dailyEvents;
    }
    assert.ok(Math.abs(usage.dailyEvents - lineSum) <= Math.floor(usage.lines.length / 2), site.name);
  }
});

test('same-name rail transfers retain distinct operator records', () => {
  const seongnam = traffic.sites.seongnam.lines;
  assert.deepEqual(seongnam.map(l => l.name), ['경강선', 'GTX-A']);
  assert.equal(seongnam.find(l => l.name === 'GTX-A').stationId, '9008');
  const shin = Object.values(traffic.sites).flatMap(site => site.lines).filter(l => l.name === '신분당선');
  assert.equal(shin.length, 16);
  assert.equal(new Set(shin.map(l => l.stationId)).size, shin.length);
  assert.ok(shin.every(l => l.sourceId === 'molit-stcis'));
});
