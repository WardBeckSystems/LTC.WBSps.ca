/*! Copyright (c) 2016 Tony Kuzub, contributor and maintainer (i@like.audio). Licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Ward-Beck Systems is a trademark (Ward-Beck.com - Ward-Beck.ca). */
/**
 * LTC out of the speakers of this browser. No Tap is necessary: an AudioWorklet writes SMPTE ST 12-1 LTC, the same word
 * as the generator of the Tap (Ward-Beck-Audio-Tap Generators/rust/src/ltc.rs, ported here).
 *
 * Why: the user asked for it (user, 2026-12-12: "a sound out so the user can generate LTC in the browser over their
 * speaker outs ... with a warning to listen to this"). Why a separate file: the speaker is one job, apart from the
 * drawing (index.ts). index.ts imports `speaker`.
 *
 *   the word      Frame units 0-3, tens 8-9, drop frame 10, seconds 16-19 / 24-26, minutes 32-35 / 40-42, hours
 *                 48-51 / 56-57. The phase correction (bit 27 at 24 / 30, bit 59 at 25 and the high rates) gives an
 *                 even number of ones. The sync word is 64-79 (0011 1111 1111 1101).
 *   above 30 fps  Frame groups as the Tap has them: at 59.94 / 60 the frame pair, with bit 27 the second frame of the
 *                 pair. At 100 the frame quad, with the frame in the quad in bits 27 and 43.
 *   biphase mark  A transition at each bit cell, and for a 1 a second one half way. Each sample is the mean of four
 *                 sub samples.
 *
 * Each sample is a function of its time of day. The audio clock is lined up with the wall clock of this computer one
 * time, at the start, through getOutputTimestamp. Thus it reads the same time as the screens and the generator of
 * the Tap with the same rate and reference. One generator at a time, at -20 dBFS.
 *
 * Or pulses (user, 2026-12-12: "1PPS as audio to the speaker... then 10PPS"): the 1PPS / 10PPS keys of the MRI. A 2 ms
 * click at -6 dBFS on the leading edge of each pulse, on the UTC second.
 */

/** The rate that the speaker plays: frames each second as a ratio, and drop frame. Why: `play` and `retune` take it. */
export interface SpeakerRate { num: number; den: number; drop: boolean }

/**
 * The source of the AudioWorklet: the LTC encoder and the pulse clicks.
 *
 * Why: each sample must come on the audio thread from its time of day. A Blob URL loads it, so that the face needs
 * no extra file.
 */
const WORKLET = `
class WbsLtcOut extends AudioWorkletProcessor {
  constructor() {
    super();
    this.on = false; this.pps = 0; this.num = 25; this.den = 1; this.drop = false; this.off = 0; this.level = 0.1;
    this.frame = -1; this.bits = new Uint8Array(80); this.starts = new Uint8Array(80);
    this.port.onmessage = (e) => { Object.assign(this, e.data); this.frame = -1; };
  }
  nominal() { return Math.ceil(this.num / this.den); }
  label(n) {
    const fps = this.nominal();
    if (this.drop) {
      const d = fps / 15, per10 = fps * 600 - 9 * d, per1 = fps * 60 - d;
      const tens = Math.floor(n / per10), rem = n % per10;
      n += 9 * d * tens + (rem < d ? 0 : d * Math.floor((rem - d) / per1));
    }
    const s = Math.floor(n / fps);
    return [Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60, n % fps];
  }
  build(frame) {
    this.frame = frame;
    const fps = this.nominal();
    const g = fps <= 30 ? 1 : fps % 30 === 0 ? fps / 30 : fps / 25;
    let [h, m, s, f] = this.label(frame);
    const sub = f % g; f = Math.floor(f / g);
    const b = this.bits; b.fill(0);
    const put = (at, n, v) => { for (let i = 0; i < n; i++) b[at + i] = (v >> i) & 1; };
    put(0, 4, f % 10); put(8, 2, Math.floor(f / 10));
    put(16, 4, s % 10); put(24, 3, Math.floor(s / 10));
    put(32, 4, m % 10); put(40, 3, Math.floor(m / 10));
    put(48, 4, h % 10); put(56, 2, Math.floor(h / 10));
    b[10] = this.drop ? 1 : 0;
    if (g > 1) { b[27] = sub & 1; b[43] = (sub & 2) ? 1 : 0; }
    [0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1].forEach((v, i) => { b[64 + i] = v; });
    const corr = fps % 25 === 0 || g > 1 ? 59 : 27;
    b[corr] = 0;
    let ones = 0; for (let i = 0; i < 80; i++) ones += b[i];
    b[corr] = ones % 2;
    let lvl = 0;
    for (let i = 0; i < 80; i++) { lvl ^= 1; this.starts[i] = lvl; if (b[i]) lvl ^= 1; }
  }
  at(daySec) {
    const cells = daySec * this.num * 80 / this.den;
    const cell = Math.floor(cells), half = cells - cell >= 0.5;
    const frame = Math.floor(cell / 80), bit = cell % 80;
    if (frame !== this.frame) this.build(frame);
    return (this.starts[bit] ^ (half && this.bits[bit] ? 1 : 0)) ? this.level : -this.level;
  }
  process(_in, outputs) {
    const out = outputs[0];
    if (!out || !out.length) return true;
    const n = out[0].length;
    if (!this.on) { for (const ch of out) ch.fill(0); return true; }
    const t0 = currentTime + this.off, dt = 1 / sampleRate;
    if (this.pps) {
      // pulses: a 2 ms click on the leading edge of each pulse, on the second (and every tenth of it at 10 PPS)
      for (let i = 0; i < n; i++) {
        const t = t0 + i * dt, ph = (((t * this.pps) % 1) + 1) % 1 / this.pps;
        const v = ph < 0.002 ? this.level * (1 - ph / 0.002) : 0;
        for (const ch of out) ch[i] = v;
      }
      return true;
    }
    for (let i = 0; i < n; i++) {
      let acc = 0;
      for (let k = 0; k < 4; k++) {
        const t = t0 + (i + k / 4) * dt;
        acc += this.at(((t % 86400) + 86400) % 86400);
      }
      const v = acc / 4;
      for (const ch of out) ch[i] = v;
    }
    return true;
  }
}
registerProcessor('wbs-ltc-out', WbsLtcOut);
`;

/**
 * The speaker of the page: one AudioContext and one worklet, one generator at a time.
 *
 * Why: LISTEN on each generator (index.ts) and the 1PPS / 10PPS keys use the same output.
 */
class LtcSpeaker {
  private ctx: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  /** The number of the generator that plays, 0 = none. */
  playing = 0;
  private listeners = new Set<() => void>();
  /** Calls `cb` when the speaker starts or stops. Why: the LISTEN keys show which generator plays. */
  onChange(cb: () => void): void { this.listeners.add(cb); }
  /** Tells each listener of a change. Why: one place for each change of state. */
  private emit(): void { this.listeners.forEach((cb) => cb()); }

  /**
   * Gives the seconds after midnight at time 0 of the audio clock, for a reference `shift` seconds from UTC.
   *
   * Why: the worklet makes each sample from its time of day. getOutputTimestamp lines the audio clock up with the
   * wall clock.
   */
  private offset(shift: number): number {
    const ctx = this.ctx!;
    const ts = ctx.getOutputTimestamp?.();
    const ctxT = ts?.contextTime ?? ctx.currentTime;
    const wall = ts?.performanceTime ? (performance.timeOrigin + ts.performanceTime) / 1000 : Date.now() / 1000;
    return (wall + shift) % 86400 - ctxT;
  }

  /**
   * Plays generator `n` at `rate` and `shift`. With `pps` 1 or 10, it plays pulses (one click each) and not LTC; then
   * `rate` is not used.
   *
   * Why: LISTEN calls it after the warning. The first call makes the AudioContext, from a click of the user.
   */
  async play(n: number, rate: SpeakerRate, shift: number, pps = 0): Promise<void> {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
      await this.ctx.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);
      this.node = new AudioWorkletNode(this.ctx, 'wbs-ltc-out', { numberOfInputs: 0, outputChannelCount: [2] });
      this.node.connect(this.ctx.destination);
    }
    await this.ctx.resume();
    this.node!.port.postMessage({ on: true, pps, num: rate.num, den: rate.den, drop: rate.drop, off: this.offset(shift), level: pps ? 0.5 : 0.1 });
    this.playing = n;
    this.emit();
  }

  /** Sends a new rate or shift to the worklet while a generator plays. Why: the user can change them during LISTEN. */
  retune(rate: SpeakerRate, shift: number): void {
    if (!this.playing || !this.node) return;
    this.node.port.postMessage({ num: rate.num, den: rate.den, drop: rate.drop, off: this.offset(shift) });
  }

  /** Stops the sound and suspends the context. Why: LISTEN again, or another key, stops it. */
  stop(): void {
    this.node?.port.postMessage({ on: false });
    void this.ctx?.suspend();
    this.playing = 0;
    this.emit();
  }
}

/** The one speaker of the page. Why: index.ts and the other faces share it. */
export const speaker = new LtcSpeaker();
