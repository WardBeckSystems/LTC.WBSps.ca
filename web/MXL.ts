/*! Copyright (c) 2016 Tony Kuzub, contributor and maintainer (1@like.audio). Licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Ward-Beck Systems is a trademark (Ward-Beck.com - Ward-Beck.ca). */
/**
 * MXL, the machine's clock (user, 2026-12-06: "as much machine time as possible", "MXL should go towards this",
 * "everything recorded should be using this time code. the rest are just there for convenience"): the clock every MXL
 * flow is indexed by, first in the LTC rack.
 *
 *   TAI       always running (user, 2026-12-06: "the TAI should be RUNNING all the time"); the time of day on TAI (no leap seconds) at 100 fps: what the flows' heads count; its RUN sends it as
 *             LTC on its own AES67 transmitter (user: "TAI should have an AES67 generator … LTC"; the TAP's TC100 TAI)
 *   LEAP      TAI − UTC (37 s): TC UTC 100, what everything recorded carries, is TAI less this
 *
 * No SAMPLE counter (user, 2026-12-08: "this counter is too much. not needed").
 * From this computer's clock (the TAP's is the same machine's, kept by NTP), drawn each frame while the rack shows.
 */

import { setDotName } from '../../src/views/xtm/lib/dot-name';
import { RATES, label, ltc, tcSplitHtml, paintTcSplit } from './ltc';

const TAI_S = 37;
const R100 = RATES.find((r) => r.key === '100')!;

export function mxlHtml(): string {
  return `<section class="wbs-mod ltc-mod mxl-clk" aria-label="MXL clock" title="MXL: the clock every flow is indexed by (TAI); everything recorded carries TC UTC 100 from it">
    <div class="wbs-mod-top"><span>WBS</span><i class="wbs-screw"></i><span>TCGMXL</span></div>
    <div class="wbs-mod-grp ltc-gen"><div class="ltc-legend">TAI</div>${tcSplitHtml('data-mxl="tai"')}
      <span class="ltc-run-row"><button type="button" class="ir-led ir-led-green ir-led-sq ltc-start${ltc.online ? ' lit' : ''}" data-ltc-start="100:tai" aria-label="TC100 TAI RUN" aria-pressed="${ltc.online}"${ltc.online ? ' disabled title="TAI always runs: LTC on its own AES67 transmitter (.182)"' : ' disabled title="Start the Ward-Beck Audio Tap: it makes the timecode"'}></button><b>RUN</b></span></div>
    <div class="wbs-mod-grp ltc-gen"><div class="ltc-legend">LEAP</div><span class="dm-name" data-mxl="leap" style="--dm-cols:5"></span></div>
    <div class="wbs-mod-does">SMPTE LTC / GEN TAI</div>
  </section>`;
}

let leapShown = false;
export function paintMxl(root: HTMLElement): void {
  const tai = Date.now() / 1000 + TAI_S;
  paintTcSplit(root.querySelector('[data-mxl="tai"]'), label(R100, ((tai % 86400) + 86400) % 86400), 'green');
  const leap = root.querySelector('[data-mxl="leap"]');
  if (leap && !(leapShown && leap.childElementCount)) { leapShown = true; setDotName(leap, `${TAI_S} S`, 5, 'green'); }
}
