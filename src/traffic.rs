//! Server-side counters. Never persist IPs, request paths, user agents or referrers.
use rusqlite::{Connection, params};
use serde_json::{Value, json};
pub fn setup(db: &Connection) -> rusqlite::Result<()> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS daily(
 host TEXT NOT NULL REFERENCES sites(host) ON DELETE CASCADE ON UPDATE CASCADE,
 day TEXT NOT NULL, requests INTEGER NOT NULL, views INTEGER NOT NULL, bytes INTEGER NOT NULL,
 missing INTEGER NOT NULL,PRIMARY KEY(host,day));
 CREATE INDEX IF NOT EXISTS daily_by_date ON daily(day);",
    )?;
    prune(db)
}
pub fn prune(db: &Connection) -> rusqlite::Result<()> {
    db.execute("DELETE FROM daily WHERE day<date('now','-29 days')", [])?;
    Ok(())
}
pub fn count(db: &Connection, host: &str, view: bool, bytes: usize, missing: bool) {
    // Only existing sites can allocate counters. Never block serving content on a metrics failure.
    let _ = db.execute(
        "INSERT INTO daily(host,day,requests,views,bytes,missing)
 SELECT host,date('now'),1,?2,?3,?4 FROM sites WHERE host=?1
 ON CONFLICT(host,day) DO UPDATE SET requests=requests+1,
 views=views+excluded.views,bytes=bytes+excluded.bytes,missing=missing+excluded.missing",
        params![host, view, bytes as i64, missing],
    );
}
pub fn report(db: &Connection, host: &str, scope: Option<i64>) -> anyhow::Result<Value> {
    let mut q = db.prepare(
        "SELECT host,day,requests,views,bytes,missing FROM daily
 WHERE (?1='' OR host=?1) AND (?2 IS NULL OR host IN (SELECT host FROM sites WHERE owner=?2)) AND day>=date('now','-29 days') ORDER BY day,host",
    )?;
    let rows=q.query_map(params![host,scope],|r|Ok(json!({"host":r.get::<_,String>(0)?,"day":r.get::<_,String>(1)?,
 "requests":r.get::<_,i64>(2)?,"views":r.get::<_,i64>(3)?,"bytes":r.get::<_,i64>(4)?,"missing":r.get::<_,i64>(5)?})))?;
    Ok(Value::Array(rows.collect::<rusqlite::Result<Vec<_>>>()?))
}
