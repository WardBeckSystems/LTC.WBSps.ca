/*! Copyright (c) 2016 Tony Kuzub, contributor and maintainer (i@like.audio). Licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Ward-Beck Systems is a trademark (Ward-Beck.com - Ward-Beck.ca). */
/**
 * M752S, the NRC time signal: in the minute before the mark a pip each second from 20 to 11 seconds to go, ten seconds
 * of silence, then the long tone on the mark. Each hour (the default) or each minute.
 *
 * Why: the user asked for it (user, 2026-12-17: "in the timing module, I would like a NRC tone generator … at the top
 * of the hour or at the next top of the minute a tone would beep 20..10 then ten seconds of silence then a TONE on the
 * hour. This should be on by default for the hour", "this can be wasm", "then there can be an MXL flow of it", "and a
 * MUTE to local speakers").
 *
 * - The signal is one piece of Rust (Ward-Beck-Generators rust/src/nrc.rs). The Tap writes it as the MXL flow
 *   wbs-ltc-nrc (LTC.WBSps.ca rust/src/nrc.rs); this browser plays it on its speakers from the same code as
 *   WebAssembly (wbs-web-dsp.wasm, wbs_nrc) in an AudioWorklet.
 * - ON: the Tap's flow (lit while it is written and sent). HOUR / MINUTE: where the mark is. MUTE: this browser's
 *   speakers (lit: quiet). A browser plays only after a click: the speakers start at the first click on the page.
 * - The screen counts down to the mark; the lamp lights with each pip and with the tone.
 *
 * Why a separate file: the M752S is one module. index.ts calls `nrcHtml`, `paintNrc` and `wireNrc`.
 */

import { ltc } from './ltc';
import { tapBase } from '../../src/core/tap-base';
import { setDotName } from '../../src/views/xtm/lib/dot-name';

/** The Tap's part of GET /api/ltc "nrc" (nrc.rs). */
export interface NrcState { flow_id: string; label: string; on: boolean; minute: boolean; part: string; to_mark_s: number }
/** The address of the Tap. */
const DAEMON = tapBase();
/** The keys of this browser: its speakers muted, and the mark while no Tap answers. */
const MUTE_KEY = 'xtm.nrc.mute', MINUTE_KEY = 'xtm.nrc.minute';
const stored = (k: string) => { try { return localStorage.getItem(k) === '1'; } catch { return false; } };
const store = (k: string, on: boolean) => { try { localStorage.setItem(k, on ? '1' : '0'); } catch { /* private window */ } };

/** Gives the Tap's NRC, if it has the M752S. */
const tapNrc = (): NrcState | undefined => (ltc.state as unknown as { nrc?: NrcState } | null)?.nrc;
/** Gives the mark: each minute (true) or each hour; the Tap's while it answers, else this browser's. */
const everyMinute = (): boolean => tapNrc()?.minute ?? stored(MINUTE_KEY);

/** Gives seconds of the local day now. Why: the mark is the local top of the hour, as the Tap has it. */
const localSecs = (ms = Date.now()) => { const d = new Date(ms); return ((ms / 1000 - d.getTimezoneOffset() * 60) % 86400 + 86400) % 86400; };
/** Gives the part of the signal at `t` (nrc.rs `part`, the lamp only: the sound comes from the WebAssembly). */
function part(t: number, minute: boolean): 'idle' | 'pip' | 'gap' | 'silence' | 'dash' {
  const s = Math.floor(t) % 60, m = Math.floor(t / 60) % 60, f = t - Math.floor(t);
  const before = minute || m === 59, on = minute || m === 0;
  if (on && s === 0 && f < 1.0) return 'dash';
  if (before && s >= 40 && s <= 49) return f < 0.3 ? 'pip' : 'gap';
  if (before && s > 49) return 'silence';
  return 'idle';
}

/**
 * The AudioWorklet: it runs wbs_nrc of the WebAssembly for each block, from the time of day of its first sample.
 * Why a Blob URL: the face needs no file of its own on the server.
 */
const WORKLET = `
class NrcProcessor extends AudioWorkletProcessor {
  constructor(o) {
    super();
    this.x = new WebAssembly.Instance(o.processorOptions.module, {}).exports;
    this.at = o.processorOptions.at; this.minute = 0; this.mute = 1;
    this.port.onmessage = (e) => { Object.assign(this, e.data); };
  }
  process(_i, outs) {
    const out = outs[0], n = out[0].length;
    if (this.mute) { for (const c of out) c.fill(0); return true; }
    const t0 = ((this.at + currentFrame / sampleRate) % 86400 + 86400) % 86400;
    this.x.wbs_nrc(t0, n, sampleRate, this.minute);
    const io = new Float32Array(this.x.memory.buffer, this.x.wbs_io(), n);
    for (const c of out) c.set(io);
    return true;
  }
}
registerProcessor('wbs-nrc', NrcProcessor);`;

/** The speakers of this browser: the context, the worklet, and its state. */
const speakers = { ctx: null as AudioContext | null, node: null as AudioWorkletNode | null, starting: false };

/** Starts the speakers (from a click). Why: a browser plays only after the user did something on the page. */
async function startSpeakers(): Promise<void> {
  if (speakers.node || speakers.starting) return;
  speakers.starting = true;
  try {
    const mod = await WebAssembly.compile(await (await fetch('./wbs-web-dsp.wasm')).arrayBuffer());
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
    await ctx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    // The time of day at frame 0 of the audio clock (getOutputTimestamp lines the clocks up), the output latency in.
    const ts = ctx.getOutputTimestamp?.();
    const wall = ts?.performanceTime ? performance.timeOrigin + ts.performanceTime : Date.now();
    const at = localSecs(wall) - (ts?.contextTime ?? ctx.currentTime) + (ctx.outputLatency || ctx.baseLatency || 0);
    const node = new AudioWorkletNode(ctx, 'wbs-nrc', { numberOfInputs: 0, outputChannelCount: [2], processorOptions: { module: mod, at } });
    node.connect(ctx.destination);
    Object.assign(speakers, { ctx, node });
    tell();
  } catch { /* no WebAssembly or no audio: the speakers stay off */ }
  speakers.starting = false;
}
/** Tells the worklet the mark and MUTE. */
function tell(): void {
  speakers.node?.port.postMessage({ minute: everyMinute() ? 1 : 0, mute: stored(MUTE_KEY) ? 1 : 0 });
  if (speakers.ctx?.state === 'suspended') void speakers.ctx.resume();
}

/** Gives the HTML of the M752S. Why: index.ts puts it in rack 2, after the M752D. */
export function nrcHtml(): string {
  const s = tapNrc(), minute = everyMinute(), mute = stored(MUTE_KEY);
  const key = (data: string, lit: boolean, colour: string, name: string, title: string, off = false) =>
    `<span class="nrc-key"><button type="button" class="ir-led ir-led-${colour} ir-led-sq nrc-btn${lit ? ' lit' : ''}" ${data} aria-pressed="${lit}" aria-label="${name}" title="${title}"${off ? ' disabled' : ''}></button><b>${name}</b></span>`;
  return `<section class="wbs-mod ltc-mod nrc-mod" aria-label="M752S NRC Time Signal" title="M752S: the NRC time signal, pips then ten seconds of silence, the tone on the mark">
    <div class="wbs-mod-top"><span>WBS</span><i class="wbs-screw"></i><span>M752S</span></div>
    <div class="wbs-mod-grp"><div class="ltc-legend">TO THE MARK</div><span class="dm-name nrc-count" data-nrc-count style="--dm-cols:5"></span>
      <div class="nrc-lamp-row"><i class="ir-led ir-led-amber nrc-lamp" data-nrc-lamp title="lit with each pip and with the tone"></i></div></div>
    <div class="wbs-mod-grp nrc-keys">
      ${key('data-nrc-on', !!s?.on, 'green', 'ON', ltc.online && s ? 'ON: the MXL flow wbs-ltc-nrc and its transmitter (lit while they run)' : 'the Tap makes the flow: start the Ward-Beck Audio Tap', !ltc.online || !s)}
      ${key('data-nrc-mark="hour"', !minute, 'green', 'HOUR', 'the mark: the top of each hour')}
      ${key('data-nrc-mark="minute"', minute, 'green', 'MINUTE', 'the mark: the top of each minute')}
      ${key('data-nrc-mute', mute, 'red', 'MUTE', 'MUTE: this browser\'s speakers quiet (lit). They play after the first click on the page.')}
    </div>
    <div class="wbs-mod-does">NRC Time</div>
  </section>`;
}

/** Draws the countdown and the lamp, each frame while the rack shows. */
export function paintNrc(root: Element): void {
  const minute = everyMinute(), t = localSecs();
  const period = minute ? 60 : 3600, left = Math.ceil(period - (t % period)) % period;
  setDotName(root.querySelector('[data-nrc-count]'), `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`, 5, 'red');
  const p = part(t, minute);
  root.querySelector('[data-nrc-lamp]')?.classList.toggle('lit', p === 'pip' || p === 'dash');
}

/** Wires the keys, and starts the speakers on the first click on the page. Why: index.ts calls it one time. */
export function wireNrc(el: HTMLElement, redraw: () => void): void {
  const first = () => { if (!stored(MUTE_KEY)) void startSpeakers(); };
  document.addEventListener('pointerdown', first, { once: true, capture: true });
  const post = async (nrc: Record<string, unknown>) => {
    try {
      const d = await (await fetch(`${DAEMON}/api/ltc`, { method: 'POST', body: JSON.stringify({ nrc }) })).json();
      if (d?.rates) (ltc as unknown as { state: unknown }).state = d;
    } catch { /* The next poll gives the state. */ }
    tell();
    redraw();
  };
  el.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const b = t.closest<HTMLButtonElement>('button[data-nrc-on], button[data-nrc-mark], button[data-nrc-mute]');
    if (!b || b.disabled) return;
    if (b.hasAttribute('data-nrc-on')) { void post({ on: !tapNrc()?.on }); return; }
    if (b.dataset.nrcMark) {
      const minute = b.dataset.nrcMark === 'minute';
      store(MINUTE_KEY, minute);
      if (tapNrc()) { void post({ minute }); return; }
      tell(); redraw(); return;
    }
    store(MUTE_KEY, !stored(MUTE_KEY));
    if (!stored(MUTE_KEY)) void startSpeakers();
    tell(); redraw();
  });
}

/** The shape of the M752S for the poll: what changes the HTML. */
export function nrcShape(s: unknown): string {
  const n = (s as { nrc?: NrcState } | null)?.nrc;
  return JSON.stringify(n ? [n.on, n.minute] : null);
}
