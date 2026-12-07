export const tracks = [
  {id:'shin', label:'신분당선'},
  {id:'suin', label:'수인분당선'},
  {id:'daejang', label:'판교대장동'},
];

export function makeStudyScope(anchors, clinics) {
  const ids = new Map(tracks.map(track => [track.id, new Set(anchors.filter(a =>
    track.id === 'daejang' ? a.id === 'daejang' : a.lines.includes(track.label)).map(a => a.id))]));
  const cached = new Map();
  function onTrack(track, anchorId) {
    return track === 'all' || Boolean(ids.get(track)?.has(anchorId));
  }
  function match(clinic, track, anchorId = 'all') {
    return clinic?.anchors.find(a => onTrack(track, a.id) && (anchorId === 'all' || anchorId === a.id));
  }
  function rows(track, anchorId, radius) {
    const key = [track,anchorId,radius].join('/');
    if (!cached.has(key)) cached.set(key, clinics.filter(clinic => match(clinic,track,anchorId)?.meters <= radius));
    return cached.get(key);
  }
  function preferredTrack(anchorId) {
    return tracks.find(track => ids.get(track.id).has(anchorId))?.id;
  }
  return {onTrack,match,rows,preferredTrack};
}
