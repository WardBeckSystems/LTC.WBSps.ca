/*! Copyright (c) 2016 Tony Kuzub, contributor and maintainer (i@like.audio). Licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Ward-Beck Systems is a trademark (Ward-Beck.com - Ward-Beck.ca). */
/**
 * The M752G of the MXL clock (GEN TAI): the clock of the machine, the clock that indexes each MXL flow. It is the
 * first module in the LTC rack.
 *
 * Why: the user asked for it (user, 2026-12-06: "as much machine time as possible", "MXL should go towards this",
 * "everything recorded should be using this time code. the rest are just there for convenience"). Why a separate file:
 * the module is one job, apart from the generators of the rates (index.ts). index.ts calls `mxlHtml` and `paintMxl`.
 *
 *   TAI       Always runs (user, 2026-12-06: "the TAI should be RUNNING all the time"). The time of day on TAI (no leap
 *             seconds) at 100 fps: what the heads of the flows count. Its RUN sends it as LTC on its own AES67
 *             transmitter (user: "TAI should have an AES67 generator … LTC"; the TC100 TAI of the Tap).
 *   LEAP      TAI − UTC (37 s). TC UTC 100, which each recording carries, is TAI minus this.
 *
 * No SAMPLE counter (user, 2026-12-08: "this counter is too much. not needed").
 * The time comes from the clock of this computer (the Tap runs on the same machine, with NTP). The module draws it
 * at each frame while the rack shows.
 */

import { setDotName } from '../../src/views/xtm/lib/dot-name';
import { RATES, label, ltc, tcSplitHtml, paintTcSplit } from './ltc';

/** TAI − UTC, in seconds. Why: the TAI screen and the LEAP screen show it. */
const TAI_S = 37;
/** The 100 fps rate. Why: the TAI screen counts at 100 fps. */
const R100 = RATES.find((r) => r.key === '100')!;

/** Gives the HTML of the MXL clock module. Why: index.ts puts it first in the rack. */
export function mxlHtml(): string {
  return `<section class="wbs-mod ltc-mod mxl-clk" aria-label="M752G MXL clock" title="M752G: the clock every flow is indexed by (TAI); everything recorded carries TC UTC 100 from it">
    <div class="wbs-mod-top"><span>WBS</span><i class="wbs-screw"></i><span>M752G</span></div>
    <div class="wbs-mod-grp ltc-gen"><div class="ltc-legend">TAI</div>${tcSplitHtml('data-mxl="tai"')}
      <span class="ltc-run-row"><button type="button" class="ir-led ir-led-green ir-led-sq ltc-start${ltc.online ? ' lit' : ''}" data-ltc-start="100:tai" aria-label="TC100 TAI RUN" aria-pressed="${ltc.online}"${ltc.online ? ' disabled title="TAI always runs: LTC on its own AES67 transmitter (.182)"' : ' disabled title="Start the Ward-Beck Audio Tap: it makes the timecode"'}></button><b>RUN</b></span></div>
    <div class="wbs-mod-grp ltc-gen"><div class="ltc-legend">LEAP</div><span class="dm-name" data-mxl="leap" style="--dm-cols:5"></span></div>
    <div class="wbs-mod-does">SMPTE LTC / GEN TAI</div>
  </section>`;
}

/** True after the LEAP screen was drawn. Why: LEAP does not change, so it is drawn one time. */
let leapShown = false;
/** Draws the TAI timecode at each frame, and LEAP one time. Why: index.ts calls it at each frame while the rack shows. */
export function paintMxl(root: HTMLElement): void {
  const tai = Date.now() / 1000 + TAI_S;
  paintTcSplit(root.querySelector('[data-mxl="tai"]'), label(R100, ((tai % 86400) + 86400) % 86400), 'green');
  const leap = root.querySelector('[data-mxl="leap"]');
  if (leap && !(leapShown && leap.childElementCount)) { leapShown = true; setDotName(leap, `${TAI_S} S`, 5, 'green'); }
}
