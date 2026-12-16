# LTC: the timecode generators and the TC-R reader

LTC.WBSps.ca holds the LTC generators and the TC-R timecode reader of the Ward-Beck XTM.

- The XTM shows them as the **LTC** bucket, in the **SCIENCE** drop-up of the footer.
- The Ward-Beck Audio Tap runs them (`/api/ltc`, crate `wbs-ltc`).
- The user asked for them (user, 2026-12-06: "LTC generators TC24 TC25 TC29 TC30 TC59 TC60 TC100 … take a 1PPS from
  the NTP generator and create new mono transmitters … 3 generators per LTC frequency: UTC, Computer time and OFFSET
  for the user to specify from a red list").

Seven rates (TC24 TC25 TC29 TC30 TC59 TC60 TC100) × three references (UTC, computer time, a user OFFSET) give 21 mono
48 kHz MXL flows `wbs-ltc-<rate>-<utc|computer|offset>`. Each flow has its own AES67 transmitter. TC100 TAI is the
22nd flow. The house timecode comes from the MXL clock.

## The modules

| Module | What it does |
|---|---|
| **TCGMXL** | The MXL clock: TAI at 100 fps (always runs, sent as LTC on its own AES67 transmitter, .182) and LEAP (TAI − UTC, 37 s). |
| **TCG24 … TCG100** | One rate each. Three generators: UTC (green), COMPUTER TIME (blue), OFFSET (yellow). Each has LISTEN and RUN. The big screen shows the two frame digits of the running generator. |
| **SKOTEL TCG-80** | A time code generator between TCG60 and TCG100. Four banks of red digits, thumbwheels, SET TIME, RUN / HOLD, MODE, TIME / DATE / ST309, POWER. While on, it writes `wbs-ltc-skotel`. |
| **TC-R** | The reader: two receivers, their timecodes and lamps, OFFSET 2 − 1, RATE, USER BITS, BITS, the AUDIO scope (hold the model number), POP OUT (`/tcr`) and TCRC (`/tcrc`). |

## Controls

| Control | What it does |
|---|---|
| RUN | Starts or stops one generator: its flow and its transmitter. The lamp is lit while they run. TC100 UTC and TC100 TAI always run. Without the Tap, RUN is dim. |
| OFFSET | The red pick of the OFFSET generator: UTC plus a zone offset from the list. |
| UTC lamp | Lit while NTP is synchronized. |
| LISTEN | Makes the LTC of the generator in the browser (`web/ltc-speaker.ts`, no Tap necessary) and plays it on the speakers of this computer at −20 dBFS. LTC is a loud, harsh buzz: the first push shows a warning on the generator (yellow, blinking LOUD! / AGAIN). A second push within 6 s plays. A push while it plays stops it. |
| RECEIVER, RECEIVER 2 (TC-R) | The flow that each receiver reads: the started LTC first, then the other flows. The default is TC100 UTC. |

## API

```
GET  /api/ltc   {running, ntp: {synchronized, pps}, local_offset_s, offsets: [{s, label}], error, rates: [{key, model,
                 fps, name, drop, offset_s, gens: [{ref, flow_id, label, tc, shift_s, locked, active}]}], reader,
                 reader2, compare, skotel}
POST /api/ltc   {"key": "29df", "offset_s": 19800}               the OFFSET of that rate
POST /api/ltc   {"key": "29df", "ref": "utc", "active": true}    start or stop one generator
POST /api/ltc   {"reader": {"source": "<flow id>", "channel": 0}} TC-R receiver 1 ("reader2": receiver 2)
POST /api/ltc   {"skotel": {"power", "run", "mode", "from_s", "show", "zone_min"}}  the TCG-80
```

The Tap keeps the settings in `ltc.json`, `ltc-reader.json` and `ltc-reader-2.json` beside its log. The parameters
`ltc/<rate key>/<ref>/active` give RUN to IS-07, IS-12, the API card and LOGIC.

## Files

| File | Job |
|---|---|
| `rust/src/lib.rs` | The names of the generators, the shared state, `GET`/`POST /api/ltc`, the devices list and the start |
| `rust/src/writer.rs` | The writing loop: each active generator into its MXL flow, on the TAI clock |
| `rust/src/clock.rs` | The offset of the local zone and the NTP state, read on a side thread |
| `rust/src/store.rs` | The settings in `ltc.json` |
| `rust/src/reader.rs` | TC-R: the two LTC readers and their compare |
| `rust/src/skotel.rs` | The SKOTEL TCG-80 generator (`wbs-ltc-skotel`) |
| `rust/src/plugin.rs` | The plugin for the Tap host: the route, the signal path and the parameters |
| `rust/build.rs` | Writes the endpoint catalogue of the plugin |
| `web/index.ts` | The face: `LtcView`, the TCG modules and their clicks |
| `web/ltc.ts` | The client of the Tap: the poll of `GET /api/ltc` and the `POST`s |
| `web/timecode.ts` | The timecode arithmetic: the rates, the label of an instant and the way back |
| `web/tc-split.ts` | The split timecode screen (HH:MM:SS: and FF) |
| `web/MXL.ts` | The TCGMXL module |
| `web/SKOTEL.ts` | The SKOTEL TCG-80 module |
| `web/TCR.ts` | The TC-R module |
| `web/tcr-page.ts` | The pop-out pages `/tcr` and `/tcrc` |
| `web/ltc-speaker.ts` | LISTEN: the LTC encoder in an AudioWorklet, on the speakers of this computer |
| `web/ltc.css`, `web/skotel.css` | The styles of the faces |
| `test/module-test.json` | The checks for `tools/module-test.mjs` (see [TEST.md](TEST.md)) |

The face is mounted in [XTM.WBSps.ca](https://github.com/WardBeckSystems/XTM.WBSps.ca) as `LTC.WBSps.ca/`. The
plugin is mounted in the [Ward-Beck Audio Tap](https://github.com/WardBeckSystems/Ward-Beck-Audio-Tap) as
`modules/LTC.WBSps.ca/` and builds in its workspace. The face imports only the XTM shell (`src/`).

## Licence

Licensed under the Apache License 2.0 (see LICENSE and NOTICE). © 2016 Tony Kuzub, contributor and maintainer.
