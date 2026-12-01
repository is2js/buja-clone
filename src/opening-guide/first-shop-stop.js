import {distanceMeters} from '../walking.js';
import {loadShopAreas} from './shop-areas.js';

const directions = ['북쪽','북동쪽','동쪽','남동쪽','남쪽','남서쪽','서쪽','북서쪽'];
const number = new Intl.NumberFormat('ko-KR');

function directionFrom([lng,lat], point) {
  const east = (point[0] - lng) * Math.cos(lat * Math.PI / 180);
  const angle = Math.atan2(east, point[1] - lat);
  return directions[(Math.round(angle / (Math.PI / 4)) + 8) % 8];
}

export function firstShopStop(load = loadShopAreas) {
  let wanted = null, started = null, visible = false, observer;
  async function update(component) {
    if (!visible || !wanted || started === wanted) return;
    const request = started = wanted;
    try {
      const {areas, cellMeters, asOf} = await load(request.id, request.radius);
      if (wanted !== request) return;
      const source = '소상공인시장진흥공단 ' + asOf + ' 기준';
      if (!areas.length) {
        component.stopSummary = '선택한 반경의 등록 업소가 0곳입니다. ' + source;
        return;
      }
      let best, nearest = Infinity;
      for (const area of areas) {
        const meters = distanceMeters(request.center, area.coordinate);
        if (!best || area.count > best.count || (area.count === best.count && meters < nearest)) {
          best = area;
          nearest = meters;
        }
      }
      const location = nearest < 1 ? '기준점 바로 옆' :
        '기준점에서 ' + directionFrom(request.center, best.coordinate) + ' 직선 ' + number.format(Math.round(nearest)) + 'm';
      const mix = best.mix.slice(0,2).map(item => item.name + ' ' + number.format(item.count) + '곳');
      component.stopSummary = location + '에 있는 ' + cellMeters + 'm 격자에 등록 업소가 가장 많습니다. ' +
        '업소 ' + number.format(best.count) + '곳 중 ' + mix.join(' · ') + '. ' + source;
      component.stopId = best.id;
    } catch {
      if (wanted !== request) return;
      started = null;
      component.stopSummary = '상권 자료를 불러오지 못해 첫 방문 구간을 확인할 수 없습니다.';
    }
  }
  return {
    stopSummary:'선택한 반경의 상권을 확인하는 중입니다.', stopId:null,
    init() {
      if (typeof IntersectionObserver === 'undefined') {
        visible = true;
        update(this);
        return;
      }
      observer = new IntersectionObserver(entries => {
        visible = entries.some(entry => entry.isIntersecting);
        update(this);
      });
      observer.observe(this.$el);
    },
    selectShopStop(site, radius) {
      if (wanted?.id === site.id && wanted.radius === radius) return;
      wanted = {id:site.id, radius, center:[...site.coordinate]};
      this.stopId = null;
      this.stopSummary = '선택한 반경의 상권을 확인하는 중입니다.';
      return update(this);
    },
    destroy() { wanted = started = null; observer?.disconnect(); },
  };
}
