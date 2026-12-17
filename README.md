# M752G and M752R: the timecode generators and the timecode reader

The **M752G** makes SMPTE timecode (LTC), a clock that travels as sound. The **M752R** reads it and compares two of them.
Use them to give recorders, editors and cameras the same time.

- The XTM shows them as the **LTC** bucket, in the **SCIENCE** drop-up of the footer.
- The Ward-Beck Audio Tap runs them (`/api/ltc`, crate `wbs-ltc`).
- The user asked for them (user, 2026-12-06: "LTC generators TC24 TC25 TC29 TC30 TC59 TC60 TC100 … take a 1PPS from
  the NTP generator and create new mono transmitters … 3 generators per LTC frequency: UTC, Computer time and OFFSET
  for the user to specify from a red list").

Seven rates (TC24 TC25 TC29 TC30 TC59 TC60 TC100) × three references (UTC, computer time, a user OFFSET) give 21 mono
48 kHz MXL flows `wbs-ltc-<rate>-<utc|computer|offset>`. Each flow has its own AES67 transmitter. TC100 TAI is the
22nd flow. The house timecode comes from the MXL clock.

## The modules

All generators have one model number, M752G. The foot of each one tells its rate. The numbers come from the M752 strobe
generator, the catalogue family. Before 2026-12-17 the faces were TCGMXL, TCG24 … TCG100, TCG-80 and TC-R.

| Module | At its foot | What it does |
|---|---|---|
| **M752G** | GEN TAI | The MXL clock: TAI at 100 fps (always runs, sent as LTC on its own AES67 transmitter, .182) and LEAP (TAI − UTC, 37 s). |
| **M752G** × 7 | GEN 24 FPS … GEN 100 FPS (GEN 29.97 DF and GEN 59.94 DF: drop frame) | One rate each. Three generators: UTC (green), COMPUTER TIME (blue), OFFSET (yellow). Each has LISTEN and RUN. The big screen shows the two frame digits of the running generator. |
| **M752G**, the SKOTEL | TIME CODE GENERATOR | Starts from a time that you set. Four banks of red digits, thumbwheels, SET TIME, RUN / HOLD, MODE, TIME / DATE / ST309, POWER. While on, it writes `wbs-ltc-skotel`. |
| **M752R** | TIMECODE READER | Two receivers, their timecodes and lamps, OFFSET 2 − 1, RATE, USER BITS, BITS, the AUDIO scope (hold the model number), POP OUT (`/tcr`) and TCRC (`/tcrc`). |

## Controls

| Control | What it does |
|---|---|
| RUN | Starts or stops one generator: its flow and its transmitter. The lamp is lit while they run. TC100 UTC and TC100 TAI always run. Without the Tap, RUN is dim. |
| OFFSET | The red pick of the OFFSET generator: UTC plus a zone offset from the list. |
| UTC lamp | Lit while NTP is synchronized. |
| LISTEN | Makes the LTC of the generator in the browser (`web/ltc-speaker.ts`, no Tap necessary) and plays it on the speakers of this computer at −20 dBFS. LTC is a loud, harsh buzz: the first push shows a warning on the generator (yellow, blinking LOUD! / AGAIN). A second push within 6 s plays. A push while it plays stops it. |
| RECEIVER, RECEIVER 2 (M752R) | The flow that each receiver reads: the started LTC first, then the other flows. The default is TC100 UTC. |

## API

```
GET  /api/ltc   {running, ntp: {synchronized, pps}, local_offset_s, offsets: [{s, label}], error, rates: [{key, model,
                 fps, name, drop, offset_s, gens: [{ref, flow_id, label, tc, shift_s, locked, active}]}], reader,
                 reader2, compare, skotel}
POST /api/ltc   {"key": "29df", "offset_s": 19800}               the OFFSET of that rate
POST /api/ltc   {"key": "29df", "ref": "utc", "active": true}    start or stop one generator
POST /api/ltc   {"reader": {"source": "<flow id>", "channel": 0}} M752R receiver 1 ("reader2": receiver 2)
POST /api/ltc   {"skotel": {"power", "run", "mode", "from_s", "show", "zone_min"}}  the SKOTEL
```

The Tap keeps the settings in `ltc.json`, `ltc-reader.json` and `ltc-reader-2.json` beside its log. The parameters
`ltc/<rate key>/<ref>/active` give RUN to IS-07, IS-12, the API card and LOGIC.

## Reuse it

- **The timecode itself** (the 80-bit word, the encoder, the decoder) is not in this repository. It is `ltc` in
  [Ward-Beck-Generators](https://github.com/WardBeckSystems/Ward-Beck-Generators), crate `wbs-generators`: `Ltc::fill`
  makes the samples and `Decoder::push` reads them. It needs no Tap and no MXL.
- **The generators and the readers** are here, crate `wbs-ltc`. `plug()` connects them to a Tap host.
- **An example** that makes a second of timecode and reads it back: [rust/examples/use_it.rs](rust/examples/use_it.rs). In
  the Audio Tap, run `cargo run -p wbs-ltc --example use_it`.
- **Any program** can start a generator or read the timecode over the API above.
- **The big screen** is a page of its own: open `/tcr` or `/tcrc` on any computer that can reach the Tap.

## Files

| File | Job |
|---|---|
| `rust/src/lib.rs` | The names of the generators, the shared state, `GET`/`POST /api/ltc`, the devices list and the start |
| `rust/src/writer.rs` | The writing loop: each active generator into its MXL flow, on the TAI clock |
| `rust/src/clock.rs` | The offset of the local zone and the NTP state, read on a side thread |
| `rust/src/store.rs` | The settings in `ltc.json` |
| `rust/src/reader.rs` | M752R: the two LTC readers and their compare |
| `rust/src/skotel.rs` | The SKOTEL generator (`wbs-ltc-skotel`) |
| `rust/src/plugin.rs` | The plugin for the Tap host: the route, the signal path and the parameters |
| `rust/examples/use_it.rs` | Makes timecode and reads it back, in about 10 lines |
| `module.json` | The card of each module: its number, its engine and its guide |
| `rust/build.rs` | Writes the endpoint catalogue of the plugin |
| `web/index.ts` | The face: `LtcView`, the M752G of each rate and their clicks |
| `web/ltc.ts` | The client of the Tap: the poll of `GET /api/ltc` and the `POST`s |
| `web/timecode.ts` | The timecode arithmetic: the rates, the label of an instant and the way back |
| `web/tc-split.ts` | The split timecode screen (HH:MM:SS: and FF) |
| `web/MXL.ts` | The M752G of the MXL clock |
| `web/SKOTEL.ts` | The SKOTEL, an M752G |
| `web/TCR.ts` | The M752R module |
| `web/tcr-page.ts` | The pop-out pages `/tcr` and `/tcrc` |
| `web/ltc-speaker.ts` | LISTEN: the LTC encoder in an AudioWorklet, on the speakers of this computer |
| `web/ltc.css`, `web/skotel.css` | The styles of the faces |
| `test/module-test.json` | The checks for `tools/module-test.mjs` (see [TEST.md](TEST.md)) |

The face is mounted in [XTM.WBSps.ca](https://github.com/WardBeckSystems/XTM.WBSps.ca) as `LTC.WBSps.ca/`. The
plugin is mounted in the [Ward-Beck Audio Tap](https://github.com/WardBeckSystems/Ward-Beck-Audio-Tap) as
`modules/LTC.WBSps.ca/` and builds in its workspace. The face imports only the XTM shell (`src/`).

## Licence

Licensed under the Apache License 2.0 (see LICENSE and NOTICE). © 2016 Tony Kuzub, contributor and maintainer.
