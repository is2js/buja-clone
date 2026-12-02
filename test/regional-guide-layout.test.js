import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

const sections = ['ranking', 'analysis', 'field-map', 'compare', 'visit', 'sources'];

function sectionOffsets(page) {
  return sections.map(id => {
    const start = new RegExp(`<(?:section|details)\\b[^>]*\\bid="${id}"[^>]*>`, 'i').exec(page);
    assert.ok(start, `Missing section #${id}`);
    return start.index;
  });
}

for (const region of ['gimhae', 'namhae']) {
  test(`${region} follows the candidate reader, map and field checklist flow`, async () => {
    const page = await readFile(new URL(`../${region}-guide/index.html`, import.meta.url), 'utf8');
    const positions = sectionOffsets(page);
    assert.deepEqual(positions, [...positions].sort((a,b) => a-b));
    const [, analysisAt, mapAt, comparisonAt, visitAt] = positions;
    const analysis = page.slice(analysisAt, mapAt);
    const reader = analysis.slice(analysis.indexOf('id="site-reader"'));
    const field = page.slice(mapAt, comparisonAt);

    assert.match(analysis, /<aside\b[^>]*\bclass="[^"]*\bcatalog\b/);
    assert.ok(analysis.includes('id="site-reader"'));
    assert.match(reader, /href="#field-map"/);
    for (const component of ['regional-institution-cards','regional-provider-context','regional-decision']) {
      assert.ok(reader.includes('<' + component), component + ' in the selected candidate reader');
    }
    assert.equal(page.match(/<gimhae-field-map\b/g)?.length, 1);
    assert.ok(field.indexOf('<gimhae-field-map') >= 0);
    assert.ok(field.indexOf('<regional-visit-book') > field.indexOf('<gimhae-field-map'));
    assert.match(field, /href="#site-reader"/);
    assert.match(reader, /<regional-comparison\b[^>]*\bmode="scenario"/);
    assert.match(page.slice(comparisonAt,visitAt), /<regional-comparison\b[^>]*\bmode="table"/);
    for (const id of ['compare','visit','sources']) {
      assert.match(page, new RegExp(`<details\\b(?![^>]*\\sopen(?:\\s|=|>))[^>]*\\bid="${id}"`));
    }
  });
}
