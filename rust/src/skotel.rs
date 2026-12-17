// Copyright (c) 2016 Tony Kuzub, contributor and maintainer (i@like.audio). Licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Ward-Beck Systems is a trademark (Ward-Beck.com - Ward-Beck.ca).
//! The SKOTEL TCG-80 as a real generator: its counter, set on the thumbwheels of the XTM, written as LTC into a
//! mono 48 kHz MXL flow `wbs-ltc-skotel` while its POWER is on. Thus M752R can read it.
//!
//! Why: the user asked for it (user, 2026-12-09: "the SKOTEL TCG80 should be in the LTC list here for the receiver to
//! test it"). Why a separate file: the TCG-80 is one job, apart from the 22 generators (lib.rs, writer.rs). lib.rs
//! calls `start`, `status`, `device` and `post`.
//!
//!   mode    line (30 fps) | drop (29.97 DF) | color (29.97 DF, colour frame)
//!   run     Counts on from `from_s` (seconds after midnight, as the face showed it at the POST). When held, the one
//!           frame repeats.
//!   power   Off: no flow.
//!   show    The TIME / DATE / ST309 switch (user, 2026-12-10: "alternate time / date / ST309 instead of time").
//!           time: the user bits are empty. date or st309: the date of today and the time zone in the user bits, as
//!           SMPTE ST 309 (YYMMDD, BGF2 set). The date is the date of this computer at `zone_min` (minutes east of
//!           UTC).
//!
//! POST /api/ltc {"skotel": {"power": true, "run": true, "mode": "line", "from_s": 3600.0, "show": "date", "zone_min": -300}}
//! GET  /api/ltc → "skotel": {flow_id, label, active, run, mode, show, user, tc}

use serde_json::{json, Map, Value};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use wbs_generators::ltc::{Ltc, UserBits, DAY_S, RATES};
use wbs_mxl::{engine, MxlFlow};

use crate::{SAMPLE_RATE, SR};

/// The flow id of the TCG-80. Why: M752R lists it, and the devices show it.
pub const FLOW: &str = "wbs-ltc-skotel";
/// The label of the TCG-80 flow. Why: the router and M752R show it.
pub const LABEL: &str = "M752G SKOTEL";

/// The state of the TCG-80. Why: the API writes it and the writer thread reads a copy.
#[derive(Clone)]
struct St { power: bool, run: bool, mode: String, show: String, zone_min: i32, /** The counter, in samples of the day, at TAI sample `at`. */ from: u64, at: u64 }

/// Gives the state of the TCG-80 (off, LINE, TIME at the start). Why: one state for the API and the thread.
fn st() -> &'static Mutex<St> {
    static S: std::sync::OnceLock<Mutex<St>> = std::sync::OnceLock::new();
    S.get_or_init(|| Mutex::new(St { power: false, run: false, mode: "line".into(), show: "time".into(), zone_min: 0, from: 0, at: 0 }))
}

/// Gives the index in RATES of a mode: LINE = 30, DROP and COLOR = 29.97 DF. Why: the encoder needs the rate.
fn rate_i(mode: &str) -> usize {
    let key = if mode == "line" { "30" } else { "29df" };
    RATES.iter().position(|r| r.key == key).unwrap_or(0)
}

/// Gives the user bits that the switch puts in the code: none at TIME, the ST 309 date and zone at DATE / ST309.
/// Why: the user asked for the date in the user bits (2026-12-10).
fn user_bits(s: &St) -> UserBits {
    if s.show == "time" { return UserBits::NONE; }
    let utc = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0);
    let (y, m, d) = civil((utc + s.zone_min as i64 * 60).div_euclid(86_400));
    UserBits::st309(y, m, d, s.zone_min)
}

/// Changes days after 1970-01-01 into (year, month, day), proleptic Gregorian (civil_from_days of H. Hinnant).
/// Why: the ST 309 user bits need the date, and the crate has no date library.
fn civil(z: i64) -> (u32, u32, u32) {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    ((yoe + era * 400 + (m <= 2) as i64) as u32, m as u32, d as u32)
}

/// Gives the sample of the day of the counter at TAI sample `k`. When it runs: from + (k − at). When held: the held
/// frame again and again. Why: the writer and the status both need it.
fn day_at(s: &St, k: u64, flen: u64) -> u64 {
    let day = DAY_S * SR;
    let e = k.saturating_sub(s.at);
    if s.run { (s.from + e) % day } else { (s.from - s.from % flen.max(1)) + e % flen.max(1) }
}

/// Changes POWER, RUN, the mode, the switch, the zone or the start time of the TCG-80.
///
/// Why: POST /api/ltc {"skotel": …} comes here (lib.rs `post`).
pub fn post(d: &Map<String, Value>) -> Result<(), String> {
    let mut s = st().lock().unwrap_or_else(|e| e.into_inner());
    if let Some(v) = d.get("power") { s.power = v.as_bool().ok_or("power: true | false")?; }
    if let Some(v) = d.get("run") { s.run = v.as_bool().ok_or("run: true | false")?; }
    if let Some(v) = d.get("mode") {
        let m = v.as_str().ok_or("mode: line | drop | color")?;
        if !["line", "drop", "color"].contains(&m) { return Err(format!("mode: {m} is not line | drop | color")); }
        s.mode = m.into();
    }
    if let Some(v) = d.get("show") {
        let m = v.as_str().ok_or("show: time | date | st309")?;
        if !["time", "date", "st309"].contains(&m) { return Err(format!("show: {m} is not time | date | st309")); }
        s.show = m.into();
    }
    if let Some(v) = d.get("zone_min") {
        let z = v.as_i64().ok_or("zone_min: minutes east of UTC")?;
        if !(-14 * 60..=14 * 60).contains(&z) { return Err(format!("zone_min: {z} is past ±14 h")); }
        s.zone_min = z as i32;
    }
    if let Some(v) = d.get("from_s") {
        let f = v.as_f64().ok_or("from_s: seconds after midnight")?;
        s.from = ((f.rem_euclid(DAY_S as f64)) * SR as f64) as u64;
        s.at = crate::now_sample();
    }
    Ok(())
}

/// Gives the state of the TCG-80 for GET /api/ltc ("skotel"). Why: the TCG-80 face shows it.
pub fn status() -> Value {
    let s = st().lock().unwrap_or_else(|e| e.into_inner()).clone();
    let r = RATES[rate_i(&s.mode)];
    let flen = SR * r.den / r.num;
    let tc = Ltc::new(r, SAMPLE_RATE).label_at(day_at(&s, crate::now_sample(), flen)).to_string();
    json!({"flow_id": FLOW, "label": LABEL, "active": s.power, "run": s.run, "mode": s.mode, "show": s.show, "user": user_bits(&s).hex(), "tc": tc})
}

/// Gives the TCG-80 as a device (GET /api/plugins). Why: the devices list shows it.
pub fn device() -> wbs_plugin::Device {
    let s = st().lock().unwrap_or_else(|e| e.into_inner()).clone();
    wbs_plugin::Device {
        id: "ltc-skotel".into(),
        label: LABEL.into(),
        kind: "timecode-generator".into(),
        on: s.power,
        writes: vec![FLOW.into()],
        endpoints: vec!["/api/ltc#skotel".into()],
        extra: json!({"run": s.run, "mode": s.mode, "show": s.show}),
        ..Default::default()
    }
}

/// Starts the writer thread of the TCG-80. Why: lib.rs `start` calls it.
pub fn start() {
    std::thread::Builder::new().name("ltc-skotel".into()).spawn(run).ok();
}

/// Runs the writer of the TCG-80: while POWER is on, it writes the counter as LTC into the flow.
///
/// Why: M752R must read the TCG-80 as a real generator.
fn run() {
    let mut flow: Option<Arc<MxlFlow>> = None;
    let mut gens: Vec<Ltc> = RATES.iter().map(|r| Ltc::new(*r, SAMPLE_RATE)).collect();
    let mut cursor = crate::now_sample();
    let mut buf = vec![0.0f64; (SR / 10) as usize];
    loop {
        std::thread::sleep(Duration::from_millis(5));
        let s = st().lock().unwrap_or_else(|e| e.into_inner()).clone();
        if s.power != flow.is_some() {
            if s.power {
                let e = engine();
                let f = Arc::new(MxlFlow::new(&e.shm_base_dir(), &e.domain_id(), FLOW, LABEL, SAMPLE_RATE, 1, SR as usize * 2, 256, "generator"));
                f.ensure_open();
                wbs_mxl::register_flow(f.clone());
                flow = Some(f);
                wbs_log::info("ltc", &format!("{LABEL} on ({FLOW})"));
            } else if let Some(f) = flow.take() {
                wbs_mxl::unregister_flow(FLOW);
                f.close();
                wbs_log::info("ltc", &format!("{LABEL} off"));
            }
            cursor = crate::now_sample();
        }
        let now = crate::now_sample();
        let Some(f) = flow.as_ref() else { cursor = now; continue };
        if now <= cursor { continue; }
        if now - cursor > SR { cursor = now - SR / 100; }
        let i = rate_i(&s.mode);
        let r = RATES[i];
        let flen = SR * r.den / r.num;
        gens[i].set_user(user_bits(&s));
        let mut k = cursor;
        while k < now {
            let n = ((now - k).min(SR / 10)) as usize;
            // Held: max. one frame at a time, so that each chunk starts again on the held frame.
            let n = if s.run { n } else { n.min((flen - (k.saturating_sub(s.at)) % flen.max(1)) as usize).max(1) };
            let out = &mut buf[..n];
            gens[i].fill(day_at(&s, k, flen), out);
            wbs_mxl::write_planar_at(f, k, &[out.to_vec()]);
            k += n as u64;
        }
        cursor = now;
    }
}

/// Tests of the counter and the dates.
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn runs_and_holds() {
        let s = St { power: true, run: true, mode: "line".into(), show: "time".into(), zone_min: 0, from: 3600 * SR, at: 1000 };
        assert_eq!(day_at(&s, 1000 + SR, 1600), 3601 * SR, "a second on");
        let h = St { run: false, ..s };
        assert_eq!(day_at(&h, 1000 + SR, 1600), 3600 * SR, "held: the same frame (a whole number of frames later)");
        assert_eq!(day_at(&h, 1000 + SR + 5, 1600), 3600 * SR + 5);
    }
    #[test]
    fn civil_dates() {
        assert_eq!(civil(0), (1970, 1, 1));
        assert_eq!(civil(20_432), (2025, 12, 10));
        assert_eq!(civil(20_797), (2026, 12, 10));
        assert_eq!(civil(11_016), (2000, 2, 29));
    }
}
