import updates from './clinic-directory-updates.json' with {type:'json'};
import {distanceMeters} from './walking.js';

// A later quarterly release supersedes individually checked records, including closures.
function pendingUpdates(snapshotRows, snapshotAsOf) {
  if (!snapshotAsOf) return [];
  return updates.filter(row => row.openedOn > snapshotAsOf &&
    !snapshotRows.some(existing => existing.id === row.id));
}

export function directoryFacilities(snapshotRows, snapshotAsOf) {
  const additions = pendingUpdates(snapshotRows, snapshotAsOf);
  return additions.length ? [...snapshotRows, ...additions] : snapshotRows;
}

export function siteDirectory(site, snapshotAsOf, radius) {
  const additions = pendingUpdates(site.nearby, snapshotAsOf).flatMap(row => {
    const distance = distanceMeters(site.coordinate, row.coordinate);
    return distance <= radius ? [{...row, meters:Math.round(distance)}] : [];
  });
  return additions.length
    ? [...site.nearby, ...additions].sort((a,b) => a.meters - b.meters || a.name.localeCompare(b.name,'ko'))
    : site.nearby;
}
