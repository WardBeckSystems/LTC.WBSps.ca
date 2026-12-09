// Copyright (c) 2016 Tony Kuzub. All rights reserved. Ward-Beck Systems is a trademark (Ward-Beck.com - Ward-Beck.ca). Distribution and reuse, in part or in any form, is strictly frowned upon; usage and permissions: 1@like.audio
//! The SKOTEL TCG-80 as a real generator (user, 2026-12-09: "the SKOTEL TCG80 should be in the LTC list here for the
//! receiver to test it"): its counter, dialled on the XTM's thumbwheels, written as LTC into a mono 48 kHz MXL flow
//! `wbs-ltc-skotel` while its POWER is on, so TC-R can read it.
//!
//!   mode    line (30 fps) | drop (29.97 DF) | color (29.97 DF, colour frame)
//!   run     counts on from `from_s` (seconds after midnight, as the face showed it when posted); held, the one frame
//!           repeats
//!   power   off: no flow
//!
//! POST /api/ltc {"skotel": {"power": true, "run": true, "mode": "line", "from_s": 3600.0}}
//! GET  /api/ltc → "skotel": {flow_id, label, active, run, mode, tc}

use serde_json::{json, Map, Value};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use wbs_generators::ltc::{Ltc, DAY_S, RATES};
use wbs_mxl::{engine, MxlFlow};

use crate::{SAMPLE_RATE, SR};

pub const FLOW: &str = "wbs-ltc-skotel";
pub const LABEL: &str = "SKOTEL TCG-80";

#[derive(Clone)]
struct St { power: bool, run: bool, mode: String, /** the counter, day samples, at TAI sample `at` */ from: u64, at: u64 }

fn st() -> &'static Mutex<St> {
    static S: std::sync::OnceLock<Mutex<St>> = std::sync::OnceLock::new();
    S.get_or_init(|| Mutex::new(St { power: false, run: false, mode: "line".into(), from: 0, at: 0 }))
}

fn rate_i(mode: &str) -> usize {
    let key = if mode == "line" { "30" } else { "29df" };
    RATES.iter().position(|r| r.key == key).unwrap_or(0)
}

/// the counter's day sample at TAI sample `k`: running, from + (k − at); held, the held frame over and over
fn day_at(s: &St, k: u64, flen: u64) -> u64 {
    let day = DAY_S * SR;
    let e = k.saturating_sub(s.at);
    if s.run { (s.from + e) % day } else { (s.from - s.from % flen.max(1)) + e % flen.max(1) }
}

pub fn post(d: &Map<String, Value>) -> Result<(), String> {
    let mut s = st().lock().unwrap_or_else(|e| e.into_inner());
    if let Some(v) = d.get("power") { s.power = v.as_bool().ok_or("power: true | false")?; }
    if let Some(v) = d.get("run") { s.run = v.as_bool().ok_or("run: true | false")?; }
    if let Some(v) = d.get("mode") {
        let m = v.as_str().ok_or("mode: line | drop | color")?;
        if !["line", "drop", "color"].contains(&m) { return Err(format!("mode: {m} is not line | drop | color")); }
        s.mode = m.into();
    }
    if let Some(v) = d.get("from_s") {
        let f = v.as_f64().ok_or("from_s: seconds after midnight")?;
        s.from = ((f.rem_euclid(DAY_S as f64)) * SR as f64) as u64;
        s.at = crate::now_sample();
    }
    Ok(())
}

pub fn status() -> Value {
    let s = st().lock().unwrap_or_else(|e| e.into_inner()).clone();
    let r = RATES[rate_i(&s.mode)];
    let flen = SR * r.den / r.num;
    let tc = Ltc::new(r, SAMPLE_RATE).label_at(day_at(&s, crate::now_sample(), flen)).to_string();
    json!({"flow_id": FLOW, "label": LABEL, "active": s.power, "run": s.run, "mode": s.mode, "tc": tc})
}

pub fn start() {
    std::thread::Builder::new().name("ltc-skotel".into()).spawn(run).ok();
}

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
        let mut k = cursor;
        while k < now {
            let n = ((now - k).min(SR / 10)) as usize;
            // held: no more than one frame at a time, so every chunk restarts on the held frame
            let n = if s.run { n } else { n.min((flen - (k.saturating_sub(s.at)) % flen.max(1)) as usize).max(1) };
            let out = &mut buf[..n];
            gens[i].fill(day_at(&s, k, flen), out);
            wbs_mxl::write_planar_at(f, k, &[out.to_vec()]);
            k += n as u64;
        }
        cursor = now;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn runs_and_holds() {
        let s = St { power: true, run: true, mode: "line".into(), from: 3600 * SR, at: 1000 };
        assert_eq!(day_at(&s, 1000 + SR, 1600), 3601 * SR, "a second on");
        let h = St { run: false, ..s };
        assert_eq!(day_at(&h, 1000 + SR, 1600), 3600 * SR, "held: the same frame (a whole number of frames later)");
        assert_eq!(day_at(&h, 1000 + SR + 5, 1600), 3600 * SR + 5);
    }
}
