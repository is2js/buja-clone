import updates from './clinic-directory-updates.json' with {type:'json'};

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
