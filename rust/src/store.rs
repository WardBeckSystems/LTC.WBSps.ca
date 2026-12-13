// Copyright (c) 2016 Tony Kuzub, contributor and maintainer (i@like.audio). Licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Ward-Beck Systems is a trademark (Ward-Beck.com - Ward-Beck.ca).
//! The settings of the LTC generators in ltc.json: the OFFSET of each rate and the generators that run.
//!
//! Why a separate file: the settings file is one job, apart from the API (lib.rs) and the writer (writer.rs).
//! lib.rs calls `load` (in `clocks`) and `save` (in `post`).

use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::sync::atomic::Ordering;
use wbs_generators::ltc::RATES;

use crate::{clocks, flow_id, gen_of, GENS};

/// Gives the path of ltc.json, beside the log of the Tap. Why: `load` and `save` use the same file.
fn save_path() -> std::path::PathBuf {
    wbs_log::log_path().with_file_name("ltc.json")
}

/// Reads ltc.json: (the OFFSET pick of each rate, the flow ids of the active generators).
///
/// Why: the generators that ran and the offsets come back after a restart. A missing file gives empty picks.
pub(crate) fn load() -> (BTreeMap<String, i64>, Vec<String>) {
    let v = std::fs::read_to_string(save_path()).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()).unwrap_or(Value::Null);
    let offsets = v
        .get("offsets")
        .and_then(Value::as_object)
        .map(|m| m.iter().filter_map(|(k, v)| v.as_i64().map(|s| (k.clone(), s))).collect())
        .unwrap_or_default();
    let active = v.get("active").and_then(Value::as_array).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
    (offsets, active)
}

/// Writes the OFFSET picks and the active generators into ltc.json.
///
/// Why: `post` calls it after each change, so that a restart keeps the picks.
pub(crate) fn save() {
    let c = clocks();
    let offsets: Map<String, Value> = RATES.iter().enumerate().map(|(i, r)| (r.key.to_string(), json!(c.offset[i].load(Ordering::Relaxed)))).collect();
    let active: Vec<String> = (0..GENS).filter(|k| c.active[*k].load(Ordering::Relaxed)).map(|k| { let (i, rf) = gen_of(k); flow_id(&RATES[i], rf) }).collect();
    let _ = std::fs::write(save_path(), json!({"offsets": offsets, "active": active}).to_string());
}
