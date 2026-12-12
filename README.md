# LTC.WBSps.ca

The **LTC** generators of the Ward-Beck XTM (the footer's SCIENCE drop-up): seven rates (TC24 TC25 TC29 TC30 TC59
TC60 TC100) × three references (UTC, computer time, a user OFFSET) = 21 mono 48 kHz MXL flows
`wbs-ltc-<rate>-<utc|computer|offset>`, each with its own AES67 transmitter, and the TC-R reader (TCR) that reads
any of them back. The house timecode comes off the MXL clock.

**LISTEN** on every generator: its LTC made in the browser itself (`web/ltc-speaker.ts`, an AudioWorklet port of the
Tap's ST 12-1 encoder; no Tap needed) and played on this computer's speakers at -20 dBFS. LTC is a loud, harsh buzz:
the first press warns on the generator (yellow, blinking LOUD! / AGAIN), the second within 6 s plays, again stops.

## Layout

The face and the engine go together, one repo:

| | |
|---|---|
| `web/` | the XTM face, mounted in [XTM.WBSps.ca](https://github.com/WardBeckSystems/XTM.WBSps.ca) as `LTC.WBSps.ca/` |
| `rust/` | the [Ward-Beck Audio Tap](https://github.com/WardBeckSystems/Ward-Beck-Audio-Tap) plugin (crate `wbs-ltc`, `/api/ltc`), mounted in the Tap as `modules/LTC.WBSps.ca/` and built in its workspace (it plugs into the Tap's `plugin/` contract) |

Test procedure and link check: [TEST.md](TEST.md).

Copyright (c) 2016 Tony Kuzub, contributor and maintainer (i@like.audio). Licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Ward-Beck Systems is a trademark (Ward-Beck.com - Ward-Beck.ca).
