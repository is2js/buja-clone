// Preserve the shared candidate query (also on reload) when switching between the reader and the map.
export function showGuideSection(id) {
  const section = document.getElementById(id);
  if (!section) return;
  const url = new URL(window.location.href);
  url.hash = id;
  history.replaceState(history.state, '', url);
  const heading = id === 'analysis'
    ? section.querySelector('#site-reader h2')
    : section.querySelector('h2, h3');
  if (heading) {
    heading.tabIndex = -1;
    heading.focus({preventScroll:true});
  }
  section.scrollIntoView({block:'start'});
}

export function sameGuideHash(event) {
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return false;
  const href = event.target.closest?.('a[href^="#"]')?.getAttribute('href');
  return Boolean(href && href === window.location.hash);
}

export function followGuideHash(onTarget) {
  const section = document.getElementById(window.location.hash.slice(1));
  if (!section) return;
  onTarget?.(section.id);
  for (let element = section; element; element = element.parentElement) {
    if (element instanceof HTMLDetailsElement) element.open = true;
  }
  if (section.matches('regional-visit-book, regional-comparison[mode="scenario"]')) {
    const disclosure = section.querySelector(':scope > details');
    if (disclosure) disclosure.open = true;
  }
  if (section.id === 'lease-break-even') section.openCalculator?.();
  requestAnimationFrame(() => {
    if (window.location.hash === '#'+section.id) section.scrollIntoView({block:'start',behavior:'instant'});
  });
}
