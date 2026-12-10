/*! Copyright (c) 2016 Tony Kuzub, contributor and maintainer (i@like.audio). Licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Ward-Beck Systems is a trademark (Ward-Beck.com - Ward-Beck.ca). */
/**
 * TC-R popped out (user, 2026-12-06: "a pop out for the TCR … so it can be displayed in a url with a large scalable
 * dot matrix"): `/tcr` (or `?tcr`) is the console's address with nothing but what TC-R reads, one dot-matrix screen as wide as the
 * window (an SVG: it scales to any size, a wall display or a corner of a monitor), green while it reads, red when
 * the timecode is lost; the rate and the source small under it, fading after 30 s. Without a TAP: UTC at 100 fps
 * from this computer's clock. The skin from the address or the last one used.
 *
 * Polled from the TAP (/api/ltc) fifty times a second while the page shows; the TC-R module's POP OUT key opens it.
 */

import { dotNameSvg } from '../../src/views/xtm/lib/dot-name';
import { ltc, tcText, label, RATES } from './ltc';

const R100 = RATES.find((x) => x.key === '100')!;

/** a screen exactly as wide as its text (so the window's width is all letters) */
const face = (t: string, ink: 'green' | 'red') => dotNameSvg(t, Math.max(1, t.length), ink);

/** the address …/tcr (user, 2026-12-06: "should be https://ward-beck.ca/tcr"); ?tcr still works */
export const TCR_PAGE = /\/tcr\/?$/.test(location.pathname) || new URLSearchParams(location.search).has('tcr');

/** Take the whole page for the big reader (instead of the console). */
export function mountTcrPage(): void {
  document.title = 'TC-R · XTM';
  document.documentElement.classList.add('tcr-page-on');
  const el = document.createElement('main');
  el.className = 'tcr-page';
  el.innerHTML = `<div class="tcr-page-tc" aria-live="off"></div><div class="tcr-page-sub"></div>`;
  document.body.replaceChildren(el);
  ltc.watch(el);
  const tcEl = el.querySelector<HTMLElement>('.tcr-page-tc')!, subEl = el.querySelector<HTMLElement>('.tcr-page-sub')!;
  let shown = '', sub = '';
  let subAt = 0;
  const draw = () => {
    const r = ltc.state?.reader;
    const fmt = (t: string) => tcText(t, parseFloat(r?.rate ?? '') || 0, !!r?.drop);
    // no TAP: UTC from this computer's clock at 100 fps (user, 2026-12-06: "without a tap should display UTC")
    const tc = !ltc.online || !r ? label(R100, ((Date.now() / 1000) % 86400 + 86400) % 86400)
      : r.tc ? fmt(r.tc) : r.source ? 'NO LTC' : 'NO SOURCE';
    const ink = !ltc.online || !r || r.locked ? 'green' : 'red';
    const key = `${tc}|${ink}`;
    if (key !== shown) { shown = key; tcEl.innerHTML = face(tc, ink); tcEl.title = tc; }
    const s = !ltc.online || !r ? 'UTC · 100 FPS' : r.label ? `${r.label}${r.rate ? ` · ${r.rate} fps` : ''}` : '';
    if (s !== sub) { sub = s; subAt = performance.now(); subEl.innerHTML = s ? face(s.toUpperCase(), ink) : ''; }
    // the source line fades away after 30 s the same (user, 2026-12-06: "fade the LTC 100 UTC 100 FPS after 30
    // seconds"); a change brings it back
    subEl.classList.toggle('faded', performance.now() - subAt > 30000);
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
}

/** Open the pop-out in its own window. */
export function popOutTcr(): void {
  const url = location.pathname.replace(/[^/]*$/, '') + 'tcr';
  const w = window.open(url, 'xtm-tcr', `popup,width=${Math.min(screen.availWidth, 1400)},height=420`);
  w?.focus();
}
