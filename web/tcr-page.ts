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
import { ltc, tcText, label, RATES, readerOf, compareText } from './ltc';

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

/** Open the pop-out in its own window: TC-R, or TCRC (the compare). */
export function popOutTcr(compare = false): void {
  const url = location.pathname.replace(/[^/]*$/, '') + (compare ? 'tcrc' : 'tcr');
  const w = window.open(url, compare ? 'xtm-tcrc' : 'xtm-tcr', `popup,width=${Math.min(screen.availWidth, 1600)},height=${compare ? 520 : 420}`);
  w?.focus();
}

/**
 * TCRC, the timecode reader compare (user, 2026-12-10: "a separate pop out called TCRC … that takes 2 time codes and
 * displays them and then displays the difference in the middle as a number"; "and possibly a VU meter"): `/tcrc`,
 * RECEIVER 1 left, RECEIVER 2 right, each its big dot-matrix timecode, its source and its level (an LTC level bar,
 * RMS and peak on −60 … 0 dBFS); between them B − A in frames (at A's rate) over milliseconds, worked out in the TAP
 * from where each word ended in its own samples. Green while both read, red when one is lost.
 */
export const TCRC_PAGE = /\/tcrc\/?$/.test(location.pathname) || new URLSearchParams(location.search).has('tcrc');

export function mountTcrcPage(): void {
  document.title = 'TCRC · XTM';
  document.documentElement.classList.add('tcr-page-on');
  const el = document.createElement('main');
  el.className = 'tcrc-page';
  const side = (i: number) => `<section class="tcrc-side"><div class="tcrc-name">${face(i ? 'RECEIVER 2' : 'RECEIVER 1', 'green')}</div>
    <div class="tcrc-tc" data-tcrc-tc="${i}"></div><div class="tcrc-src" data-tcrc-src="${i}"></div>
    <div class="tcrc-vu" title="LTC level: RMS bar, peak tick (−60 … 0 dBFS)"><i class="tcrc-rms" data-tcrc-rms="${i}"></i><i class="tcrc-pk" data-tcrc-pk="${i}"></i></div>
    <div class="tcrc-scale"><span>-60</span><span>-40</span><span>-20</span><span>-6</span><span>0</span></div></section>`;
  el.innerHTML = `${side(0)}<section class="tcrc-mid"><div class="tcrc-name">${face('B - A', 'green')}</div><div class="tcrc-f"></div><div class="tcrc-ms"></div></section>${side(1)}`;
  document.body.replaceChildren(el);
  ltc.watch(el);
  const shown = new Map<Element, string>();
  const put = (e: Element | null, t: string, ink: 'green' | 'red') => {
    if (!e) return;
    const k = `${t}|${ink}`;
    if (shown.get(e) !== k) { shown.set(e, k); e.innerHTML = t ? face(t, ink) : ''; (e as HTMLElement).title = t; }
  };
  const pos = (db: number | undefined) => `${Math.max(0, Math.min(100, (((db ?? -120) + 60) / 60) * 100)).toFixed(1)}%`;
  const draw = () => {
    for (const i of [0, 1]) {
      const r = readerOf(ltc.state, i);
      const tc = !ltc.online ? 'NO TAP' : !r ? 'OLD TAP' : r.tc ? tcText(r.tc, parseFloat(r.rate ?? '') || 0, !!r.drop) : r.source ? 'NO LTC' : 'NO SOURCE';
      put(el.querySelector(`[data-tcrc-tc="${i}"]`), tc, r?.locked ? 'green' : 'red');
      put(el.querySelector(`[data-tcrc-src="${i}"]`), r?.label ? `${r.label}${r.rate ? ` · ${r.rate}` : ''}`.toUpperCase() : '', r?.locked ? 'green' : 'red');
      el.querySelector<HTMLElement>(`[data-tcrc-rms="${i}"]`)?.style.setProperty('width', pos(r?.rms_dbfs));
      el.querySelector<HTMLElement>(`[data-tcrc-pk="${i}"]`)?.style.setProperty('left', pos(r?.peak_dbfs));
    }
    const c = ltc.state?.compare, o = compareText(c), ink = c?.locked ? 'green' : 'red';
    put(el.querySelector('.tcrc-f'), ltc.online && ltc.state?.reader2 ? o.f : ltc.online ? 'UPDATE TAP' : 'NO TAP', ink);
    put(el.querySelector('.tcrc-ms'), o.ms, ink);
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
}
