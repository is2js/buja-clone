import { clinicJson, isPilotDistrict } from './clinic-data.js';
import markup from './clinic-licensing.html?raw';

export function installClinicLicensing(Alpine) {
  const host = document.querySelector('[data-clinic-licensing]');
  if (!host) return;
  host.innerHTML = markup;
  Alpine.data('clinicLicensing', () => ({
    licensingState: 'idle',
    licensingSnapshot: null,
    isLicensingDistrict: isPilotDistrict,
    async loadLicensing() {
      if (this.licensingState === 'loading' || this.licensingState === 'ready') return;
      this.licensingState = 'loading';
      try {
        this.licensingSnapshot = await clinicJson('licensing.json');
        this.licensingState = 'ready';
      } catch {
        this.licensingState = 'error';
      }
    },
    licensingSource(code, kind) {
      const sourceId = this.licensingSnapshot?.districts[code]?.source;
      if (kind === 'hospital' || kind === 'koreanHospital') {
        return sourceId === 'seoul' ? this.licensingSnapshot.sources.seoulHospital : null;
      }
      return this.licensingSnapshot?.sources[sourceId];
    },
    licensingYears(code, kind) {
      const years = this.licensingSnapshot?.districts[code]?.years || {};
      const cutoff = this.licensingSource(code, kind)?.asOf || '';
      return Object.entries(years).sort(([a],[b]) => b.localeCompare(a)).flatMap(([year, groups]) => {
        if (!Object.hasOwn(groups, kind)) return [];
        const partial = cutoff.startsWith(year) && !cutoff.endsWith('12-31');
        const period = partial ? year+'년 '+Number(cutoff.slice(5,7))+'월 '+Number(cutoff.slice(8,10))+'일까지' : year+'년 전체';
        return [{year,period,...groups[kind]}];
      });
    },
  }));
}
