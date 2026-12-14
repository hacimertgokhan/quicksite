use serde_json::{Value, json};
use std::{
    collections::BTreeSet,
    net::IpAddr,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
async fn addresses(host: &str) -> BTreeSet<IpAddr> {
    match tokio::time::timeout(Duration::from_secs(4), tokio::net::lookup_host((host, 443))).await {
        Ok(Ok(list)) => list.map(|a| a.ip()).collect(),
        _ => BTreeSet::new(),
    }
}
pub async fn check(admin: &str, domain: &str) -> Value {
    if domain == "localhost" {
        return json!({"status":"local"});
    }
    if admin == "localhost" {
        return json!({"status":"local-only"});
    }
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let wildcard = format!("qs-{nonce:x}.{domain}.");
    let target = format!("{admin}.");
    let (expected, actual) = tokio::join!(addresses(&target), addresses(&wildcard));
    let status = if expected.is_empty() {
        "console-unresolved"
    } else if actual.is_empty() {
        "pending"
    } else if expected == actual {
        "matched"
    } else {
        "different"
    };
    json!({"status":status,"target":admin,"expected":expected,"actual":actual})
}
