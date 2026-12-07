// Retain the guide's location/industry matching rules without shipping the full metro-area tables.
import {readFileSync} from 'node:fs';
import {gyeonggiClinicMarket} from '../src/gg-clinic-sales.js';
import {providerPedestrianContext} from '../src/clinic-trade-footfall.js';

const markets = [];
const indexes = new Map();
const byClinic = {};
for (const {id, province, coordinate} of JSON.parse(readFileSync(0, 'utf8'))) {
  let market;
  if (province === '서울') {
    const area = providerPedestrianContext(coordinate, 'koreanClinic');
    const sales = area?.koreanClinicSales;
    if (sales) market = {name:area.areaName, type:area.areaType, period:sales.period, won:sales.won};
  } else if (province === '경기') {
    const sales = gyeonggiClinicMarket({id, kind:'koreanClinic'});
    if (Number.isFinite(sales?.transactions)) {
      market = {name:sales.name, type:sales.type, period:sales.period, transactions:sales.transactions};
    }
  }
  if (!market) continue;
  const key = JSON.stringify(market);
  if (!indexes.has(key)) {
    indexes.set(key, markets.length);
    markets.push(market);
  }
  byClinic[id] = indexes.get(key);
}
process.stdout.write(JSON.stringify({markets, byClinic}));
