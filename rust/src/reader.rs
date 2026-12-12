// Copyright (c) 2016 Tony Kuzub, contributor and maintainer (i@like.audio). Licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Ward-Beck Systems is a trademark (Ward-Beck.com - Ward-Beck.ca).
//! TC-R: the LTC reader (user, 2026-12-06: "a time code reader and decoder … an audio receiver that has a list of
//! started LTC and a few audio inputs … it can listen to LTC and decode and decipher the bits that make it work").
//!
//! One MXL receiver (any flow, the channel picked), read behind its write head fifty times a second and decoded by
//! wbs_generators::ltc::Decoder: the last word's label, its rate (the highest frame label heard + the drop-frame
//! flag), colour frame, user bits, the binary group flags, the parity, the 80 bits themselves, and the rate the bit
//! cells say. Locked while a word came in the last quarter second. The source is kept in ltc-reader.json.
//!
//! Two of them (user, 2026-12-10: "i would like a second receiver and an offset calculated"): "reader" and "reader2",
//! each its own thread and its own file (ltc-reader.json, ltc-reader-2.json), and "compare": the second's timecode
//! less the first's at the same instant. Each word is placed where it ended in its own samples (the decoder's sample
//! count, not when the TAP happened to look), so the offset is good to a sample or so, not to a poll.
//!
//! GET  /api/ltc → "reader": {source, channel, label, channels, locked, tc, rate, drop, colour, user, flags,
//!                  parity_ok, bits, fps_heard, peak_dbfs, rms_dbfs, scope: [the last 480 samples], words, error}
//! POST /api/ltc   {"reader": {"source": "<flow id>" | "", "channel": n}}  ("reader2" the same)
//!      "compare": {locked, offset_s, offset_frames, fps}: B − A, frames at A's rate (B's while A is not read)

use serde_json::{json, Map, Value};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;
use wbs_generators::ltc::{rate_of, Decoder, Word};
use wbs_rackio::{lock, Reader};

/// Samples of raw PCM the status carries (10 ms at 48 kHz: 20 … 80 bit cells)
const SCOPE: usize = 480;

#[derive(Default)]
struct State {
    source: String,
    channel: usize,
    /// bumped on a change of source or channel: the thread opens again
    rev: u64,
    label: String,
    channels: usize,
    last: Option<Word>,
    /// (when, frame label) of the words of the last 1.5 s, for the rate
    recent: Vec<(std::time::Instant, u32)>,
    fps_heard: f64,
    peak: f32,
    /// the last SCOPE samples of the channel read (the raw PCM), and their RMS
    scope: Vec<f32>,
    rms: f32,
    words: u64,
    error: String,
    /// the last word as time: (when its last sample was written, its label as seconds since midnight, labels a second)
    at: Option<(std::time::Instant, f64, f64)>,
}

/// TC-R's two receivers
pub const N: usize = 2;

fn st(i: usize) -> &'static Mutex<State> {
    static S: OnceLock<[Mutex<State>; N]> = OnceLock::new();
    &S.get_or_init(|| {
        std::array::from_fn(|i| {
            let (source, channel) = load(i);
            Mutex::new(State { source, channel, ..State::default() })
        })
    })[i.min(N - 1)]
}

fn path(i: usize) -> std::path::PathBuf {
    wbs_log::log_path().with_file_name(if i == 0 { "ltc-reader.json".to_string() } else { format!("ltc-reader-{}.json", i + 1) })
}

fn load(i: usize) -> (String, usize) {
    let v: Value = std::fs::read_to_string(path(i)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(Value::Null);
    (v.get("source").and_then(Value::as_str).filter(|s| !s.is_empty()).unwrap_or(crate::ALWAYS_FLOW).to_string(), v.get("channel").and_then(Value::as_u64).unwrap_or(0) as usize)
}

pub fn start() {
    for i in 0..N {
        let _ = st(i);
        std::thread::Builder::new().name(format!("ltc-reader-{}", i + 1)).spawn(move || run(i)).ok();
    }
}

fn run(i: usize) {
    let mut rev = u64::MAX;
    let mut r: Option<Reader> = None;
    let mut dec = Decoder::new(48_000);
    let mut cursor = 0usize;
    let mut ch = 0usize;
    // samples fed to the decoder since it began (a word's `at` counts in these)
    let mut fed = 0u64;
    let mut sr = 48_000f64;
    loop {
        std::thread::sleep(Duration::from_millis(20));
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
            // its last sample was written (fed − at) samples before the newest one, read just now
            let ago = Duration::from_secs_f64(fed.saturating_sub(w.at) as f64 / sr);
            let max_f = g.recent.iter().map(|(_, f)| *f).max().unwrap_or(0);
            let nom = f64::from(max_f + 1).max(24.0);
            let secs = f64::from(w.tc.h * 3600 + w.tc.m * 60 + w.tc.s) + f64::from(w.tc.f) / nom;
            // the word is read when it ends: its label belongs to its start, a frame earlier
            g.at = Some((now.checked_sub(ago).unwrap_or(now), secs + 1.0 / nom, nom));
            g.last = Some(w);
        } else if g.recent.is_empty() {
            g.last = None; // nothing for 1.5 s: unlocked
            g.at = None;
        }
    }
}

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

/// TC-R reader `i` (0-based) as a device (GET /api/plugins): lit while it decodes words.
pub fn device(i: usize) -> wbs_plugin::Device {
    let g = lock(st(i));
    let locked = g.recent.last().is_some_and(|(t, _)| t.elapsed() < Duration::from_millis(250));
    wbs_plugin::Device {
        id: format!("tc-r{}", i + 1),
        label: format!("TC-R {}", i + 1),
        kind: "timecode-reader".into(),
        on: locked,
        reads: (!g.source.is_empty()).then(|| g.source.clone()).into_iter().collect(),
        endpoints: vec![format!("/api/ltc#{}", if i == 0 { "reader".to_string() } else { format!("reader{}", i + 1) })],
        extra: json!({"channel": g.channel, "tc": g.last.as_ref().map(|w| w.tc.to_string()), "words": g.words}),
        ..Default::default()
    }
}

pub fn post(i: usize, m: &Map<String, Value>) -> Result<(), String> {
    let mut g = lock(st(i));
    if let Some(s) = m.get("source") {
        let s = s.as_str().ok_or("reader.source: a flow id, or \"\" (TC100 UTC)")?;
        // nothing picked: TC100 UTC (user, 2026-12-06: "it should always be TCR tied to TC100 UTC")
        g.source = if s.is_empty() { crate::ALWAYS_FLOW } else { s }.to_string();
    }
    if let Some(c) = m.get("channel") {
        g.channel = c.as_u64().ok_or("reader.channel: 0 …")? as usize;
    }
    g.rev += 1;
    let _ = std::fs::write(path(i), json!({"source": g.source, "channel": g.channel}).to_string());
    Ok(())
}

/// B − A at the same instant: each label carried on to now from where its word ended. Seconds, and frames at A's
/// labels a second (B's while only B is read); the day's wrap folded to ±12 h.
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
    // the mean of the last second's answers: each thread reads its ring on its own 20 ms beat, a few ms of jitter
    // each way; a jump of more than a frame starts the mean over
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
