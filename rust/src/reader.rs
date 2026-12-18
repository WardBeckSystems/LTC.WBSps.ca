// Copyright (c) 2016 Tony Kuzub, contributor and maintainer (i@like.audio). Licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Ward-Beck Systems is a trademark (Ward-Beck.com - Ward-Beck.ca).
//! M752R: the two LTC readers.
//!
//! Why: the user asked for a reader (user, 2026-12-06: "a time code reader and decoder … an audio receiver that has
//! a list of started LTC and a few audio inputs … it can listen to LTC and decode and decipher the bits that make it
//! work"), and then for a second one (user, 2026-12-10: "i would like a second receiver and an offset calculated").
//! Why a separate file: the reader is one job, apart from the generators (lib.rs, writer.rs). lib.rs calls `start`,
//! `status`, `device`, `post` and `compare`.
//!
//! - Each reader is one MXL receiver (any flow, the picked channel). It reads behind the write head 50 times each
//!   second. wbs_generators::ltc::Decoder decodes it.
//! - The status gives the label of the last word, its rate (the highest frame label heard + the drop-frame flag),
//!   the colour frame, the user bits, the binary group flags, the parity, the 80 bits, and the rate of the bit cells.
//! - A reader is locked while a word came in the last 250 ms.
//! - "reader" and "reader2" each have their own thread and their own file (ltc-reader.json, ltc-reader-2.json).
//! - "compare" is the timecode of the second reader minus the first, at the same instant. Each word is placed where
//!   it ended in its own samples (the sample count of the decoder, not the time of the poll). Thus the offset is
//!   correct to approx. one sample, not to one poll.
//!
//! GET  /api/ltc → "reader": {source, channel, label, channels, locked, tc, rate, drop, colour, user, flags,
//!                  parity_ok, bits, fps_heard, peak_dbfs, rms_dbfs, scope: [the last 480 samples], words, error}
//! POST /api/ltc   {"reader": {"source": "<flow id>" | "", "channel": n}}  ("reader2" is the same)
//!      "compare": {locked, offset_s, offset_frames, fps}: B − A, frames at the rate of A (of B while A is not read)

use serde_json::{json, Map, Value};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;
use wbs_generators::ltc::{rate_of, Decoder, Word};
use wbs_rackio::{lock, Reader};

/// The samples of raw PCM in the status: 10 ms at 48 kHz (20 … 80 bit cells). Why: the AUDIO scope of M752R shows them.
const SCOPE: usize = 480;

/// The state of one reader. Why: the thread writes it, and the API reads it.
#[derive(Default)]
struct State {
    source: String,
    channel: usize,
    /// Increases at each change of source or channel. Then the thread opens the flow again.
    rev: u64,
    label: String,
    channels: usize,
    last: Option<Word>,
    /// (when, frame label) of the words of the last 1.5 s, for the rate.
    recent: Vec<(std::time::Instant, u32)>,
    fps_heard: f64,
    peak: f32,
    /// The last SCOPE samples of the channel (the raw PCM), and their RMS.
    scope: Vec<f32>,
    rms: f32,
    words: u64,
    error: String,
    /// The last word as a time: (when its last sample was written, its label as seconds after midnight, labels each second).
    at: Option<(std::time::Instant, f64, f64)>,
}

/// The number of M752R receivers. Why: the user asked for a second receiver (2026-12-10).
pub const N: usize = 2;

/// Gives the state of reader `i`. The first call reads the saved sources. Why: one state for each reader.
fn st(i: usize) -> &'static Mutex<State> {
    static S: OnceLock<[Mutex<State>; N]> = OnceLock::new();
    &S.get_or_init(|| {
        std::array::from_fn(|i| {
            let (source, channel) = load(i);
            Mutex::new(State { source, channel, ..State::default() })
        })
    })[i.min(N - 1)]
}

/// Gives the settings file of reader `i`: ltc-reader.json, ltc-reader-2.json. Why: each reader keeps its source.
fn path(i: usize) -> std::path::PathBuf {
    wbs_log::log_path().with_file_name(if i == 0 { "ltc-reader.json".to_string() } else { format!("ltc-reader-{}.json", i + 1) })
}

/// Reads the source and the channel of reader `i`. The default is TC100 UTC, channel 0. Why: the pick comes back after
/// a restart.
fn load(i: usize) -> (String, usize) {
    let v: Value = std::fs::read_to_string(path(i)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(Value::Null);
    (v.get("source").and_then(Value::as_str).filter(|s| !s.is_empty()).unwrap_or(crate::ALWAYS_FLOW).to_string(), v.get("channel").and_then(Value::as_u64).unwrap_or(0) as usize)
}

/// Starts one thread for each reader. Why: lib.rs `start` calls it.
pub fn start() {
    for i in 0..N {
        let _ = st(i);
        std::thread::Builder::new().name(format!("ltc-reader-{}", i + 1)).spawn(move || run(i)).ok();
    }
}

/// Runs reader `i`: each 20 ms it reads the new samples of its channel and decodes them.
///
/// Why: the reader must follow the flow live. A change of source or channel (`rev`) opens the flow again.
fn run(i: usize) {
    let mut rev = u64::MAX;
    let mut r: Option<Reader> = None;
    let mut dec = Decoder::new(48_000);
    let mut cursor = 0usize;
    let mut ch = 0usize;
    // The samples given to the decoder after its start. The `at` of a word counts in these samples.
    let mut fed = 0u64;
    let mut sr = 48_000f64;
    loop {
        std::thread::sleep(Duration::from_millis(20));
        // As needed (user, 2026-12-17: "reduce the LTC readers to as needed", "less ltc reading"): while nothing needs
        // the Tap (no page, no hold) the reader does not decode; it closes its flow and starts again at the head.
        if !wbs_common::demand::awake() {
            if r.take().is_some() {
                rev = u64::MAX;
            }
            std::thread::sleep(Duration::from_millis(480));
            continue;
        }
        {
            let mut g = lock(st(i));
            if g.rev != rev || (r.is_none() && !g.source.is_empty()) {
                rev = g.rev;
                r = None;
                (g.last, g.words, g.fps_heard, g.peak, g.label, g.channels) = (None, 0, 0.0, 0.0, String::new(), 0);
                (g.rms, g.scope) = (0.0, Vec::new());
                g.recent.clear();
                g.error.clear();
                g.at = None;
                fed = 0;
                if !g.source.is_empty() {
                    match Reader::open(&g.source) {
                        Some(x) => {
                            g.label = x.label();
                            g.channels = x.channels();
                            ch = g.channel.min(x.channels().saturating_sub(1));
                            dec = Decoder::new(x.rate());
                            sr = x.rate() as f64;
                            cursor = x.head().unwrap_or(0);
                            r = Some(x);
                        }
                        None => g.error = format!("{} not found", g.source),
                    }
                }
            }
        }
        let Some(x) = r.as_ref() else { continue };
        let Some(head) = x.head() else { continue };
        let len = x.len();
        let n = (head + len - cursor) % len;
        if n == 0 {
            continue;
        }
        let n = n.min(len / 2);
        let block = x.read(cursor, n);
        cursor = (cursor + n) % len;
        let Some(samples) = block.get(ch) else { continue };
        let words = dec.push(samples);
        fed += samples.len() as u64;
        let tail = &samples[samples.len().saturating_sub(SCOPE)..];
        let rms = (tail.iter().map(|v| v * v).sum::<f32>() / tail.len().max(1) as f32).sqrt();
        let now = std::time::Instant::now();
        let mut g = lock(st(i));
        g.peak = dec.peak();
        g.rms = rms;
        g.scope.extend_from_slice(tail);
        let over = g.scope.len().saturating_sub(SCOPE);
        g.scope.drain(..over);
        g.fps_heard = dec.fps();
        g.words += words.len() as u64;
        for w in &words {
            g.recent.push((now, w.tc.f));
        }
        g.recent.retain(|(t, _)| now.duration_since(*t) < Duration::from_millis(1500));
        if let Some(w) = words.into_iter().last() {
            // The last sample of the word was written (fed − at) samples before the newest sample, which was read now.
            let ago = Duration::from_secs_f64(fed.saturating_sub(w.at) as f64 / sr);
            let max_f = g.recent.iter().map(|(_, f)| *f).max().unwrap_or(0);
            let nom = f64::from(max_f + 1).max(24.0);
            let secs = f64::from(w.tc.h * 3600 + w.tc.m * 60 + w.tc.s) + f64::from(w.tc.f) / nom;
            // The reader reads the word at its end. Its label is for its start, one frame earlier.
            g.at = Some((now.checked_sub(ago).unwrap_or(now), secs + 1.0 / nom, nom));
            g.last = Some(w);
        } else if g.recent.is_empty() {
            g.last = None; // Nothing for 1.5 s: not locked.
            g.at = None;
        }
    }
}

/// Gives the state of reader `i` for GET /api/ltc ("reader", "reader2"). Why: the M752R face shows it.
pub fn status(i: usize) -> Value {
    let g = lock(st(i));
    let fresh = g.recent.last().is_some_and(|(t, _)| t.elapsed() < Duration::from_millis(250));
    let max_f = g.recent.iter().map(|(_, f)| *f).max().unwrap_or(0);
    let w = g.last.as_ref();
    json!({
        "source": g.source,
        "channel": g.channel,
        "label": g.label,
        "channels": g.channels,
        "locked": fresh,
        "tc": w.map(|w| w.tc.to_string()),
        "rate": w.map(|w| rate_of(max_f, w.drop)),
        "drop": w.map(|w| w.drop),
        "colour": w.map(|w| w.colour),
        "user": w.map(|w| w.user.clone()),
        "flags": w.map(|w| w.flags.to_vec()),
        "parity_ok": w.map(|w| w.parity_ok),
        "bits": w.map(|w| w.bits.iter().map(|b| if *b { '1' } else { '0' }).collect::<String>()),
        "fps_heard": (g.fps_heard * 100.0).round() / 100.0,
        "peak_dbfs": if g.peak > 0.0 { ((20.0 * g.peak.log10()) * 10.0).round() / 10.0 } else { -120.0 },
        "rms_dbfs": if g.rms > 0.0 { ((20.0 * g.rms.log10()) * 10.0).round() / 10.0 } else { -120.0 },
        "scope": g.scope.iter().map(|v| (v * 1000.0).round() / 1000.0).collect::<Vec<f32>>(),
        "words": g.words,
        "error": g.error,
    })
}

/// Gives M752R reader `i` (from 0) as a device (GET /api/plugins). It is on while it decodes words.
///
/// Why: the devices list shows each reader and its source.
pub fn device(i: usize) -> wbs_plugin::Device {
    let g = lock(st(i));
    let locked = g.recent.last().is_some_and(|(t, _)| t.elapsed() < Duration::from_millis(250));
    wbs_plugin::Device {
        id: format!("tc-r{}", i + 1),
        label: format!("M752R {}", i + 1),
        kind: "timecode-reader".into(),
        on: locked,
        reads: (!g.source.is_empty()).then(|| g.source.clone()).into_iter().collect(),
        endpoints: vec![format!("/api/ltc#{}", if i == 0 { "reader".to_string() } else { format!("reader{}", i + 1) })],
        extra: json!({"channel": g.channel, "tc": g.last.as_ref().map(|w| w.tc.to_string()), "words": g.words}),
        ..Default::default()
    }
}

/// Sets the source and the channel of reader `i`, and keeps them in its file.
///
/// Why: POST /api/ltc {"reader": …} comes here (lib.rs `post`).
pub fn post(i: usize, m: &Map<String, Value>) -> Result<(), String> {
    let mut g = lock(st(i));
    if let Some(s) = m.get("source") {
        let s = s.as_str().ok_or("reader.source: a flow id, or \"\" (TC100 UTC)")?;
        // No pick: TC100 UTC (user, 2026-12-06: "it should always be TCR tied to TC100 UTC").
        g.source = if s.is_empty() { crate::ALWAYS_FLOW } else { s }.to_string();
    }
    if let Some(c) = m.get("channel") {
        g.channel = c.as_u64().ok_or("reader.channel: 0 …")? as usize;
    }
    g.rev += 1;
    let _ = std::fs::write(path(i), json!({"source": g.source, "channel": g.channel}).to_string());
    Ok(())
}

/// Gives B − A at the same instant. Each label moves on to now from the end of its word.
///
/// Why: the user asked for an offset between the two receivers (2026-12-10). The result is in seconds, and in
/// frames at the rate of A (of B while only B is read). The wrap of the day folds to ±12 h.
pub fn compare() -> Value {
    let now = std::time::Instant::now();
    let fresh = |i: usize| {
        let g = lock(st(i));
        let live = g.recent.last().is_some_and(|(t, _)| t.elapsed() < Duration::from_millis(250));
        g.at.filter(|_| live).map(|(t, secs, nom)| (secs + now.saturating_duration_since(t).as_secs_f64(), nom))
    };
    let (a, b) = (fresh(0), fresh(1));
    let Some(((sa, na), (sb, nb))) = a.zip(b) else {
        return json!({"locked": false, "a": a.is_some(), "b": b.is_some()});
    };
    let mut d = sb - sa;
    if d > 43_200.0 {
        d -= 86_400.0;
    } else if d < -43_200.0 {
        d += 86_400.0;
    }
    let fps = if na > 0.0 { na } else { nb };
    // The mean of the answers of the last 1 s. Each thread reads its ring on its own 20 ms beat, with a jitter of
    // some ms. A jump of more than one frame starts the mean again.
    static MEAN: OnceLock<Mutex<Vec<(std::time::Instant, f64)>>> = OnceLock::new();
    let mut m = lock(MEAN.get_or_init(Default::default));
    m.retain(|(t, _)| now.saturating_duration_since(*t) < Duration::from_secs(1));
    if m.last().is_some_and(|(_, v)| (v - d).abs() > 1.0 / fps) {
        m.clear();
    }
    m.push((now, d));
    let d = m.iter().map(|(_, v)| v).sum::<f64>() / m.len() as f64;
    json!({
        "locked": true, "a": true, "b": true,
        "offset_s": (d * 1e6).round() / 1e6,
        "offset_frames": (d * fps * 100.0).round() / 100.0,
        "fps": fps,
    })
}
