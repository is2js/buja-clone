// Build once after names and scores have been attached to the source records.
export function indexRegionChoices(regions, legalRegions) {
  const districtsByArea = {}, adminByArea = {}, adminByDistrict = {}, legalByArea = {}, legalByDistrict = {};
  const cities = new Map();
  for (const region of regions) {
    if (region.kind === 'dong') {
      (adminByArea[region.area] ??= []).push(region);
      (adminByDistrict[region.guCode] ??= []).push(region);
      continue;
    }
    if (region.kind !== 'gu') continue;
    (districtsByArea[region.area] ??= []).push(region);
    if (region.area !== '41') continue;
    const code = region.code.slice(0, 4);
    if (!cities.has(code)) {
      const name = region.name.match(/^(.+?시)\s*.+구$/)?.[1] || region.name;
      cities.set(code, {code, name, districts:[]});
    }
    cities.get(code).districts.push(region);
  }
  for (const region of legalRegions) {
    (legalByArea[region.area] ??= []).push(region);
    (legalByDistrict[region.guCode] ??= []).push(region);
  }
  for (const list of Object.values(districtsByArea)) list.sort((a,b) => a.code.localeCompare(b.code));
  return {districtsByArea, adminByArea, adminByDistrict, legalByArea, legalByDistrict,
    cities:[...cities.values()].sort((a,b) => a.name.localeCompare(b.name, 'ko'))};
}
