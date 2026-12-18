/*! Copyright (c) 2016 Tony Kuzub, contributor and maintainer (i@like.audio). Licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Ward-Beck Systems is a trademark (Ward-Beck.com - Ward-Beck.ca). */
/**
 * M752R (TC-R), the timecode reader: any flow in, the timecode and the bits of each word out.
 *
 * Why: the user asked for it (user, 2026-12-06: "a time code reader and decoder … an audio receiver that has a list
 * of started LTC and a few audio inputs … listen to LTC and decode and decipher the bits that make it work").
 * Why a separate file: TC-R is one module, apart from the TCG modules (index.ts). index.ts calls `tcrHtml`,
 * `paintTcr`, `runTcr` and `tcrExtra`.
 *
 *   RECEIVER   A red pick: the started LTC generators first, then each other flow.
 *   timecode   What it reads, on green dot matrix. Lamps: LOCK (a word in the last ¼ s), DF, CF (colour frame),
 *              PAR (an even number of zeros).
 *   RATE       The rate that the labels and the drop flag tell. USER: the eight user-bit groups (hex).
 *   RECEIVER 2 A second receiver, its timecode and LOCK lamp (user, 2026-12-10: "a second receiver and an offset
 *              calculated"), and OFFSET: B − A in frames above milliseconds (the compare of the Tap: reader.rs).
 *   TCRC       The compare in its own window: both timecodes, the difference between them as a number, their levels
 *              (/tcrc).
 *   POP OUT    The reader alone in its own window, one big dot-matrix screen that scales (/tcr, tcr-page.ts).
 *   AUDIO      What it hears (user, 2026-12-06: "an audio vu meter as well displaying the raw audio data pcm"): the
 *              level, an RMS bar and a peak tick on −60 … 0 dBFS, above a scope of the last 480 samples (10 ms at
 *              48 kHz: the biphase square wave). Only on its circuit board: hold TC-R (the model number) to open it (user, 2026-12-06: "this is not really needed … if the user touches the TCR and
 *              goes deep into the circuit weeds").
 *   BITS       The 80 bits of the last word, five rows of 16, bit 0 top left: lit = 1. The sync word (the last row)
 *              is amber.
 * The Tap decodes (LTC.WBSps.ca/rust reader.rs, wbs_generators::ltc::Decoder). This file draws what it tells.
 */

import { racks } from '../../src/audio/engine/racks';
import type { Extra } from '../../src/modules/board-parts';
import { setDotName } from '../../src/views/xtm/lib/dot-name';
import { ltc, tcText, tcSplitHtml, paintTcSplit, RATES, label, daySecOf, readerOf, compareText, type Rate } from './ltc';

/** Escapes text for HTML. Why: flow labels go into innerHTML. */
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/**
 * Gives the RECEIVER pick of receiver `i`: the started LTC first, then the other flows.
 *
 * Why: the user picks what TC-R reads. It is exported, because the CPU card of the M4000 picks its two receivers from
 * the same list.
 */
export function pick(i = 0): string {
  const r = readerOf(ltc.state, i), cur = r?.source ?? '';
  const started = new Set(ltc.state?.rates.flatMap((x) => x.gens.filter((g) => g.active).map((g) => g.flow_id)) ?? []);
  for (const k of [ltc.state?.skotel, ltc.state?.skotel2]) if (k?.active) started.add(k.flow_id); // Each SKOTEL TCG-80, while its POWER is on.
  const flows = racks.flows;
  // The LTC of any other module (wbs-ltc-…, not one of these generators: UDT-A / UDT-B of the UP/DOWN TIMER …)
  // while its flow is there (user, 2026-12-12: "the UDT should output itself like the other tcg").
  const mine = new Set(ltc.state?.rates.flatMap((x) => x.gens.map((g) => g.flow_id)) ?? []);
  for (const k of [ltc.state?.skotel, ltc.state?.skotel2]) if (k) mine.add(k.flow_id);
  for (const f of flows) if (f.id.startsWith('wbs-ltc-') && !mine.has(f.id)) started.add(f.id);
  const opt = (id: string, label: string) => `<option value="${esc(id)}"${id === cur ? ' selected' : ''}>${esc(label)}</option>`;
  const ltcs = flows.filter((f) => started.has(f.id)).map((f) => opt(f.id, f.label)).join('');
  const rest = flows.filter((f) => !f.id.startsWith('wbs-ltc-')).map((f) => opt(f.id, `${f.label} (${f.channels})`)).join('');
  const lost = cur && !flows.some((f) => f.id === cur) ? opt(cur, r?.label || cur) : '';
  // A Tap from before TC-R answers /api/ltc without a reader. It cannot receive (install the new Tap).
  const old = ltc.online && !r;
  const off = !ltc.online ? ' disabled title="Start the Ward-Beck Audio Tap: it reads the timecode"' : old ? ' disabled title="This Ward-Beck Audio Tap has no M752R: install the new one (linux/install.sh)"' : '';
  return `<select class="ltc-rx" data-ltc-rx="${i}" aria-label="M752R receiver ${i + 1}"${off}>
    ${!ltc.online || old ? `<option value="">${!ltc.online ? 'no TAP' : 'UPDATE TAP'}</option>` : ''}${lost}${ltcs ? `<optgroup label="LTC (started)">${ltcs}</optgroup>` : ''}${rest ? `<optgroup label="AUDIO">${rest}</optgroup>` : ''}</select>`;
}

/** Gives one lamp with its legend. Why: TC-R has the lamps LOCK, DF, CF, PAR and LOCK 2. */
const lamp = (key: string, name: string, title: string) =>
  `<span class="tcr-lamp"><i class="ir-led ir-led-green" data-tcr-lamp="${key}" title="${title}"></i><b>${name}</b></span>`;

/**
 * Gives the path of bit `i` in the bit grid (five rows of 16 dots).
 *
 * Why: the grid is four paths (off, lit, the sync row off and lit). A word changes four attributes, not 80 dots
 * (user, 2026-12-06: "this is an illustration … display less").
 */
const dot = (i: number) => { const x = 4 + (i % 16) * 7, y = 4 + Math.floor(i / 16) * 7; return `M${x - 2.3} ${y}a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0 -4.6 0`; };
/** Gives the empty bit grid. Why: `paintBits` fills its four paths. */
function bitsSvg(): string {
  return `<svg class="tcr-bits" viewBox="0 0 113 36" role="img" aria-label="the 80 bits of the word read">${['off', 'on', 'sync', 'sync on'].map((c) => `<path class="${c}" d=""/>`).join('')}</svg>`;
}
/** Draws the 80 bits of a word into the grid, when they changed. Why: BITS shows the last word read. */
function paintBits(svg: Element | null, bits: string): void {
  if (!svg || (svg as SVGElement).dataset.bits === bits) return;
  (svg as SVGElement).dataset.bits = bits;
  const d = ['', '', '', ''];
  for (let i = 0; i < 80; i++) d[(i >= 64 ? 2 : 0) + (bits[i] === '1' ? 1 : 0)] += dot(i);
  svg.querySelectorAll('path').forEach((p, k) => p.setAttribute('d', d[k]!));
}

/**
 * The anchor of each receiver: the last word read, its rate and the time it came.
 *
 * Why: the timecode runs on here between the reads (user, 2026-12-06: "slow down… predict the loop"). The last word
 * read anchors the count. Each frame shows the label that it predicts. A read more than two frames from the
 * prediction sets a new anchor. The illustrations (the bits, the scope) change one time each second: ten words of
 * the same are good.
 */
const anchors: ({ rate: Rate; sec: number; at: number } | null)[] = [null, null];
/** The raw audio on the circuit board of TC-R (hold the model number): what receiver 1 hears. */
export const tcrExtra = (): Extra => ({
  parts: () => ({ circuit: `<div class="tcr-mod tcr-weeds"><div class="ir-deep-graph"><b>AUDIO</b><em>THE LAST 480 SAMPLES</em></div>
      <svg class="tcr-scope" viewBox="0 0 480 100" preserveAspectRatio="none" role="img" aria-label="the raw PCM: the last 480 samples"><line x1="0" y1="50" x2="480" y2="50" class="axis"/><polyline data-tcr-scope points=""/></svg>
      <div class="tcr-level" title="level: RMS bar, peak tick (−60 … 0 dBFS)"><i class="tcr-rms" data-tcr-rms></i><i class="tcr-pk" data-tcr-pk></i></div>
      <div class="tcr-scale"><span>-60</span><span>-40</span><span>-20</span><span>-6</span><span>0</span></div></div>` }),
  paint: paintAudio,
});
/** When the scope was drawn. Why: it changes one time each second (a word is the same as the next). */
let scopeAt = 0;
/** Draws the raw audio: the level on −60 … 0 dBFS, and the samples as a trace (full scale = the box). */
function paintAudio(root: Element): void {
  const r = ltc.state?.reader;
  const pos = (db: number | undefined) => `${Math.max(0, Math.min(100, (((db ?? -120) + 60) / 60) * 100)).toFixed(1)}%`;
  root.querySelector<HTMLElement>('[data-tcr-rms]')?.style.setProperty('width', pos(r?.rms_dbfs));
  root.querySelector<HTMLElement>('[data-tcr-pk]')?.style.setProperty('left', pos(r?.peak_dbfs));
  const line = root.querySelector('[data-tcr-scope]'), t = performance.now();
  if (!line || (t - scopeAt < 1000 && line.getAttribute('points'))) return;
  scopeAt = t;
  line.setAttribute('points', (r?.scope ?? []).map((v, i) => `${i},${(50 - v * 48).toFixed(1)}`).join(' '));
}
/** The time of the last draw of the bits and the scope. Why: they change only one time each second. */
let slowAt = 0;

/** Gives the HTML of the TC-R module. Why: index.ts puts it last in the rack. */
export function tcrHtml(): string {
  return `<section class="wbs-mod ltc-mod tcr-mod" aria-label="M752R Timecode Reader" title="M752R: reads SMPTE LTC from any flow and shows the bits of each word">
    <div class="wbs-mod-top"><span>WBS</span><i class="wbs-screw"></i><span>M752R</span></div>
    <div class="wbs-mod-grp tcr-grp"><div class="ltc-legend">RECEIVER</div>${pick()}</div>
    <div class="wbs-mod-grp tcr-grp"><div class="ltc-legend">TIMECODE</div>${tcSplitHtml('data-tcr="tc"')}
      <div class="tcr-lamps">${lamp('lock', 'LOCK', 'a word read in the last quarter second')}${lamp('drop', 'DF', 'drop frame (bit 10)')}${lamp('colour', 'CF', 'colour frame (bit 11)')}${lamp('parity', 'PAR', 'an even number of zeros: the phase correction bit right')}</div></div>
    <div class="wbs-mod-grp tcr-grp"><div class="ltc-legend">RECEIVER 2</div>${pick(1)}${tcSplitHtml('data-tcr="tc2"')}
      <div class="tcr-lamps">${lamp('lock2', 'LOCK', 'receiver 2: a word read in the last quarter second')}</div>
      <div class="ltc-legend">OFFSET  2 - 1</div><span class="dm-name" data-tcr="off" style="--dm-cols:8" title="receiver 2 less receiver 1, frames at receiver 1's rate"></span><span class="dm-name" data-tcr="offms" style="--dm-cols:9" title="the same in milliseconds"></span></div>
    <div class="wbs-mod-grp tcr-grp"><div class="ltc-legend">RATE</div><span class="dm-name" data-tcr="rate" style="--dm-cols:8"></span>
      <div class="ltc-legend">USER BITS</div><span class="dm-name" data-tcr="user" style="--dm-cols:8"></span></div>
    <div class="wbs-mod-grp tcr-grp"><div class="ltc-legend">BITS</div>${bitsSvg()}</div>
    <div class="wbs-mod-grp tcr-grp tcr-pops"><button type="button" class="wbs-key tcr-pop" data-tcr-pop title="M752R in its own window: a big dot-matrix screen that scales (the address /tcr)">POP OUT</button>
      <button type="button" class="wbs-key tcr-pop" data-tcr-pop="tcrc" title="TCRC, the compare, in its own window: both timecodes, the difference between them, their levels (the address /tcrc)">TCRC</button></div>
    <div class="wbs-mod-does">Timecode Reader</div>
  </section>`;
}

/** The screen key of each receiver. Why: receiver 1 and receiver 2 have their own timecode screens. */
const TC_KEY = ['tc', 'tc2'];
/**
 * Sets the anchor of receiver `i` from the last read. A read more than two frames from the prediction sets a new
 * anchor. Without lock, it shows the last label in red.
 *
 * Why: `runTcr` counts on from the anchor at each frame.
 */
function anchorOf(root: Element, i: number): void {
  const r = readerOf(ltc.state, i), on = !!r?.locked;
  const rate = RATES.find((x) => x.name === r?.rate);
  if (on && rate && r?.tc) {
    const sec = daySecOf(rate, r.tc), now = performance.now(), a = anchors[i];
    const guess = a && a.rate === rate ? a.sec + (now - a.at) / 1000 : NaN;
    if (!(Math.abs(guess - sec) < (2 * rate.den) / rate.num)) anchors[i] = { rate, sec, at: now };
  } else {
    anchors[i] = null;
    paintTcSplit(root.querySelector(`[data-tcr="${TC_KEY[i]}"]`), r?.tc ? tcText(r.tc, parseFloat(r.rate ?? '') || 0, !!r.drop) : '--:--:--:--', 'red');
  }
}

/** Draws what the Tap read: the anchors, the offset, RATE, USER, the lamps, the level, the scope and the bits.
 *
 * Why: index.ts calls it when a new reply of the Tap comes.
 */
export function paintTcr(root: Element): void {
  const r = ltc.state?.reader;
  const on = !!r?.locked;
  anchorOf(root, 0);
  anchorOf(root, 1);
  const o = compareText(ltc.state?.compare), oink = ltc.state?.compare?.locked ? 'green' : 'red';
  setDotName(root.querySelector('[data-tcr="off"]'), ltc.online && !ltc.state?.reader2 ? 'OLD TAP' : o.f, 8, ltc.online && !ltc.state?.reader2 ? 'yellow' : oink);
  setDotName(root.querySelector('[data-tcr="offms"]'), o.ms || '-', 9, oink);
  const old = ltc.online && !r;
  setDotName(root.querySelector('[data-tcr="rate"]'), old ? 'OLD TAP' : r?.rate ?? (r?.source ? 'NO LTC' : '-'), 8, old ? 'yellow' : 'green');
  setDotName(root.querySelector('[data-tcr="user"]'), r?.user ?? '--------', 8, 'green');
  const lit: Record<string, boolean> = { lock: on, lock2: !!ltc.state?.reader2?.locked, drop: on && !!r?.drop, colour: on && !!r?.colour, parity: on && !!r?.parity_ok };
  root.querySelectorAll<HTMLElement>('[data-tcr-lamp]').forEach((l) => l.classList.toggle('lit', lit[l.dataset.tcrLamp!]));
  const t = performance.now();
  if (on && t - slowAt < 1000 && root.querySelector('.tcr-bits')?.hasAttribute('data-bits')) return;
  slowAt = t;
  paintBits(root.querySelector('.tcr-bits'), on ? r?.bits ?? '' : '');
}

/** Draws the predicted label of each receiver at each frame (only the half that changed). Why: the timecode runs live. */
export function runTcr(root: Element): void {
  anchors.forEach((a, i) => {
    if (!a) return;
    const sec = a.sec + (performance.now() - a.at) / 1000;
    paintTcSplit(root.querySelector(`[data-tcr="${TC_KEY[i]}"]`), label(a.rate, ((sec % 86400) + 86400) % 86400), 'green');
  });
}
