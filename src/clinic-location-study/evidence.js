import snapshot from './study.json' with {type:'json'};

export const study = snapshot;

export function clinicsFor(anchorId, radius = 1000) {
  const all = !anchorId || anchorId === 'all';
  return study.clinics.filter(clinic => clinic.anchors.some(link =>
    (all || link.id === anchorId) && link.meters <= radius));
}
