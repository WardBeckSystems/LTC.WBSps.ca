// Copyright (c) 2016 Tony Kuzub, contributor and maintainer (i@like.audio). Licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Ward-Beck Systems is a trademark (Ward-Beck.com - Ward-Beck.ca).
//! The writer of the LTC generators: one thread writes each active generator into its MXL flow.
//!
//! Why a separate file: the writing loop is one job, apart from the API (lib.rs), the settings (store.rs) and the
//! clocks (clock.rs). lib.rs starts `write_loop` (in `start`).
//!
//! Each sample is a time. Sample k of the TAI media clock (k / 48000 s after the TAI epoch) carries the timecode of
//! that instant in its reference. The writer puts it at its own ring position (wbs_mxl::write_planar_at). Nothing in
//! the loop blocks on I/O: the NTP state and the local offset come from clock.rs through atomics.

use serde_json::{json, Map};
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Duration;
use wbs_generators::ltc::{Ltc, RATES};
use wbs_mxl::{engine, MxlFlow};

use crate::{clocks, day_sample, flow_id, gen_of, label, now_sample, shift, GENS, LAST_ERR, MAX_BLOCK, RING_S, SAMPLE_RATE, SR};

/// One generator in the writing loop. Why: the loop keeps the encoder and the flow of each generator.
struct Gen {
    k: usize,
    rate_i: usize,
    rf: &'static str,
    ltc: Ltc,
    /// The flow while the generator is active (registered, its transmitter sends).
    flow: Option<Arc<MxlFlow>>,
}

/// Turns generator `g` on or off.
///
/// - On: it makes and registers the flow, then turns on the transmitter.
/// - Off: it turns off the transmitter, then removes the flow.
///
/// Why: a generator runs only while its START key is on. The loop calls this only when a START key changed, not
/// for each block.
fn switch(g: &mut Gen, on: bool) {
    let r = RATES[g.rate_i];
    let id = flow_id(&r, g.rf);
    let tx = |enabled: bool| {
        let mut b = Map::new();
        b.insert("flow_id".into(), json!(id));
        b.insert("enabled".into(), json!(enabled));
        if let Err(e) = wbs_plugin::services::aes67().control(&b) {
            wbs_log::warn("ltc", &format!("{id}: transmitter {}: {e}", if enabled { "on" } else { "off" }));
        }
    };
    if on {
        let e = engine();
        let f = Arc::new(MxlFlow::new(&e.shm_base_dir(), &e.domain_id(), &id, &label(&r, g.rf), SAMPLE_RATE, 1, SR as usize * RING_S, 256, "generator"));
        f.ensure_open();
        wbs_mxl::register_flow(f.clone());
        g.flow = Some(f);
        tx(true);
        wbs_log::info("ltc", &format!("{} {} started ({id})", r.model, g.rf.to_uppercase()));
    } else if let Some(f) = g.flow.take() {
        tx(false);
        wbs_mxl::unregister_flow(&id);
        f.close();
        wbs_log::info("ltc", &format!("{} {} stopped", r.model, g.rf.to_uppercase()));
    }
}

/// Runs the writer thread: it writes each active generator, sample by sample on the TAI clock, until the Tap stops.
///
/// Why: each sample of a flow carries the timecode of its own instant. A clock step starts again from now.
pub(crate) fn write_loop() {
    let mut gens: Vec<Gen> = (0..GENS)
        .map(|k| { let (i, rf) = gen_of(k); Gen { k, rate_i: i, rf, ltc: Ltc::new(RATES[i], SAMPLE_RATE), flow: None } })
        .collect();
    wbs_log::info("ltc", "LTC generators ready (48 kHz mono; each runs while its START is on)");
    let mut cursor = now_sample().saturating_sub(SR / 100);
    let mut buf = vec![0.0f64; MAX_BLOCK as usize];
    loop {
        let now = now_sample();
        if now <= cursor || now - cursor > MAX_BLOCK * 4 {
            // The clock stepped (back, or far ahead): start again from now.
            if now.abs_diff(cursor) > MAX_BLOCK * 4 {
                *LAST_ERR.lock().unwrap_or_else(|e| e.into_inner()) = format!("clock stepped {} ms", (now as i64 - cursor as i64) * 1000 / SR as i64);
                cursor = now.saturating_sub(SR / 100);
            }
            std::thread::sleep(Duration::from_millis(2));
            continue;
        }
        let n = (now - cursor).min(MAX_BLOCK) as usize;
        let c = clocks();
        for g in gens.iter_mut() {
            let on = c.active[g.k].load(Ordering::Relaxed);
            if on != g.flow.is_some() {
                switch(g, on);
            }
            let Some(f) = g.flow.as_ref() else { continue };
            let out = &mut buf[..n];
            g.ltc.fill(day_sample(cursor, shift(g.rate_i, g.rf)), out);
            wbs_mxl::write_planar_at(f, cursor, &[out.to_vec()]);
        }
        cursor += n as u64;
        std::thread::sleep(Duration::from_millis(5));
    }
}
