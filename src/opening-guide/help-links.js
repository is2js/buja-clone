import {guideRadii} from './radii.js';

const sections = new Set(['ranking','analysis','site-reader','nearby-institutions','companion-tour','field-map','compare','room-notebook','visit']);

function sectionName(value) {
  const name = String(value || '').replace(/^#/, '');
  return sections.has(name) ? name : 'ranking';
}

function selectionParams({site, practice, radius, basis}) {
  const params = new URLSearchParams();
  if (/^[a-z][a-z0-9-]*$/.test(site || '')) params.set('site',site);
  if (['western','korean'].includes(practice)) params.set('practice',practice);
  if (guideRadii.includes(Number(radius))) params.set('radius',String(Number(radius)));
  if (basis==='station') params.set('basis',basis);
  return params;
}

export function helpLink(topic, selection, from) {
  const params = selectionParams(selection);
  params.set('from',sectionName(from));
  params.set('guide',topic);
  return './help/?' + params.toString();
}

export function libraryLinks(search) {
  const params = new URLSearchParams(search);
  const selection = selectionParams(Object.fromEntries(params));
  const from = sectionName(params.get('from'));
  return {
    appHref(anchor) {
      const query = selection.toString();
      return '../' + (query ? '?' + query : '') + '#' + sectionName(anchor || from);
    },
    topicHref(id) {
      const next = new URLSearchParams(selection);
      next.set('from',from);
      next.set('guide',id);
      return '?' + next.toString();
    },
  };
}
