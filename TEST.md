# Test: LTC

The timecode generators TC24 … TC100 (UTC, COMPUTER TIME, OFFSET each) and the TC-R reader.

## Automated

From the XTM ([XTM.WBSps.ca](https://github.com/WardBeckSystems/XTM.WBSps.ca), where this repo is a submodule):

```sh
node tools/module-test.mjs LTC.WBSps.ca
```

It runs what [test/module-test.json](test/module-test.json) lists:

- links: every link in this repo's Markdown and HTML resolves, files tracked by git, `#anchors` on their headings
- rust: `cargo test` of `wbs-ltc` in the Audio Tap's checkout
- browser: the XTM built and opened headless, TIMING → LTC pressed: at least 10 modules; TCGMXL, TCG24, TCG25, TCG29, TCG30, TCG59, TCG60, TCG100, TC-R shown; no part spilling out of a module, no script error
- api (when the Tap answers on :8467, GET only): `/api/ltc` answers 200 JSON with the listed keys

Exit 0: every part passed or was skipped. A failure says why under the summary table; the screenshot is in the scratch folder.

## By hand

Start the Audio Tap (`http://localhost:8467`) and open the XTM.

1. Open TIMING → LTC. Press RUN on TC25 UTC: the key lights, the green timecode counts with frame 00 on the second; its lamp is lit while NTP is synchronized.
2. Press RUN on COMPUTER TIME (blue) and OFFSET (yellow); pick a zone on OFFSET's red screen: the hours move.
3. On TC-R pick the running generator as RECEIVER: LOCK lights, the timecode matches, RATE says 25; the BITS show the word, the sync word amber.
4. Hold TC-R: the AUDIO scope of the biphase signal. Hold again: away. POP OUT: the reader alone in its own window.
5. TCG-80: dial the start with the thumbwheels, SET TIME, RUN / HOLD.

## Links

[.github/workflows/links.yml](.github/workflows/links.yml) checks every Markdown link on each push, pull request and weekly
(two at a time; a 429 counts as fine). Outside links from here: add `--external` to the command above.
