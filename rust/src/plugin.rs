// Copyright (c) 2016 Tony Kuzub, contributor and maintainer (i@like.audio). Licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Ward-Beck Systems is a trademark (Ward-Beck.com - Ward-Beck.ca).
//! The LTC generators plug in /api/ltc.

use wbs_plugin::reply::loads_obj;
use wbs_plugin::{json_reply, Plugin, RouteResult};

struct LtcPlugin;

impl Plugin for LtcPlugin {
    wbs_plugin::endpoints!();
    fn name(&self) -> &'static str {
        "ltc"
    }

    fn devices(&self) -> Vec<wbs_plugin::Device> {
        crate::devices()
    }

    fn get(&self, path: &str, _query: &str) -> Option<RouteResult> {
        match path {
            "/api/ltc" => Some(Ok(json_reply(&crate::status()))),
            _ => None,
        }
    }

    fn post(&self, path: &str, body: &str) -> Option<RouteResult> {
        match path {
            "/api/ltc" => Some(loads_obj(body).and_then(|d| crate::post(&d)).map(|v| json_reply(&v))),
            _ => None,
        }
    }
}

/// Plug the LTC generators into the host: they write once the MXL engine is up.
pub fn plug() {
    wbs_plugin::register(&LtcPlugin);
    wbs_plugin::path::provide(hop);
    wbs_plugin::params::declare(params());
    std::thread::spawn(|| {
        std::thread::sleep(std::time::Duration::from_secs(3));
        crate::start();
    });
}

/// The signal path of an LTC generator's flow (wbs_plugin::path): the clock it reads, the code it writes.
fn hop(flow: &str) -> Option<wbs_plugin::path::Hop> {
    use wbs_plugin::path::Hop;
    if !flow.starts_with("wbs-ltc-") {
        return None;
    }
    let st = crate::status();
    for r in st["rates"].as_array()? {
        for g in r["gens"].as_array()? {
            if g["flow_id"] != flow {
                continue;
            }
            let rf = g["ref"].as_str().unwrap_or("");
            let clock = match rf {
                "utc" => "the MXL clock (PTP / TAI), shown as UTC".to_string(),
                "computer" => "the MXL clock (PTP / TAI), at this computer's local time zone".to_string(),
                "tai" => "the MXL clock (PTP / TAI), TAI with no leap seconds".to_string(),
                _ => format!("the MXL clock (PTP / TAI), UTC offset {}", crate::offset_text(r["offset_s"].as_i64().unwrap_or(0))),
            };
            let model = r["model"].as_str().unwrap_or("");
            let name = r["name"].as_str().unwrap_or("");
            return Some(
                Hop::new().step(format!("{model} LTC generator: SMPTE 12M linear timecode at {name}, read off {clock}, mono 48 kHz")),
            );
        }
    }
    None
}

/// The LTC generators' START keys, for the registry (wbs_plugin::params: IS-07, IS-12, the API card, LOGIC):
/// ltc/<rate key>/<ref>/active, every rate × reference (and TAI on its rate). The OFFSET takes whole seconds from a
/// list, so it stays on /api/ltc.
pub fn params() -> Vec<wbs_plugin::params::Param> {
    use wbs_plugin::params::Param;
    const M: &str = "ltc";
    const A: &str = "/api/ltc";
    let mut v = Vec::new();
    for (i, r) in wbs_generators::ltc::RATES.iter().enumerate() {
        let refs: Vec<&str> = crate::REFS.iter().copied().chain((i == crate::TAI_RATE).then_some("tai")).collect();
        for (j, rf) in refs.into_iter().enumerate() {
            let key = r.key;
            v.push(Param::boolean(M, format!("ltc/{}/{rf}/active", key.to_lowercase()), format!("{} · START", crate::label(r, rf)))
                .read(A, format!("/rates/{i}/gens/{j}/active")).write(A, format!(r#"{{"key": "{key}", "ref": "{rf}", "active": $v}}"#)));
        }
    }
    v
}

#[cfg(test)]
mod tests {
    #[test]
    fn every_parameter_reads_a_value_and_its_body_parses() {
        let st = crate::status();
        for p in super::params() {
            let (_, ptr) = p.get.as_ref().unwrap();
            assert!(st.pointer(ptr).is_some(), "{} reads nothing at {ptr}", p.path);
            p.body(&serde_json::json!(0)).unwrap_or_else(|e| panic!("{e}"));
        }
    }
}
