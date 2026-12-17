/*! Copyright (c) 2016 Tony Kuzub, contributor and maintainer (i@like.audio). Licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Ward-Beck Systems is a trademark (Ward-Beck.com - Ward-Beck.ca). */
/**
 * The SKOTEL, an M752G after the SKOTEL TCG-80 N time code generator: the 19" 1 RU face turned on its
 * end, a cream plate, the red skotel badge.
 *
 * Why: the user asked for it (user, 2026-12-08: "module called SKOTEL … this is a TCG80", "it should be made vertical
 * so time set 4 banks of seven segments", "then a wheel set to set the starting time", "so the user can put their
 * thumb wheel out there"). Why a separate file: the TCG-80 is one module with its own state, apart from the TCG rack
 * (index.ts). index.ts calls `skotelHtml`, `paintSkotel` and `wireSkotel`.
 *
 *   HOUR MINUTE SECOND FRAME   Four banks of red seven-segment digits, one above the other. Each bank has its pair of
 *                              thumbwheels beside it (1 … 8 as on the panel). Roll a wheel (scroll, drag, or push its
 *                              top or bottom half) to set the start time.
 *   SET TIME                   Puts the wheels into the counter. The counter starts from them.
 *   RUN / HOLD                 The toggle: counts on from where it is, or holds the frame.
 *   MODE                       The red knob: LINE (30 fps), DROP FRAME (29.97 DF), COLOR TIME (29.97 DF, CL lamp lit).
 *   TIME / DATE / ST309        The three-way bat (user, 2026-12-10: "alternate time / date / ST309 instead of time"):
 *                              what the digits show (the counter runs on below). TIME: the counter. DATE: year, month,
 *                              day. ST309: the eight user-bit groups in the code (group 1 first, as the M752R reads them).
 *                              At DATE and ST309, the Tap writes the date of today and the time zone of this computer
 *                              into the user bits as SMPTE ST 309 (BGF2 set). At TIME, the user bits are empty.
 *   VL                         Lit while it runs (locked to the clock of this computer).
 *   POWER                      Push on / off. The digits are dark when off.
 *
 * The counter runs here, from the clock of this computer, with the label rules of the TCG rack (timecode.ts `label`).
 * localStorage keeps what is set, held and running, so that it comes back after a reload.
 */

import { label, daySecOf, type Rate } from './ltc';
import { tapBase } from '../../src/core/tap-base';

/** The MODE knob: LINE, DROP FRAME, COLOR TIME. Why: the knob, the rate and the Tap use these names. */
type Mode = 'line' | 'drop' | 'color';
/** The modes in the order of the knob. Why: a push on the knob goes to the next mode. */
const MODES: Mode[] = ['line', 'drop', 'color'];
/** The legend of each mode. Why: the knob and its legends show it. */
const MODE_NAME: Record<Mode, string> = { line: 'LINE', drop: 'DROP FRAME', color: 'COLOR TIME' };
/** The rate of LINE (30 fps). Why: the counter uses the label rules of the TCG rack. */
const R30: Rate = { key: '30', model: 'TCG30', num: 30, den: 1, drop: false, name: '30' } as unknown as Rate;
/** The rate of DROP FRAME and COLOR TIME (29.97 DF). Why: the counter uses the label rules of the TCG rack. */
const R29: Rate = { key: '29df', model: 'TCG29', num: 30000, den: 1001, drop: true, name: '29.97 DF' } as unknown as Rate;
/** Gives the rate of a mode. Why: the counter, the wheels and SET TIME need it. */
const rateOf = (m: Mode): Rate => (m === 'line' ? R30 : R29);

/** The highest digit of each wheel: H 2 9, M 5 9, S 5 9, F 2 9. Why: a wheel turns round at this digit. */
const WHEEL_MAX = [2, 9, 5, 9, 5, 9, 2, 9];
/** The legends of the four banks, top to bottom. Why: the face shows one bank for each. */
const BANKS = ['HOUR', 'MINUTE', 'SECOND', 'FRAME'];
/** The localStorage key of the face. Why: the face comes back as it was after a reload. */
const KEY = 'wbs.skotel';
/** The TIME / DATE / ST309 switch. Why: the switch, the digits and the Tap use these names. */
type Show = 'time' | 'date' | 'st309';
/** The positions of the switch, in order. Why: a push goes to the next position. */
const SHOWS: Show[] = ['time', 'date', 'st309'];
/** The legend of each position. Why: the switch shows it. */
const SHOW_NAME: Record<Show, string> = { time: 'TIME', date: 'DATE', st309: 'ST309' };
/** Gives the zone of this computer today, in minutes east of UTC. Why: the Tap writes the zone into the ST 309 user bits. */
const zoneMin = (): number => -new Date().getTimezoneOffset();
/** The wordmark, traced from the panel (user, 2026-12-08: "no trace it again"): the red paint, level, 100 units tall. Why: the logo key shows it. */
const MARK = `<svg class="sk-badge" viewBox="0 0 373 100" role="img" aria-label="time code generator"><text x="186.5" y="88" text-anchor="middle" font-size="100" font-weight="700" letter-spacing="12">TCG</text></svg>`;

/** The state of the face that this browser keeps. Why: the face and the Tap follow it. */
interface State { /** The face in the colours of the theme, not Skotel cream (the logo toggles it). */ themed?: boolean; show: Show; power: boolean; run: boolean; mode: Mode; wheels: number[]; /** Seconds after midnight at `at`. */ from: number; at: number }
/** The state, read from localStorage, else the defaults. Why: the face comes back after a reload. */
const st: State = (() => {
  const d: State = { show: 'time', power: true, run: false, mode: 'line', wheels: [0, 0, 0, 0, 0, 0, 0, 0], from: 0, at: Date.now() };
  try { return { ...d, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return d; }
})();
/**
 * Sends the state of the face to the generator of the Tap (wbs-ltc-skotel), which counts from where the face is now.
 *
 * Why: the user asked for it (user, 2026-12-09: "the SKOTEL TCG80 should be in the LTC list here for the receiver to
 * test it"). An error is ignored: without the Tap, only the face runs.
 */
const tell = () => fetch(`${tapBase()}/api/ltc`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ skotel: { power: st.power, run: st.run, mode: st.mode, from_s: now(), show: st.show, zone_min: zoneMin() } }) }).catch(() => {});
/** Keeps the state and sends it to the Tap. Why: each change of the face calls it. */
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* private window */ } tell(); };

/** Gives the seconds after midnight on the counter now. Why: the digits, RUN and MODE count from it. */
const now = (): number => (((st.run ? st.from + (Date.now() - st.at) / 1000 : st.from) % 86400) + 86400) % 86400;

/** Gives a number as two digits. Why: each bank shows two digits. */
const p2 = (n: number) => String(n).padStart(2, '0');
/**
 * Gives what the digits show at DATE / ST309, as four banks of two digits.
 *
 * Why: at ST309 the face shows the user bits that the Tap writes (UserBits::st309, the same code table).
 */
function dateBanks(show: Show): string[] {
  const t = new Date(), y = t.getFullYear() % 100, m = t.getMonth() + 1, d = t.getDate();
  if (show === 'date') return [p2(y), p2(m), p2(d), ''];
  const z = zoneMin(), h = z / 60;
  const n = z % 60 ? -1 : h === 0 ? 0 : h < 0 && h >= -12 ? -h : h === 13 ? 13 : h >= 1 && h <= 12 ? 26 - h : -1;
  const code = n < 0 ? 0x39 : ((n / 10) | 0) * 16 + (n % 10);
  const g = [d % 10, (d / 10) | 0, m % 10, (m / 10) | 0, y % 10, (y / 10) | 0, code & 15, code >> 4].map((v) => v.toString(16).toUpperCase());
  return [0, 2, 4, 6].map((i) => g[i]! + g[i + 1]!);
}

/** Gives the label that the thumbwheels set, with the hours and frames in their range. Why: SET TIME starts from it. */
function wheelsTc(): string {
  const w = st.wheels.map(String);
  const r = rateOf(st.mode), fps = Math.ceil(r.num / r.den);
  const hh = Math.min(23, +(w[0]! + w[1]!)), ff = Math.min(fps - 1, +(w[6]! + w[7]!));
  return `${String(hh).padStart(2, '0')}:${w[2]}${w[3]}:${w[4]}${w[5]}:${String(ff).padStart(2, '0')}`;
}

/** The digit of the panel (skotel.css style guide §4): seven polygons in a 24 × 33 cell, a … g. Why: the banks draw it. */
const SEGS = {
  a: '4,2 18,2 16,5 6,5', b: '19,3 21,5 20,17 17,15', c: '17,19 20,18 19,30 16,28', d: '4,31 17,31 15,28 6,28',
  e: '2,18 5,19 4,28 1,30', f: '3,5 6,6 5,15 2,17', g: '5,16.5 17,16.5 16,18.5 6,18.5',
} as const;
/** The lit segments of each character (0 … 9, A … F). Why: the banks show digits and hex user bits. */
const LIT: Record<string, string> = {
  '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg',
  A: 'abcefg', B: 'cdefg', C: 'adef', D: 'bcdeg', E: 'adefg', F: 'aefg',
};
/** Gives one digit at `x`. Why: each bank has two digits. */
const digit = (x: number) => `<g transform="translate(${x} 7)">${Object.entries(SEGS).map(([k, p]) => `<polygon data-s="${k}" points="${p}"/>`).join('')}</g>`;
/** Gives a bank: the bezel, the red filter, two digits (as the 82 × 48 of the panel). Why: the face has four banks. */
const svgBank = (i: number) =>
  `<svg class="sk-seg" data-sk-bank="${i}" viewBox="0 0 82 48" aria-hidden="true"><rect class="sk-bezel" width="82" height="48" rx="2"/><rect class="sk-filter" x="4" y="4" width="74" height="40"/>${digit(11)}${digit(45)}</svg>`;

/** Gives thumbwheel `i` (0 … 7). Why: each bank has two wheels to set the start. */
const wheel = (i: number) =>
  `<button type="button" class="sk-wheel" data-sk-wheel="${i}" aria-label="thumbwheel ${i + 1}: ${st.wheels[i]}" title="${i + 1}: scroll, drag, or press the top / bottom half"><span>${st.wheels[i]}</span></button>`;

/** Gives the HTML of the TCG-80 module. Why: index.ts puts it between TCG60 and TCG100. */
export function skotelHtml(): string {
  const banks = BANKS.map((name, b) => `<div class="sk-bank"><div class="sk-legend">${name}</div>
      <div class="sk-row">${svgBank(b)}<span class="sk-wheels">${wheel(b * 2)}${wheel(b * 2 + 1)}</span></div></div>`).join('');
  return `<section class="wbs-mod ltc-mod sk-mod${st.power ? '' : ' sk-off'}${st.themed ? ' sk-themed' : ''}" aria-label="M752G Time Code Generator" title="M752G: time code generator; dial the start on the thumbwheels, SET TIME, RUN">
    <div class="wbs-mod-top"><button type="button" class="sk-logo" data-sk="face" title="The face: the theme's colours / cream">${MARK}</button><i class="wbs-screw"></i><span>M752G</span></div>
    ${banks}
    <div class="sk-ctl">
      <button type="button" class="sk-key" data-sk="set" aria-label="SET TIME: start from the thumbwheels"><i></i><b>SET TIME</b></button>
      <button type="button" class="sk-toggle${st.run ? ' up' : ''}" data-sk="run" aria-pressed="${st.run}" aria-label="RUN / HOLD"><b>RUN</b><i></i><b>HOLD</b></button>
      <button type="button" class="sk-toggle sk-three" data-sk="show" data-show="${st.show}" aria-label="TIME / DATE / ST309: ${SHOW_NAME[st.show]}" title="TIME / DATE / ST309: what the digits show (press for the next)"><i></i><span class="sk-modes">${SHOWS.map((m) => `<b class="${m === st.show ? 'on' : ''}">${SHOW_NAME[m]}</b>`).join('')}</span></button>
    </div>
    <div class="sk-ctl">
      <button type="button" class="sk-knob" data-sk="mode" data-mode="${st.mode}" aria-label="MODE: ${MODE_NAME[st.mode]}" title="MODE: ${MODE_NAME[st.mode]} (press for the next)"><i></i></button>
      <span class="sk-modes">${MODES.map((m) => `<b class="${m === st.mode ? 'on' : ''}">${MODE_NAME[m]}</b>`).join('')}</span>
      <span class="sk-lamps"><i class="sk-lamp" data-sk-lamp="vl"></i><b>VL</b><i class="sk-lamp${st.mode === 'color' ? ' lit' : ''}" data-sk-lamp="cl"></i><b>CL</b></span>
    </div>
    <div class="sk-ctl"><button type="button" class="sk-power${st.power ? ' on' : ''}" data-sk="power" aria-pressed="${st.power}" aria-label="POWER push on / off"></button><b class="sk-power-legend">POWER<br>PUSH ON/OFF</b></div>
    <div class="wbs-mod-does">TIME CODE GENERATOR</div>
  </section>`;
}

/** The text that each bank shows now. Why: a bank is drawn again only when its digits change. */
const shown = new WeakMap<Element, string>();
/** Draws the banks and the VL lamp at each frame while the rack shows. Why: the counter runs live. */
export function paintSkotel(root: HTMLElement): void {
  const mod = root.querySelector('.sk-mod');
  if (!mod) return;
  const tc = !st.power ? ['', '', '', ''] : st.show === 'time' ? label(rateOf(st.mode), now()).split(/[:;.]/) : dateBanks(st.show);
  mod.querySelectorAll<SVGSVGElement>('svg[data-sk-bank]').forEach((svg) => {
    const t = tc[+svg.dataset.skBank!] ?? '';
    if (shown.get(svg) === t) return;
    shown.set(svg, t);
    svg.querySelectorAll(':scope > g').forEach((g, n) => {
      const on = LIT[t[n] ?? ''] ?? '';
      g.querySelectorAll<SVGElement>('polygon').forEach((p) => p.classList.toggle('on', on.includes(p.dataset.s!)));
    });
  });
  mod.querySelector('[data-sk-lamp="vl"]')?.classList.toggle('lit', st.power && st.run);
}

/** Turns wheel `i` by `by` digits, keeps it, and shows the new digit. Why: scroll, drag and push on a wheel call it. */
function roll(root: HTMLElement, i: number, by: number): void {
  const max = WHEEL_MAX[i]!;
  st.wheels[i] = (((st.wheels[i]! + by) % (max + 1)) + max + 1) % (max + 1);
  save();
  const b = root.querySelector<HTMLButtonElement>(`[data-sk-wheel="${i}"]`);
  if (b) { b.querySelector('span')!.textContent = String(st.wheels[i]); b.setAttribute('aria-label', `thumbwheel ${i + 1}: ${st.wheels[i]}`); }
}

/**
 * Connects the controls of the TCG-80 one time on the rack. `redraw` draws the rack again.
 *
 * Why: index.ts calls it in `build`. The listeners are on the rack, so that a new draw keeps them.
 */
export function wireSkotel(root: HTMLElement, redraw: () => void): void {
  tell(); // The Tap continues from the state of the face (after a reload or a restart of the Tap).
  let drag: { i: number; y: number; moved: boolean } | null = null;
  root.addEventListener('pointerdown', (e) => {
    const w = (e.target as HTMLElement).closest<HTMLElement>('[data-sk-wheel]');
    if (!w) return;
    drag = { i: +w.dataset.skWheel!, y: e.clientY, moved: false };
    w.setPointerCapture(e.pointerId);
  });
  root.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const step = 10, d = e.clientY - drag.y;
    if (Math.abs(d) < step) return;
    const n = Math.trunc(d / step);
    roll(root, drag.i, n); // The drum turns with the thumb: pull down, and the next digit comes up.
    drag.y += n * step; drag.moved = true;
  });
  root.addEventListener('pointerup', (e) => {
    const d = drag; drag = null;
    if (!d || d.moved) return;
    const w = root.querySelector<HTMLElement>(`[data-sk-wheel="${d.i}"]`)!.getBoundingClientRect();
    roll(root, d.i, e.clientY < w.top + w.height / 2 ? 1 : -1);
  });
  root.addEventListener('pointercancel', () => { drag = null; });
  root.addEventListener('wheel', (e) => {
    const w = (e.target as HTMLElement).closest<HTMLElement>('[data-sk-wheel]');
    if (!w) return;
    e.preventDefault();
    roll(root, +w.dataset.skWheel!, e.deltaY < 0 ? 1 : -1);
  }, { passive: false });
  root.addEventListener('click', (e) => {
    const k = (e.target as HTMLElement).closest<HTMLElement>('[data-sk]');
    if (!k) return;
    const r = rateOf(st.mode);
    switch (k.dataset.sk) {
      case 'set': st.from = daySecOf(r, wheelsTc()); st.at = Date.now(); break;
      case 'run': st.from = now(); st.at = Date.now(); st.run = !st.run; break;
      case 'mode': st.from = now(); st.at = Date.now(); st.mode = MODES[(MODES.indexOf(st.mode) + 1) % MODES.length]!; break;
      case 'show': st.show = SHOWS[(SHOWS.indexOf(st.show) + 1) % SHOWS.length]!; break;
      case 'power': st.power = !st.power; break;
      // The logo: the face in the colours of the theme, then back to Skotel cream (user, 2026-12-09).
      case 'face': st.themed = !st.themed; break;
    }
    save();
    redraw();
  });
}
