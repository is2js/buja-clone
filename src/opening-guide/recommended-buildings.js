import {guideRadii} from './radii.js';

export function selectRecommendedBuildings(data, siteId, radius) {
  if (!guideRadii.includes(radius)) throw new Error('지원하는 임장 반경을 선택해 주세요.');
  const ring = Object.hasOwn(data.sites, siteId) && data.sites[siteId][radius];
  if (!ring) throw new Error('후보지의 추천 건물 자료를 찾을 수 없습니다.');
  return {...ring, sources: data.sources};
}

export async function loadRecommendedBuildings(siteId, radius) {
  const {default: data} = await import('./recommended-building-data.json');
  return selectRecommendedBuildings(data, siteId, radius);
}
