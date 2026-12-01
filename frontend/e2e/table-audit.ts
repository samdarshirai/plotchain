// Shared by the table specs. Runs in the page, so each function must stay self-contained (page.evaluate serialises it).

// True when, below 1200px, the page has a visible table that is meant to make the PAGE scroll sideways
// (and pinch-zoom) instead of scrolling inside a box. Dialogs/popups, card tables and `data-scroll` tables stay display:block and are exempt.
export function zoomableTable(): boolean {
  if (!matchMedia('(max-width: 1199px)').matches) return false;
  return Array.from(document.querySelectorAll('table')).some(t => (t as HTMLElement).offsetParent && !t.hasAttribute('data-scroll') && getComputedStyle(t).display === 'table' && !t.closest('[hidden]'));
}

// Both measuring helpers first wait for the web fonts (Google Fonts, display=swap): until they arrive text is in
// the fallback font, and CI's Linux fallback (DejaVu Sans) is ~18% wider, which made desktop tables overflow on a first try.

// Sideways page overflow in px; 0 when the page is allowed to scroll sideways (see zoomableTable).
export async function pageOverflow(): Promise<number> {
  await document.fonts.ready;
  const d = document.documentElement;
  const zoomable = matchMedia('(max-width: 1199px)').matches
    && Array.from(document.querySelectorAll('table')).some(t => (t as HTMLElement).offsetParent && !t.hasAttribute('data-scroll') && getComputedStyle(t).display === 'table');
  return zoomable ? 0 : d.scrollWidth - d.clientWidth;
}

// Returns one message per broken rule.
export async function audit(): Promise<string[]> {
  await document.fonts.ready;
  const bad: string[] = [];
  const phone = matchMedia('(max-width: 1199px)').matches; // not innerWidth: that is the window width under mobile emulation
  const container = (t: Element) => {
    let el = t.parentElement;
    while (el && ['inline', 'contents'].includes(getComputedStyle(el).display)) el = el.parentElement;
    return el;
  };
  let zoomable = false;
  document.querySelectorAll('table').forEach((t, i) => {
    if (!(t as HTMLElement).offsetParent) return; // hidden
    const name = `table#${i}(${t.className || 'plain'})`;
    if (phone && !t.hasAttribute('data-scroll') && getComputedStyle(t).display === 'table') { // card and overlay tables stay display:block
      // Phones: the table keeps its natural width and the page scrolls; nothing may hide part of it.
      zoomable = true;
      if (getComputedStyle(t).display !== 'table') bad.push(`${name}: scrolls inside itself instead of the page`);
      const right = t.getBoundingClientRect().right;
      for (let el = t.parentElement; el && el !== document.body; el = el.parentElement) {
        if (getComputedStyle(el).overflowX !== 'visible' && el.getBoundingClientRect().right < right - 1) bad.push(`${name}: clipped by .${el.className}`);
      }
      return;
    }
    const c = container(t);
    if (c && c.scrollWidth > c.clientWidth + 1) bad.push(`${name}: container ${c.scrollWidth} > ${c.clientWidth}`);
    for (let el = t.parentElement; el && el !== document.body; el = el.parentElement) {
      const ox = getComputedStyle(el).overflowX;
      if ((ox === 'auto' || ox === 'scroll') && el.scrollWidth > el.clientWidth + 1) bad.push(`${name}: scrolls inside .${el.className}`);
    }
    // Desktop: the table itself must fit.
    if (!phone && !t.hasAttribute('data-scroll') && t.scrollWidth > t.clientWidth + 1) bad.push(`${name}: table ${t.scrollWidth} > ${t.clientWidth}`);
  });
  const d = document.documentElement;
  if (d.scrollWidth > d.clientWidth && !zoomable) bad.push(`page ${d.scrollWidth} > ${d.clientWidth}`);
  return bad;
}
