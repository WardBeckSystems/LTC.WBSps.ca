/*! Copyright (c) 2016 Tony Kuzub, contributor and maintainer (i@like.audio). Licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Ward-Beck Systems is a trademark (Ward-Beck.com - Ward-Beck.ca). */
/**
 * The timecode arithmetic of the face: the seven rates, the labels of an instant, and the way back.
 *
 * Why: the screens count at frame rate from the clock of this computer, without a request to the Tap for each frame.
 * The arithmetic is the same as the arithmetic of the Tap (wbs_generators::ltc, the drop-frame rules).
 * Why a separate file: the arithmetic is one job, apart from the client of the Tap (ltc.ts). ltc.ts re-exports each
 * item, so that index.ts, MXL.ts, TCR.ts, SKOTEL.ts and tcr-page.ts import them from './ltc'.
 */

/**
 * The seven rates as the Tap has them: key, model, frames each second as a ratio, drop frame.
 *
 * Why: the face shows the rack before the Tap answers. Each face shows M752G and its rate. `model` is
 * the older name of the rate, which other views still show (user, 2026-12-06:
 * "TCGXX and TCGMXL").
 */
export const RATES = [
  { key: '24', model: 'TCG24', num: 24, den: 1, drop: false, name: '24' },
  { key: '25', model: 'TCG25', num: 25, den: 1, drop: false, name: '25' },
  { key: '29df', model: 'TCG29', num: 30000, den: 1001, drop: true, name: '29.97 DF' },
  { key: '30', model: 'TCG30', num: 30, den: 1, drop: false, name: '30' },
  { key: '59df', model: 'TCG59', num: 60000, den: 1001, drop: true, name: '59.94 DF' },
  { key: '60', model: 'TCG60', num: 60, den: 1, drop: false, name: '60' },
  { key: '100', model: 'TCG100', num: 100, den: 1, drop: false, name: '100' },
] as const;
/** One of the seven rates. Why: the functions of this file take a rate. */
export type Rate = (typeof RATES)[number];

/** Gives a number as two digits. Why: each field of a label has two digits. */
const p2 = (n: number) => String(n).padStart(2, '0');

/**
 * Gives the mark before the frames: ';' for drop frame, '.' at 100 fps, else ':'.
 *
 * Why: at 100 fps the frames are hundredths (user, 2026-12-06: "the : at the end should be a . … .frames").
 */
export const sepOf = (fps: number, drop: boolean): string => (drop ? ';' : fps >= 100 ? '.' : ':');
/** Gives "HH:MM:SS:FF" of a reader with the correct mark before the frames. Why: M752R shows the label that it read. */
export const tcText = (tc: string, fps: number, drop: boolean): string => tc.replace(/[:;.](\d+)$/, `${sepOf(fps, drop)}$1`);

/**
 * Gives the label of the instant `daySec` seconds after midnight (the ltc::label of the Tap).
 *
 * Why: the screens show the label of each frame, from the clock of this computer.
 */
export function label(r: Rate, daySec: number): string {
  const fps = Math.ceil(r.num / r.den);
  let n = Math.floor((daySec * r.num) / r.den);
  if (r.drop) {
    const d = fps / 15, per10 = fps * 600 - 9 * d, per1 = fps * 60 - d;
    const tens = Math.floor(n / per10), rem = n % per10;
    n += 9 * d * tens + (rem < d ? 0 : d * Math.floor((rem - d) / per1));
  }
  const s = Math.floor(n / fps);
  return `${p2(Math.floor(s / 3600) % 24)}:${p2(Math.floor(s / 60) % 60)}:${p2(s % 60)}${sepOf(r.num / r.den, r.drop)}${p2(n % fps)}`;
}

/**
 * Gives the seconds after midnight of a label (for drop frame, without the skipped labels).
 *
 * Why: M752R and the SKOTEL count on from a label that they read or that the user set.
 */
export function daySecOf(r: Rate, tc: string): number {
  const [h = 0, m = 0, s = 0, f = 0] = tc.split(/[:;.]/).map(Number);
  const fps = Math.ceil(r.num / r.den), mins = h * 60 + m;
  let n = (h * 3600 + m * 60 + s) * fps + f;
  if (r.drop) n -= (fps / 15) * (mins - Math.floor(mins / 10));
  return (n * r.den) / r.num;
}

/** Gives an offset as text: "+05:30", "-03:30", "±00:00" (the offset_text of the Tap). Why: the OFFSET list shows it. */
export function offsetText(s: number): string {
  if (!s) return '±00:00';
  const m = Math.abs(s) / 60;
  return `${s < 0 ? '-' : '+'}${p2(Math.floor(m / 60))}:${p2(m % 60)}`;
}
