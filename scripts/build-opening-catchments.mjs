import {readFile, writeFile} from 'node:fs/promises';
import {isDeepStrictEqual} from 'node:util';
import {getApartmentCatchment} from '../src/apartment-catchment.js';

const root = new URL('../', import.meta.url);
const readJson = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'));
const [guide, apartments] = await Promise.all([
  readJson('src/opening-guide-data.json'), readJson('public/data/real/apartments/catchment.json'),
]);
if (apartments.version !== 1 || !Array.isArray(apartments.items) || !apartments.items.length) {
  throw new Error('아파트 배후세대 원천이 비어 있거나 형식이 바뀌었습니다.');
}
const summary = {sites:{}, sources:[]};
const usedSources = new Set();
for (const site of [...guide.sites, ...guide.comparisonSites]) {
  summary.sites[site.id] = {};
  for (const radius of Object.keys(site.rings).map(Number)) {
    const {status, households, complexes, missingCount, source, asOf} = getApartmentCatchment(apartments, site.coordinate, radius);
    for (const complex of complexes) usedSources.add(complex.sourceKey);
    summary.sites[site.id][radius] = {status, households, complexCount:complexes.length, missingCount, source, asOf};
  }
}
summary.sources = Object.entries(apartments.sources).filter(([key]) => usedSources.has(key)).map(([,info]) => info);
const file = new URL('src/opening-guide/candidate-catchments.json', root);
let current;
try {
  current = JSON.parse(await readFile(file, 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
if (!isDeepStrictEqual(current, summary)) {
  if (process.argv.includes('--check')) throw new Error('후보지별 아파트 세대수 요약을 다시 생성하세요.');
  await writeFile(file, JSON.stringify(summary, null, 2) + '\n');
}
