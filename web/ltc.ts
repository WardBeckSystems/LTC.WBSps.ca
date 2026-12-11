/*! Copyright (c) 2016 Tony Kuzub, contributor and maintainer (i@like.audio). Licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Ward-Beck Systems is a trademark (Ward-Beck.com - Ward-Beck.ca). */
/**
 * The LTC generators' client (Ward-Beck Audio Tap LTC.WBSps.ca/rust, /api/ltc): seven rates × UTC / COMPUTER / OFFSET, each a
 * mono 48 kHz flow wbs-ltc-<rate>-<ref> with its own AES67 transmitter (.161 … .181).
 *
 * The TAP is polled ten times a second while the rack shows (TC-R's word) (its references' shifts, NTP, the OFFSET picks); the running
 * timecode on the screens is worked out here from this computer's clock on the TAP's own rules (`label`, the same
 * drop-frame arithmetic as wbs_generators::ltc), so it runs at frame rate without asking the TAP each frame.
 */

import { ShownTimer } from '../../src/modules/visible-loop';

const DAEMON = 'http://localhost:8467';

/** 'tai': TC100 on TAI only (the MXL module's generator) */
import { setDotName } from '../../src/views/xtm/lib/dot-name';
export type Ref = 'utc' | 'computer' | 'offset' | 'tai';
export interface LtcGen { ref: Ref; flow_id: string; label: string; tc: string; shift_s: number; locked: boolean; active: boolean }
export interface LtcRate { key: string; model: string; fps: number; name: string; drop: boolean; offset_s: number; gens: LtcGen[] }
/** TC-R, the reader (the TAP's LTC.WBSps.ca/rust reader.rs) */
export interface LtcReader {
  source: string; channel: number; label: string; channels: number; locked: boolean;
  tc: string | null; rate: string | null; drop: boolean | null; colour: boolean | null; user: string | null;
  flags: boolean[] | null; parity_ok: boolean | null; bits: string | null; fps_heard: number; peak_dbfs: number;
  /** the RMS of the last 480 samples and the samples themselves (the raw PCM) */
  rms_dbfs?: number; scope?: number[]; words: number; error: string;
}
export interface LtcCompare { locked: boolean; a: boolean; b: boolean; offset_s?: number; offset_frames?: number; fps?: number }
/** reader 0 or 1 */
export const readerOf = (s: LtcState | null | undefined, i: number): LtcReader | undefined => (i ? s?.reader2 : s?.reader);
/** an offset as its number: frames to two places, and milliseconds */
export function compareText(c: LtcCompare | undefined): { f: string; ms: string } {
  if (!c?.locked || c.offset_s === undefined || c.offset_frames === undefined) return { f: c && (c.a || c.b) ? (c.a ? 'NO B' : 'NO A') : '--', ms: '' };
  const sign = (v: number) => (v > 0 ? '+' : v < 0 ? '-' : ' ');
  const f = Math.abs(c.offset_frames);
  return { f: `${sign(c.offset_frames)}${f >= 100 ? f.toFixed(0) : f.toFixed(2)} F`, ms: `${sign(c.offset_s)}${Math.abs(c.offset_s * 1000).toFixed(1)} MS` };
}
export interface LtcState {
  running: boolean;
  reader?: LtcReader;
  /** TC-R's second receiver (user, 2026-12-10: "a second receiver and an offset calculated") */
  reader2?: LtcReader;
  /** reader2 − reader at the same instant, from where each word ended in its own samples (reader.rs compare) */
  compare?: LtcCompare;
  ntp: { synchronized: boolean; pps: boolean };
  local_offset_s: number;
  offsets: { s: number; label: string }[];
  error: string;
  rates: LtcRate[];
  /** the SKOTEL TCG-80's generator (rust/src/skotel.rs) */
  skotel?: { flow_id: string; label: string; active: boolean; run: boolean; mode: string; show?: string; user?: string; tc: string };
}

/** The seven rates as the TAP has them (shown before it answers): key, model, frames a second as a ratio, drop frame. */
/** model numbers TCG24 … TCG100 (user, 2026-12-06: "TCGXX and TCGMXL") */
export const RATES = [
  { key: '24', model: 'TCG24', num: 24, den: 1, drop: false, name: '24' },
  { key: '25', model: 'TCG25', num: 25, den: 1, drop: false, name: '25' },
  { key: '29df', model: 'TCG29', num: 30000, den: 1001, drop: true, name: '29.97 DF' },
  { key: '30', model: 'TCG30', num: 30, den: 1, drop: false, name: '30' },
  { key: '59df', model: 'TCG59', num: 60000, den: 1001, drop: true, name: '59.94 DF' },
  { key: '60', model: 'TCG60', num: 60, den: 1, drop: false, name: '60' },
  { key: '100', model: 'TCG100', num: 100, den: 1, drop: false, name: '100' },
] as const;
export type Rate = (typeof RATES)[number];
export const REFS: Ref[] = ['utc', 'computer', 'offset'];

const p2 = (n: number) => String(n).padStart(2, '0');

/** The label of the instant `daySec` seconds after midnight (the TAP's ltc::label). */
/** Before the frames: ';' drop frame, '.' at 100 fps (the frames are hundredths: user, 2026-12-06 "the : at the end
 *  should be a . … .frames"), ':' otherwise. */
export const sepOf = (fps: number, drop: boolean): string => (drop ? ';' : fps >= 100 ? '.' : ':');
/** A reader's "HH:MM:SS:FF" with the right mark before the frames */
export const tcText = (tc: string, fps: number, drop: boolean): string => tc.replace(/[:;.](\d+)$/, `${sepOf(fps, drop)}$1`);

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

/** The other way: the seconds after midnight a label stands for (drop frame: its skipped labels taken out). */
export function daySecOf(r: Rate, tc: string): number {
  const [h = 0, m = 0, s = 0, f = 0] = tc.split(/[:;.]/).map(Number);
  const fps = Math.ceil(r.num / r.den), mins = h * 60 + m;
  let n = (h * 3600 + m * 60 + s) * fps + f;
  if (r.drop) n -= (fps / 15) * (mins - Math.floor(mins / 10));
  return (n * r.den) / r.num;
}

/** "+05:30", "-03:30", "±00:00" (the TAP's offset_text). */
export function offsetText(s: number): string {
  if (!s) return '±00:00';
  const m = Math.abs(s) / 60;
  return `${s < 0 ? '-' : '+'}${p2(Math.floor(m / 60))}:${p2(m % 60)}`;
}

class Ltc {
  state: LtcState | null = null;
  online = false;
  /** counts the TAP's answers (the reader's screens are painted again only when it moved) */
  stamp = 0;
  private listeners = new Set<() => void>();
  private timer = new ShownTimer(100, () => void this.poll());
  private busy = false;

  onChange(cb: () => void): void { this.listeners.add(cb); }
  private emit(): void { this.listeners.forEach((cb) => cb()); }
  /** poll while `el` shows (lazy) */
  watch(el: Element): void { this.timer.watch(el); }

  private async poll(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const d = (await (await fetch(`${DAEMON}/api/ltc`, { cache: 'no-store' })).json()) as LtcState;
      const shape = JSON.stringify([d.offsets?.length, d.rates?.map((r) => [r.offset_s, r.gens.map((g) => g.active)]), d.ntp, this.online, d.reader?.source, d.reader?.label, d.reader2?.source, d.reader2?.label]);
      this.stamp++;
      const was = this.state ? JSON.stringify([this.state.offsets?.length, this.state.rates?.map((r) => [r.offset_s, r.gens.map((g) => g.active)]), this.state.ntp, true, this.state.reader?.source, this.state.reader?.label, this.state.reader2?.source, this.state.reader2?.label]) : '';
      this.state = d;
      this.online = true;
      if (shape !== was) this.emit();
    } catch {
      if (this.online || !this.state) { this.online = false; this.state = null; this.emit(); }
    } finally {
      this.busy = false;
    }
  }

  /** A reference's shift from UTC (seconds) as the TAP has it; before it answers: COMPUTER = this browser's zone. */
  shift(rateKey: string, ref: Ref): number {
    const g = this.state?.rates.find((r) => r.key === rateKey)?.gens.find((x) => x.ref === ref);
    if (g) return g.shift_s;
    return ref === 'computer' ? -new Date().getTimezoneOffset() * 60 : 0;
  }

  /** Is this generator running (its START on)? */
  active(rateKey: string, ref: Ref): boolean {
    return !!this.state?.rates.find((r) => r.key === rateKey)?.gens.find((x) => x.ref === ref)?.active;
  }

  /** START / stop one generator: its flow and its transmitter (the TAP's word comes back with the answer). */
  async setActive(rateKey: string, ref: Ref, on: boolean): Promise<void> {
    const g = this.state?.rates.find((r) => r.key === rateKey)?.gens.find((x) => x.ref === ref);
    if (g) g.active = on;
    this.emit();
    try {
      const d = await (await fetch(`${DAEMON}/api/ltc`, { method: 'POST', body: JSON.stringify({ key: rateKey, ref, active: on }) })).json();
      if (d?.rates) this.state = d;
    } catch { /* the next poll says */ }
    this.emit();
  }

  /** TC-R's receiver: a flow id ('' = nothing) */
  async setReader(source: string, i = 0): Promise<void> {
    const r = readerOf(this.state, i);
    if (r) r.source = source;
    try {
      const d = await (await fetch(`${DAEMON}/api/ltc`, { method: 'POST', body: JSON.stringify({ [i ? 'reader2' : 'reader']: { source, channel: 0 } }) })).json();
      if (d?.rates) this.state = d;
    } catch { /* the next poll says */ }
    this.emit();
  }

  async setOffset(rateKey: string, s: number): Promise<void> {
    const r = this.state?.rates.find((x) => x.key === rateKey);
    if (r) { r.offset_s = s; r.gens.forEach((g) => { if (g.ref === 'offset') g.shift_s = s; }); }
    try {
      const d = await (await fetch(`${DAEMON}/api/ltc`, { method: 'POST', body: JSON.stringify({ key: rateKey, offset_s: s }) })).json();
      if (d?.rates) this.state = d;
    } catch { /* the next poll says */ }
    this.emit();
  }
}

export const ltc = new Ltc();

/** A timecode on one line as two screens side by side, HH:MM:SS: and FF, so a frame redraws only its last two digits
 *  (user, 2026-12-06: "just redraw the last two digits"); `tcSplitHtml` the markup, `paintTcSplit` the text */
export const tcSplitHtml = (attr: string) =>
  `<span class="ltc-split" ${attr}><span class="dm-name ltc-split-hms" style="--dm-cols:9"></span><span class="dm-name ltc-split-ff" style="--dm-cols:2"></span></span>`;
export function paintTcSplit(el: Element | null, text: string, ink: import('../../src/views/xtm/lib/dot-name').DotColour): void {
  if (!el) return;
  const cut = Math.max(0, text.length - 2);
  setDotName(el.querySelector('.ltc-split-hms'), text.slice(0, cut), 9, ink);
  setDotName(el.querySelector('.ltc-split-ff'), text.slice(cut), 2, ink);
}
