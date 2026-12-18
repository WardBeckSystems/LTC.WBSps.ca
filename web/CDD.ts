/*! Copyright (c) 2016 Tony Kuzub, contributor and maintainer (i@like.audio). Licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Ward-Beck Systems is a trademark (Ward-Beck.com - Ward-Beck.ca). */
/**
 * M752D, the clock distribution driver (LEITCH theme: CDD-5400): an LTC return-patch receiver for monitoring many lines
 * of LTC. Two modules, DRIVE 1 and DRIVE 2, two units each, in rack 2 of the LTC bucket.
 *
 * Why: the user asked for it (user, 2026-12-17: "add a leitch CDD5400 that is an LTC clock distribution amplifier that
 * checks the line to make sure it's getting the signal over sdp", "it should detect faults", "like feedback and return
 * patches", "it's a LTC return patch receiver that is only for monitoring lots of LTC", "so a signal is generated, from
 * it", "then it is sent to a device and sent back to a receiver and it is looked at", "since it's an MXL slow"), from a
 * photograph of the CDD-5400 (DRIVE 1 A B, ALARM OFF, FAILURE 1 … 16, PWR; DRIVE 2 the same).
 *
 * Each drive:
 * - DRIVE: a square lamp key, lit while its LTC (wbs-ltc-cdd-<n>, 30 fps UTC) is written and its transmitter sends.
 * - The sixteen FAILURE lamps, one a return line: dark (not patched), green (ok), red (a fault). Push one to pick it.
 * - The picked line: its RETURN pick (the flow the device sends back) and, on its red screen, what the Tap judged.
 * - The dot alarm (big yellow, blinking) while a line is in fault; ALARM OFF silences it until all are ok again.
 * - PWR: lit while the Tap answers.
 *
 * The Tap judges (LTC.WBSps.ca/rust/src/cdd.rs): FEEDBACK, DOUBLE, CROSS, FOREIGN, LATE, FROZEN, NO LTC, NO SIGNAL. A
 * fault shows only after it held 3 s (MXL is slow).
 *
 * Why a separate file: the M752D is one module, apart from the generators (index.ts). index.ts calls `cddHtml`,
 * `paintCdd` and `wireCdd`.
 */

import { ltc } from './ltc';
import { tapBase } from '../../src/core/tap-base';
import { racks } from '../../src/audio/engine/racks';
import { setDotName, setDotAlarm, clearDotAlarm } from '../../src/views/xtm/lib/dot-name';

/** The address of the Tap. Why: the POSTs go to the Tap that the poll reads. */
const DAEMON = tapBase();
/** One return line as GET /api/ltc "cdd" gives it. */
export interface CddLine { n: number; source: string; channel: number; label: string; state: string; delay_ms: number | null; tc: string | null; user: string | null; rms_dbfs: number }
/** One drive as GET /api/ltc "cdd" gives it. */
export interface CddDrive { n: number; flow_id: string; label: string; on: boolean; tc: string | null; user: string; faults: number; alarm: boolean; alarm_off: boolean; lines: CddLine[] }
/** The "cdd" part of GET /api/ltc. */
export interface CddState { drives: CddDrive[]; hold_fault_s: number; late_ms: number }

/** The words on the red screen for each verdict (8 columns). Why: the Tap's words are for the API. */
const SAYS: Record<string, string> = {
  off: 'NO PATCH', ok: 'OK', 'no-signal': 'NO SIGNL', 'no-ltc': 'NO LTC', feedback: 'FEEDBACK', double: 'DOUBLE',
  cross: 'CROSS', foreign: 'FOREIGN', late: 'LATE', frozen: 'FROZEN',
};
/** What each verdict means, for the tooltip. */
const MEANS: Record<string, string> = {
  off: 'nothing patched to this line', ok: 'this drive\'s code is back, on time', 'no-signal': 'no flow, or silence',
  'no-ltc': 'sound, but no LTC', feedback: 'patched straight back to a drive: no device in the loop', double: 'the same return is on another line too',
  cross: 'the other drive\'s code: a return patched to the wrong line', foreign: 'LTC that no drive made: a return patch from somewhere else',
  late: 'this drive\'s code, but late', frozen: 'this drive\'s code, but its time stands still',
};
/** The line picked on each drive (from 0). Why: the RETURN pick and the red screen show one line. */
const picked = [0, 0];

/** Gives the state of drive `d` (from 0), if the Tap has the M752D. */
const driveOf = (d: number): CddDrive | undefined => (ltc.state as unknown as { cdd?: CddState } | null)?.cdd?.drives[d];
/** Escapes text for HTML. */
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** Gives the RETURN pick of the picked line of drive `d`: every flow but the M752D's own drives first, then those. */
function returnPick(d: number, s: CddDrive | undefined): string {
  const ln = s?.lines[picked[d]], cur = ln?.source ?? '';
  const opt = (id: string, label: string) => `<option value="${esc(id)}"${id === cur ? ' selected' : ''}>${esc(label)}</option>`;
  const flows = racks.flows;
  const lost = cur && !flows.some((f) => f.id === cur) ? opt(cur, ln?.label || cur) : '';
  const dis = !ltc.online ? ' disabled title="Start the Ward-Beck Audio Tap: it reads the returns"' : !s ? ' disabled title="This Ward-Beck Audio Tap has no M752D: install the new one"' : '';
  return `<select class="cdd-rx" data-cdd-rx="${d}" aria-label="M752D drive ${d + 1} line ${picked[d] + 1} return"${dis}>
    <option value="">${!ltc.online ? 'no TAP' : '— no patch —'}</option>${lost}${flows.map((f) => opt(f.id, `${f.label} (${f.channels})`)).join('')}</select>`;
}

/** Gives the HTML of DRIVE `d` (from 0). Why: index.ts puts both in rack 2. */
export function cddHtml(d: number): string {
  const s = driveOf(d), on = !!s?.on;
  const lamps = Array.from({ length: 16 }, (_, l) => {
    const st = s?.lines[l]?.state ?? 'off';
    const cls = st === 'ok' ? ' lit' : st === 'off' ? '' : ' lit cdd-fault';
    return `<button type="button" class="cdd-line${l === picked[d] ? ' cdd-picked' : ''}" data-cdd-line="${d}:${l}" aria-pressed="${l === picked[d]}" aria-label="Drive ${d + 1} line ${l + 1}: ${esc(SAYS[st] ?? st)}" title="LINE ${l + 1}: ${esc(MEANS[st] ?? st)}${s?.lines[l]?.source ? ` (${esc(s.lines[l].label || s.lines[l].source)})` : ''}"><i class="ir-led ir-led-${st === 'ok' ? 'green' : 'red'}${cls}"></i><b>${l + 1}</b></button>`;
  }).join('');
  return `<section class="wbs-mod ltc-mod cdd-mod" data-rack-units="2" style="--rack-units:2" data-cdd="${d}" aria-label="M752D Clock Distribution Driver, drive ${d + 1}" title="M752D drive ${d + 1}: sends LTC out, reads sixteen returns, lights a fault on any line">
    <div class="wbs-mod-top"><span>WBS</span><i class="wbs-screw"></i><span data-homage="CDD-5400">M752D</span></div>
    <div class="wbs-mod-grp cdd-head">
      <span class="cdd-key"><button type="button" class="ir-led ir-led-green ir-led-sq cdd-drive${on ? ' lit' : ''}" data-cdd-drive="${d}" aria-pressed="${on}" aria-label="DRIVE ${d + 1}"${ltc.online && s ? ' title="DRIVE: the LTC out and its transmitter (lit while they run)"' : ' disabled'}></button><b>DRIVE ${d + 1}</b></span>
      <span class="cdd-key"><button type="button" class="ir-led ir-led-amber ir-led-sq cdd-alarm-off${s?.alarm_off ? ' lit' : ''}" data-cdd-alarm-off="${d}" aria-pressed="${!!s?.alarm_off}" aria-label="ALARM OFF"${ltc.online && s?.faults ? ' title="ALARM OFF: quiet until every line is ok again"' : ' disabled'}></button><b>ALARM OFF</b></span>
      <span class="cdd-key"><i class="ir-led ir-led-green${ltc.online ? ' lit' : ''}" title="PWR: the Tap answers"></i><b>PWR</b></span>
    </div>
    <div class="wbs-mod-grp"><span class="dm-name cdd-tc" data-cdd-tc="${d}" style="--dm-cols:11" title="the time this drive sends"></span></div>
    <div class="wbs-mod-grp"><div class="ltc-legend">FAILURE</div><div class="cdd-lines">${lamps}</div></div>
    <div class="wbs-mod-grp"><div class="ltc-legend">LINE ${picked[d] + 1} RETURN</div>${returnPick(d, s)}
      <span class="dm-name cdd-say" data-cdd-say="${d}" style="--dm-cols:8"></span><span class="dm-name cdd-ms" data-cdd-ms="${d}" style="--dm-cols:8" title="how far the return is behind the drive"></span></div>
    <div class="wbs-mod-grp"><span class="dm-alarm cdd-alarm" data-cdd-alarm="${d}"></span></div>
    <div class="wbs-mod-does">Clock Distribution Driver</div>
  </section>`;
}

/** Gives the two drives, rack 2 of the LTC bucket. Why: the rack of ten is full; the M752D starts the next. */
export function cddRackHtml(): string {
  return `<div style="display:contents" data-rack-break="rack">${cddHtml(0)}</div>${cddHtml(1)}`;
}

/** Draws the screens of both drives: the drive's time, the picked line's verdict and delay, the alarm. */
export function paintCdd(root: Element): void {
  for (let d = 0; d < 2; d++) {
    const s = driveOf(d), ln = s?.lines[picked[d]];
    setDotName(root.querySelector(`[data-cdd-tc="${d}"]`), s?.on && s.tc ? s.tc : '--:--:--:--', 11, s?.on ? 'green' : 'red');
    setDotName(root.querySelector(`[data-cdd-say="${d}"]`), ln ? SAYS[ln.state] ?? ln.state.toUpperCase() : ltc.online ? 'UPDATE' : 'NO TAP', 8, ln?.state === 'ok' ? 'green' : 'red');
    const ms = ln?.delay_ms;
    setDotName(root.querySelector(`[data-cdd-ms="${d}"]`), ln && ln.state !== 'off' && ms != null ? `${ms >= 0 ? '+' : ''}${ms} MS` : '', 8, ln?.state === 'ok' ? 'green' : 'red');
    const a = root.querySelector(`[data-cdd-alarm="${d}"]`);
    const bad = s?.alarm ? s.lines.find((x) => x.state !== 'ok' && x.state !== 'off') : undefined;
    if (bad) setDotAlarm(a, `LINE ${bad.n}: ${SAYS[bad.state] ?? bad.state}`, 10);
    else clearDotAlarm(a);
  }
}

/** Sends one change of the M752D to the Tap. */
async function post(cdd: Record<string, unknown>, redraw: () => void): Promise<void> {
  try {
    const d = await (await fetch(`${DAEMON}/api/ltc`, { method: 'POST', body: JSON.stringify({ cdd }) })).json();
    if (d?.rates) (ltc as unknown as { state: unknown }).state = d;
  } catch { /* The next poll gives the state. */ }
  redraw();
}

/** Wires the keys, the lamps and the RETURN picks. Why: index.ts calls it one time. */
export function wireCdd(el: HTMLElement, redraw: () => void): void {
  el.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const line = t.closest<HTMLButtonElement>('button[data-cdd-line]');
    if (line) { const [d, l] = line.dataset.cddLine!.split(':').map(Number); picked[d] = l; redraw(); return; }
    const drv = t.closest<HTMLButtonElement>('button[data-cdd-drive]');
    if (drv && !drv.disabled) { const d = +drv.dataset.cddDrive!; void post({ drive: d + 1, on: !driveOf(d)?.on }, redraw); return; }
    const off = t.closest<HTMLButtonElement>('button[data-cdd-alarm-off]');
    if (off && !off.disabled) { const d = +off.dataset.cddAlarmOff!; void post({ drive: d + 1, alarm_off: !driveOf(d)?.alarm_off }, redraw); }
  });
  el.addEventListener('change', (e) => {
    const s = (e.target as HTMLElement).closest<HTMLSelectElement>('select[data-cdd-rx]');
    if (!s) return;
    const d = +s.dataset.cddRx!;
    void post({ drive: d + 1, line: picked[d] + 1, source: s.value, channel: 0 }, redraw);
  });
}

/** Gives the shape of the M752D for the poll: what changes the HTML (not the times). Why: ltc.ts draws again on a new shape. */
export function cddShape(s: unknown): string {
  const c = (s as { cdd?: CddState } | null)?.cdd;
  return JSON.stringify(c?.drives.map((d) => [d.on, d.alarm_off, d.faults, d.lines.map((l) => [l.state, l.source, l.label])]) ?? null);
}
