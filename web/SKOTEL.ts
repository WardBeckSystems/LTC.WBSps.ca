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
 * Two of them (user, 2026-12-18: the photo of two TCG-80 N in one stack): unit 1 (wbs-ltc-skotel, its state kept as
 * before) and unit 2 (wbs-ltc-skotel-2), each its own face, state and flow. `u` is the unit, 0 or 1.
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
/** The number of units. Why: two in the rack, as in the user's photo. */
export const UNITS = 2;
/** The localStorage key of unit `u`: unit 1 keeps the key it always had. */
const keyOf = (u: number) => (u ? `${KEY}.${u + 1}` : KEY);
/** The Tap's name of unit `u` in POST / GET /api/ltc. */
const apiOf = (u: number) => (u ? `skotel${u + 1}` : 'skotel');
/** The TIME / DATE / ST309 switch. Why: the switch, the digits and the Tap use these names. */
type Show = 'time' | 'date' | 'st309';
/** The positions of the switch, in order. Why: a push goes to the next position. */
const SHOWS: Show[] = ['time', 'date', 'st309'];
/** The legend of each position. Why: the switch shows it. */
const SHOW_NAME: Record<Show, string> = { time: 'TIME', date: 'DATE', st309: 'ST309' };
/** Gives the zone of this computer today, in minutes east of UTC. Why: the Tap writes the zone into the ST 309 user bits. */
const zoneMin = (): number => -new Date().getTimezoneOffset();
/** The wordmark, traced from the panel (user, 2026-12-08: "no trace it again"): the red paint, level, 100 units tall. Why: the logo key shows it. */
const MARK = `<svg class="sk-badge" viewBox="0 0 373 100" role="img" aria-label="skotel"><path fill-rule="evenodd" d="M315.7 22.5Q311.3 20.7 305.2 21.5Q299.1 22.4 295.6 24.4Q292.0 26.3 288.6 31.1Q285.3 35.9 284.4 40.7Q283.4 45.5 283.7 56.1Q283.9 66.7 283.5 69.4Q283.1 72.1 283.6 74.4Q284.1 76.8 283.7 79.1Q283.2 81.4 283.9 83.4Q284.6 85.5 286.3 88.7Q288.0 92.0 289.5 93.4Q290.9 94.9 293.7 96.3Q296.4 97.8 299.8 98.8Q303.2 99.8 307.6 99.7Q312.0 99.5 316.5 97.8Q321.0 96.1 323.7 92.6Q326.3 89.2 327.8 85.8Q329.2 82.4 329.3 78.0Q329.4 73.7 328.3 72.5Q327.2 71.3 325.6 71.1Q324.1 70.9 316.8 73.1Q309.4 75.2 306.0 75.3Q302.6 75.4 300.2 74.1Q297.8 72.8 296.5 71.0Q295.2 69.2 295.4 67.8Q295.6 66.3 296.8 65.5Q297.9 64.6 305.3 64.1Q312.6 63.6 318.8 63.7Q325.0 63.8 326.4 63.2Q327.9 62.6 328.8 61.3Q329.7 60.0 330.3 55.6Q330.8 51.3 330.3 49.1Q329.7 47.0 329.4 40.7Q329.1 34.4 328.0 32.6Q327.0 30.8 323.6 27.5Q320.2 24.3 315.7 22.5ZM296.6 54.5Q295.9 52.8 297.2 51.1Q298.5 49.4 303.1 48.0Q307.7 46.7 312.1 48.3Q316.4 49.9 317.4 51.0Q318.5 52.1 318.6 53.4Q318.8 54.7 318.3 55.5Q317.8 56.2 316.8 56.8Q315.7 57.3 310.0 58.0Q304.3 58.8 300.8 57.5Q297.3 56.2 296.6 54.5ZM156.9 20.6Q153.2 20.7 149.9 21.6Q146.7 22.6 144.3 24.2Q141.9 25.8 138.8 30.7Q135.7 35.6 136.2 56.7Q136.6 77.8 139.1 83.3Q141.5 88.9 145.0 92.1Q148.5 95.4 152.4 96.8Q156.2 98.1 161.9 98.0Q167.5 97.9 170.3 97.0Q173.2 96.1 175.0 95.0Q176.9 93.8 178.9 91.7Q180.9 89.6 181.8 86.9Q182.7 84.3 182.7 76.8Q182.7 69.4 183.2 67.1Q183.6 64.8 183.0 62.8Q182.4 60.9 182.1 50.1Q181.7 39.3 180.0 35.2Q178.3 31.1 175.0 27.9Q171.6 24.8 166.2 22.6Q160.7 20.5 156.9 20.6ZM152.9 48.2Q156.2 46.5 158.0 46.4Q159.8 46.3 163.1 47.4Q166.3 48.4 170.2 52.6Q174.0 56.9 174.2 60.7Q174.4 64.4 174.0 65.4Q173.7 66.3 171.8 68.3Q169.9 70.3 166.9 71.8Q163.9 73.3 160.6 73.5Q157.3 73.7 153.8 72.2Q150.4 70.8 149.1 69.5Q147.7 68.2 146.0 64.9Q144.3 61.5 144.3 59.5Q144.3 57.4 145.4 55.2Q146.5 53.0 148.0 51.5Q149.6 49.9 152.9 48.2ZM19.7 18.7Q13.8 18.8 10.4 20.4Q7.0 22.1 4.4 24.8Q1.7 27.5 0.9 29.6Q0.0 31.6 0.3 37.9Q0.5 44.1 1.6 46.7Q2.7 49.2 5.4 51.8Q8.0 54.4 10.8 56.1Q13.5 57.8 19.7 60.1Q25.8 62.4 26.7 63.2Q27.5 64.1 27.8 65.5Q28.0 66.8 27.6 67.9Q27.2 68.9 26.3 69.5Q25.5 70.1 22.2 70.3Q19.0 70.4 15.9 68.7Q12.8 67.0 10.9 65.3Q8.9 63.6 7.0 63.5Q5.1 63.4 4.0 64.5Q2.9 65.6 2.6 66.8Q2.2 67.9 3.2 73.6Q4.1 79.3 6.0 82.7Q7.9 86.2 10.9 89.1Q13.8 92.0 15.8 93.2Q17.8 94.4 23.2 95.8Q28.7 97.3 33.4 96.5Q38.1 95.7 41.4 93.6Q44.6 91.5 46.3 89.1Q48.0 86.8 49.1 82.7Q50.1 78.6 49.9 74.8Q49.7 70.9 46.8 66.1Q43.8 61.2 40.3 59.3Q36.8 57.4 31.1 55.4Q25.5 53.3 24.5 52.4Q23.6 51.5 23.2 49.7Q22.7 47.9 23.9 46.8Q25.1 45.8 27.4 45.7Q29.7 45.6 33.2 47.6Q36.8 49.6 38.7 50.1Q40.7 50.6 42.1 50.3Q43.6 49.9 44.4 48.6Q45.1 47.4 45.1 44.9Q45.1 42.4 44.2 38.2Q43.2 34.0 41.9 31.5Q40.5 28.9 36.2 25.2Q32.0 21.5 28.7 20.1Q25.5 18.6 19.7 18.7ZM216.5 4.4Q214.7 4.1 213.8 4.7Q213.0 5.3 212.3 7.1Q211.6 8.9 211.4 13.5Q211.1 18.1 209.1 20.6Q207.2 23.1 206.2 26.1Q205.1 29.1 205.3 35.0Q205.5 40.9 206.3 42.6Q207.2 44.4 209.1 46.8Q211.1 49.2 211.8 51.2Q212.5 53.2 213.0 67.6Q213.5 82.1 215.2 85.3Q216.9 88.5 218.5 90.7Q220.0 92.8 221.2 93.8Q222.4 94.7 227.3 96.2Q232.1 97.6 237.9 97.4Q243.8 97.1 246.1 96.2Q248.4 95.4 249.9 94.3Q251.5 93.2 254.0 89.1Q256.6 85.0 257.3 81.3Q257.9 77.6 257.8 70.5Q257.6 63.4 256.8 61.2Q256.1 59.0 254.8 57.8Q253.5 56.6 252.1 56.9Q250.8 57.3 249.7 58.7Q248.5 60.2 248.1 62.3Q247.7 64.4 246.6 66.8Q245.5 69.1 244.0 70.4Q242.6 71.8 240.9 72.4Q239.3 73.0 235.6 73.0Q232.0 73.0 230.0 71.8Q228.0 70.6 226.2 67.3Q224.3 63.9 223.8 62.4Q223.4 60.9 223.3 56.7Q223.2 52.5 224.0 50.3Q224.8 48.2 226.2 47.1Q227.5 46.0 237.5 45.6Q247.5 45.3 248.8 44.9Q250.1 44.4 251.5 42.0Q252.8 39.5 252.6 33.0Q252.5 26.5 252.0 25.5Q251.5 24.4 249.9 23.4Q248.4 22.4 245.2 22.3Q242.1 22.2 240.3 21.7Q238.6 21.2 233.5 21.3Q228.4 21.4 226.7 20.9Q225.0 20.3 223.7 18.5Q222.4 16.8 222.0 12.0Q221.5 7.2 219.9 5.9Q218.3 4.6 216.5 4.4ZM370.2 2.6Q368.4 1.5 367.1 1.9Q365.8 2.2 364.8 3.8Q363.8 5.3 363.5 9.7Q363.2 14.2 362.6 16.6Q362.1 19.0 362.3 28.7Q362.6 38.5 361.5 46.2Q360.3 53.8 360.5 64.3Q360.7 74.7 360.1 77.7Q359.5 80.7 359.7 87.3Q360.0 93.8 360.6 95.2Q361.2 96.6 362.2 97.3Q363.2 97.9 364.1 97.8Q365.0 97.6 366.0 96.7Q367.0 95.7 367.9 93.2Q368.9 90.6 368.9 84.1Q368.9 77.6 369.5 75.2Q370.1 72.8 370.1 69.2Q370.1 65.6 370.6 63.9Q371.1 62.2 370.9 52.6Q370.8 42.9 371.4 40.5Q372.0 38.1 371.8 31.9Q371.6 25.6 372.2 23.2Q372.8 20.9 372.7 15.0Q372.6 9.1 372.3 6.4Q372.0 3.8 370.2 2.6ZM72.6 0.1Q71.6 0.2 70.6 0.9Q69.6 1.7 69.2 2.8Q68.9 3.9 69.1 10.0Q69.2 16.1 70.0 18.8Q70.8 21.5 70.9 29.4Q71.1 37.3 71.9 40.1Q72.6 42.9 72.8 50.5Q73.0 58.1 73.8 62.1Q74.7 66.0 74.9 73.8Q75.0 81.5 75.7 83.7Q76.4 85.8 76.8 89.2Q77.1 92.6 78.7 94.2Q80.3 95.7 82.6 95.7Q85.0 95.7 86.1 94.6Q87.2 93.5 87.6 91.0Q88.0 88.5 89.4 88.0Q90.8 87.5 93.2 89.2Q95.6 90.9 99.6 92.8Q103.6 94.7 106.3 95.6Q109.1 96.4 110.3 96.3Q111.5 96.2 112.6 95.2Q113.8 94.2 114.3 93.2Q114.7 92.1 114.6 85.7Q114.5 79.3 114.0 77.8Q113.5 76.2 111.8 75.0Q110.1 73.8 103.4 73.8Q96.8 73.8 92.5 72.0Q88.2 70.1 87.1 69.1Q86.0 68.2 84.5 65.6Q83.1 62.9 82.7 60.6Q82.4 58.3 82.9 55.9Q83.4 53.5 85.6 51.5Q87.9 49.4 91.4 48.0Q94.9 46.7 100.5 46.4Q106.2 46.2 107.4 45.4Q108.7 44.6 109.4 43.2Q110.1 41.9 109.3 34.1Q108.5 26.3 107.2 24.9Q105.8 23.4 102.9 23.4Q100.0 23.4 96.8 25.0Q93.5 26.5 90.8 29.0Q88.0 31.5 86.9 32.0Q85.8 32.5 84.7 32.2Q83.6 32.0 82.6 30.1Q81.7 28.2 81.6 24.3Q81.5 20.3 80.8 17.5Q80.0 14.7 79.7 9.5Q79.3 4.3 77.8 2.6Q76.2 1.0 75.0 0.5Q73.7 0.0 72.6 0.1Z"/></svg>`;

/** The state of the face that this browser keeps. Why: the face and the Tap follow it. */
interface State { /** The face in the colours of the theme, not Skotel cream (the logo toggles it). */ themed?: boolean; show: Show; power: boolean; run: boolean; mode: Mode; wheels: number[]; /** Seconds after midnight at `at`. */ from: number; at: number }
/** The state, read from localStorage, else the defaults. Why: the face comes back after a reload. */
const STS: State[] = Array.from({ length: UNITS }, (_, u) => {
  const d: State = { show: 'time', power: true, run: false, mode: 'line', wheels: [0, 0, 0, 0, 0, 0, 0, 0], from: 0, at: Date.now() };
  try { return { ...d, ...JSON.parse(localStorage.getItem(keyOf(u)) ?? '{}') }; } catch { return d; }
});
/**
 * Sends the state of the face to the generator of the Tap (wbs-ltc-skotel), which counts from where the face is now.
 *
 * Why: the user asked for it (user, 2026-12-09: "the SKOTEL TCG80 should be in the LTC list here for the receiver to
 * test it"). An error is ignored: without the Tap, only the face runs.
 */
const tell = (u: number) => { const st = STS[u]!; return fetch(`${tapBase()}/api/ltc`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ [apiOf(u)]: { power: st.power, run: st.run, mode: st.mode, from_s: now(st), show: st.show, zone_min: zoneMin() } }) }).catch(() => {}); };
/** Keeps the state of unit `u` and sends it to the Tap. Why: each change of the face calls it. */
const save = (u: number) => { try { localStorage.setItem(keyOf(u), JSON.stringify(STS[u])); } catch { /* private window */ } void tell(u); };

/** Gives the seconds after midnight on a counter now. Why: the digits, RUN and MODE count from it. */
const now = (st: State): number => (((st.run ? st.from + (Date.now() - st.at) / 1000 : st.from) % 86400) + 86400) % 86400;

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
function wheelsTc(st: State): string {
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
const wheel = (st: State, i: number) =>
  `<button type="button" class="sk-wheel" data-sk-wheel="${i}" aria-label="thumbwheel ${i + 1}: ${st.wheels[i]}" title="${i + 1}: scroll, drag, or press the top / bottom half"><span>${st.wheels[i]}</span></button>`;

/** Gives the HTML of every TCG-80, side by side. Why: index.ts puts them between TCG60 and TCG100. */
export function skotelHtml(): string { return STS.map((_, u) => unitHtml(u)).join(''); }

/** Gives the HTML of TCG-80 unit `u`. */
function unitHtml(u: number): string {
  const st = STS[u]!;
  const banks = BANKS.map((name, b) => `<div class="sk-bank"><div class="sk-legend">${name}</div>
      <div class="sk-row">${svgBank(b)}<span class="sk-wheels">${wheel(st, b * 2)}${wheel(st, b * 2 + 1)}</span></div></div>`).join('');
  const n = u ? ` ${u + 1}` : '';
  return `<section class="wbs-mod ltc-mod sk-mod${st.power ? '' : ' sk-off'}${st.themed ? ' sk-themed' : ''}" data-sk-unit="${u}" aria-label="M752G SKOTEL${n} Time Code Generator" title="M752G SKOTEL${n}: time code generator; dial the start on the thumbwheels, SET TIME, RUN">
    <div class="wbs-mod-top"><button type="button" class="sk-logo" data-sk="face" title="The face: the theme's colours / Skotel cream">${MARK}</button><i class="wbs-screw"></i><span>M752G</span></div>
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
  root.querySelectorAll<HTMLElement>('.sk-mod').forEach((mod) => {
  const st = STS[+(mod.dataset.skUnit ?? 0)]!;
  const tc = !st.power ? ['', '', '', ''] : st.show === 'time' ? label(rateOf(st.mode), now(st)).split(/[:;.]/) : dateBanks(st.show);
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
  });
}

/** Turns wheel `i` by `by` digits, keeps it, and shows the new digit. Why: scroll, drag and push on a wheel call it. */
function roll(mod: HTMLElement, i: number, by: number): void {
  const u = +(mod.dataset.skUnit ?? 0), st = STS[u]!;
  const max = WHEEL_MAX[i]!;
  st.wheels[i] = (((st.wheels[i]! + by) % (max + 1)) + max + 1) % (max + 1);
  save(u);
  const b = mod.querySelector<HTMLButtonElement>(`[data-sk-wheel="${i}"]`);
  if (b) { b.querySelector('span')!.textContent = String(st.wheels[i]); b.setAttribute('aria-label', `thumbwheel ${i + 1}: ${st.wheels[i]}`); }
}

/**
 * Connects the controls of the TCG-80 one time on the rack. `redraw` draws the rack again.
 *
 * Why: index.ts calls it in `build`. The listeners are on the rack, so that a new draw keeps them.
 */
export function wireSkotel(root: HTMLElement, redraw: () => void): void {
  STS.forEach((_, u) => void tell(u)); // The Tap continues from the state of each face (after a reload or a restart of the Tap).
  const modOf = (el: Element) => el.closest<HTMLElement>('.sk-mod')!;
  let drag: { mod: HTMLElement; i: number; y: number; moved: boolean } | null = null;
  root.addEventListener('pointerdown', (e) => {
    const w = (e.target as HTMLElement).closest<HTMLElement>('[data-sk-wheel]');
    if (!w) return;
    drag = { mod: modOf(w), i: +w.dataset.skWheel!, y: e.clientY, moved: false };
    w.setPointerCapture(e.pointerId);
  });
  root.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const step = 10, d = e.clientY - drag.y;
    if (Math.abs(d) < step) return;
    const n = Math.trunc(d / step);
    roll(drag.mod, drag.i, n); // The drum turns with the thumb: pull down, and the next digit comes up.
    drag.y += n * step; drag.moved = true;
  });
  root.addEventListener('pointerup', (e) => {
    const d = drag; drag = null;
    if (!d || d.moved) return;
    const w = d.mod.querySelector<HTMLElement>(`[data-sk-wheel="${d.i}"]`)!.getBoundingClientRect();
    roll(d.mod, d.i, e.clientY < w.top + w.height / 2 ? 1 : -1);
  });
  root.addEventListener('pointercancel', () => { drag = null; });
  root.addEventListener('wheel', (e) => {
    const w = (e.target as HTMLElement).closest<HTMLElement>('[data-sk-wheel]');
    if (!w) return;
    e.preventDefault();
    roll(modOf(w), +w.dataset.skWheel!, e.deltaY < 0 ? 1 : -1);
  }, { passive: false });
  root.addEventListener('click', (e) => {
    const k = (e.target as HTMLElement).closest<HTMLElement>('[data-sk]');
    if (!k) return;
    const u = +(modOf(k).dataset.skUnit ?? 0), st = STS[u]!;
    const r = rateOf(st.mode);
    switch (k.dataset.sk) {
      case 'set': st.from = daySecOf(r, wheelsTc(st)); st.at = Date.now(); break;
      case 'run': st.from = now(st); st.at = Date.now(); st.run = !st.run; break;
      case 'mode': st.from = now(st); st.at = Date.now(); st.mode = MODES[(MODES.indexOf(st.mode) + 1) % MODES.length]!; break;
      case 'show': st.show = SHOWS[(SHOWS.indexOf(st.show) + 1) % SHOWS.length]!; break;
      case 'power': st.power = !st.power; break;
      // The logo: the face in the colours of the theme, then back to Skotel cream (user, 2026-12-09).
      case 'face': st.themed = !st.themed; break;
    }
    save(u);
    redraw();
  });
}
