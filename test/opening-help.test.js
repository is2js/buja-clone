import test from 'node:test';
import assert from 'node:assert/strict';
import {helpLink,libraryLinks} from '../src/opening-guide/help-links.js';
import {helpTopics} from '../src/opening-guide/help-topics.js';
import {readFile} from 'node:fs/promises';

const parent=new URL('https://example.org/buja-clone/opening-guide/');
test('guide navigation and return preserve the active candidate, practice and catchment',()=>{
  const selection={site:'migeum',practice:'western',radius:1000};
  const entry=new URL(helpLink('map',selection,'field-map'),parent);
  const wider=new URL(helpLink('map',{...selection,radius:1500},'field-map'),parent);
  assert.match(libraryLinks(wider.search).appHref(),/radius=1500#field-map$/);
  const links=libraryLinks(entry.search+'&memo=private');
  const chapter=new URL(links.topicHref('rooms'),entry);
  assert.equal(chapter.pathname,parent.pathname+'help/');
  assert.equal(chapter.searchParams.get('guide'),'rooms');
  assert.equal(chapter.searchParams.has('memo'),false);
  const rooms=libraryLinks(chapter.search);
  assert.equal(new URL(rooms.appHref(),chapter).href,parent.href+'?site=migeum&practice=western&radius=1000#field-map');
  assert.equal(new URL(rooms.appHref('#room-notebook'),chapter).hash,'#room-notebook');
  const stationGuide=new URL(helpLink('ranking',{...selection,basis:'station'},'ranking'),parent);
  const returnLink=new URL(libraryLinks(stationGuide.search).appHref(),stationGuide);
  assert.equal(returnLink.searchParams.get('basis'),'station');
});
test('direct links use a local default and every chapter opens an existing practice screen',async()=>{
  const html=await readFile(new URL('../opening-guide/index.html',import.meta.url),'utf8');
  assert.equal(libraryLinks('?from=https://other.test&radius=0').appHref(),'../#ranking');
  assert.equal(new Set(helpTopics.map(t=>t.id)).size,helpTopics.length);
  for(const {action} of helpTopics) {
    assert.ok(html.includes('id="'+action.anchor.slice(1)+'"'),action.anchor);
    assert.equal(new URL(libraryLinks('').appHref(action.anchor),new URL('help/',parent)).hash,action.anchor);
  }
});
