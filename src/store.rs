use anyhow::{Context, Result, bail, ensure};
use base64::{Engine, engine::general_purpose::STANDARD};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value as V, json};

pub fn domain_ok(host: &str) -> bool {
    host.len() <= 253
        && (host == "localhost"
            || (host.contains('.')
                && host.split('.').all(label)
                && host
                    .rsplit('.')
                    .next()
                    .unwrap()
                    .bytes()
                    .any(|b| b.is_ascii_lowercase())))
}
fn label(s: &str) -> bool {
    (1..=63).contains(&s.len())
        && !s.starts_with('-')
        && !s.ends_with('-')
        && s.bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}
pub fn valid_file(path: &str) -> bool {
    path.len() <= 768
        && !path.contains('\\')
        && !path.chars().any(char::is_control)
        && path
            .split('/')
            .all(|p| !p.is_empty() && (!p.starts_with('.') || p == ".well-known"))
}
pub fn setup(db: &Connection) -> Result<()> {
    db.execute_batch("PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS domains(name TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS sites(host TEXT PRIMARY KEY, domain TEXT NOT NULL, active INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS releases(id INTEGER PRIMARY KEY AUTOINCREMENT, host TEXT NOT NULL, framework TEXT NOT NULL, spa INTEGER NOT NULL, created INTEGER DEFAULT(unixepoch()), size INTEGER NOT NULL, count INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS history ON releases(host,id);
 CREATE TABLE IF NOT EXISTS files(release INTEGER NOT NULL REFERENCES releases(id) ON DELETE CASCADE, path TEXT NOT NULL, body BLOB NOT NULL, PRIMARY KEY(release,path));")?;
    crate::auth::setup(db)?;
    crate::traffic::setup(db)?;
    Ok(())
}
pub fn live(db: &Connection, host: &str) -> bool {
    db.query_row("SELECT 1 FROM sites WHERE host=?", [host], |_| Ok(()))
        .is_ok()
}
fn query(db: &Connection, sql: &str, args: impl rusqlite::Params) -> Result<V> {
    let mut stmt = db.prepare(sql)?;
    let rows=stmt.query_map(args,|r| Ok(json!({"host":r.get::<_,String>(0)?,"version":r.get::<_,i64>(1)?,"framework":r.get::<_,String>(2)?,"spa":r.get::<_,bool>(3)?,"created":r.get::<_,i64>(4)?,"size":r.get::<_,i64>(5)?,"files":r.get::<_,i64>(6)?,"active":r.get::<_,bool>(7)?})))?;
    Ok(V::Array(rows.collect::<rusqlite::Result<Vec<_>>>()?))
}
const LIST: &str = "SELECT r.host,r.id,r.framework,r.spa,r.created,r.size,r.count,r.id=s.active FROM releases r JOIN sites s ON r.host=s.host ";
pub const FRAMEWORKS: [&str; 6] = ["HTML", "Next.js", "Astro", "React", "Vue", "Vite"];
#[cfg(test)]
fn run(db: &mut Connection, admin: &str, tool: &str, args: &V) -> Result<V> {
    run_as(db, admin, tool, args, &crate::auth::User::owner())
}
pub fn run_as(
    db: &mut Connection,
    admin: &str,
    tool: &str,
    args: &V,
    user: &crate::auth::User,
) -> Result<V> {
    ensure!(user.allow(tool), "Permission denied");
    let scope = user.scope();
    db.execute_batch("PRAGMA foreign_keys=ON;")?;
    let text = |k: &str| args[k].as_str().unwrap_or("");
    let domain = text("domain");
    let host = text("host");
    match tool {
        "traffic" => crate::traffic::report(db, host, scope),
        "move_site" => {
            let slug = text("subdomain");
            let name = format!("{slug}.{domain}");
            ensure!(
                domain_ok(domain) && label(slug) && name.len() <= 253 && name != admin,
                "Invalid or reserved hostname"
            );
            ensure!(name != host, "Choose a different address");
            let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            tx.query_row("SELECT 1 FROM domains WHERE name=?", [domain], |_| Ok(()))
                .context("Connect the target domain first")?;
            ensure!(!live(&tx, &name), "Address already in use");
            ensure!(
                tx.execute(
                    "UPDATE sites SET host=?,domain=? WHERE host=? AND active=? AND (?5 IS NULL OR owner=?5)",
                    params![name, domain, host, args["version"].as_i64(),scope]
                )? == 1,
                "Site changed. Refresh before moving"
            );
            tx.execute(
                "UPDATE releases SET host=? WHERE host=?",
                params![name, host],
            )?;
            tx.commit()?;
            Ok(json!({"host":name}))
        }
        "list_domains" => {
            let mut stmt = db.prepare("SELECT name FROM domains ORDER BY name")?;
            let names = stmt
                .query_map([], |r| r.get::<_, String>(0))?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            Ok(json!(names))
        }
        "add_domain" | "remove_domain" => {
            ensure!(
                domain_ok(domain),
                "Use a lowercase DNS name without a scheme or port"
            );
            if tool == "add_domain" {
                db.execute("INSERT OR IGNORE INTO domains VALUES (?)", [domain])?;
            } else {
                ensure!(db.execute("DELETE FROM domains WHERE name=?1 AND NOT EXISTS(SELECT 1 FROM sites WHERE domain=?1)",[domain])?==1,"Domain missing or still hosting sites");
            }
            Ok(json!({"domain":domain}))
        }
        "list_sites" => query(
            db,
            &format!(
                "{LIST} WHERE r.id=s.active AND (?1 IS NULL OR s.owner=?1) ORDER BY r.id DESC"
            ),
            [scope],
        ),
        "history" => query(
            db,
            &format!("{LIST} WHERE r.host=? AND (?2 IS NULL OR s.owner=?2) ORDER BY r.id DESC"),
            params![host, scope],
        ),
        "activate" => {
            let v = args["version"].as_i64().context("Version required")?;
            ensure!(db.execute("UPDATE sites SET active=?1 WHERE host=?2 AND (?3 IS NULL OR owner=?3) AND EXISTS(SELECT 1 FROM releases WHERE id=?1 AND host=?2)",params![v,host,scope])?==1,"Unknown version");
            Ok(json!({"host":host,"version":v}))
        }
        "delete_site" => {
            let tx = db.transaction()?;
            ensure!(
                tx.execute(
                    "DELETE FROM sites WHERE host=? AND active=? AND (?3 IS NULL OR owner=?3)",
                    params![host, args["version"].as_i64(), scope]
                )? == 1,
                "Check the current version before deleting"
            );
            tx.execute("DELETE FROM releases WHERE host=?", [host])?;
            tx.commit()?;
            Ok(json!({"deleted":host}))
        }
        "publish_site" => {
            let slug = text("subdomain");
            ensure!(
                label(slug) && domain_ok(domain),
                "Invalid domain or subdomain"
            );
            let name = format!("{slug}.{domain}");
            ensure!(
                name != admin && name.len() <= 253,
                "Reserved or invalid hostname"
            );
            let framework = if args.get("framework").is_none() {
                "HTML"
            } else {
                text("framework")
            };
            ensure!(FRAMEWORKS.contains(&framework), "Unsupported framework");
            let spa = args
                .get("spa")
                .map(V::as_bool)
                .unwrap_or(Some(false))
                .context("spa must be boolean")?;
            let mut assets = vec![];
            if let Some(html) = args.get("html") {
                ensure!(args.get("files").is_none(), "Pass either html or files");
                assets.push((
                    "index.html",
                    html.as_str()
                        .context("Expected HTML text")?
                        .as_bytes()
                        .to_vec(),
                ));
            } else {
                let files = args["files"].as_object().context("Provide html or files")?;
                ensure!(files.len() <= 2000, "Maximum 2000 files");
                for (path, file) in files {
                    ensure!(valid_file(path), "Invalid file path");
                    let bytes = if let Some(value) = file.as_str() {
                        value.as_bytes().to_vec()
                    } else {
                        STANDARD
                            .decode(
                                file["base64"]
                                    .as_str()
                                    .context("Expected text or base64 object")?,
                            )
                            .context("Invalid base64")?
                    };
                    assets.push((path.as_str(), bytes));
                }
            }
            ensure!(
                assets
                    .iter()
                    .any(|(p, b)| *p == "index.html" && !b.is_empty()),
                "A nonempty index.html is required"
            );
            let size: usize = assets.iter().map(|(_, b)| b.len()).sum();
            ensure!(size <= 32 * 1024 * 1024, "Maximum site size is 32 MiB");
            let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            tx.query_row("SELECT 1 FROM domains WHERE name=?", [domain], |_| Ok(()))
                .context("Connect this domain first")?;
            if let Some(owner) = scope {
                let taken: bool = tx.query_row(
                    "SELECT EXISTS(SELECT 1 FROM sites WHERE host=? AND owner<>?)",
                    params![name, owner],
                    |r| r.get(0),
                )?;
                ensure!(!taken, "Address unavailable");
            }
            let previous = tx
                .query_row("SELECT active FROM sites WHERE host=?", [&name], |r| {
                    r.get::<_, i64>(0)
                })
                .optional()?;
            ensure!(
                previous == args["version"].as_i64(),
                "Version conflict. List sites and supply the current version to replace it"
            );
            tx.execute(
                "INSERT INTO releases(host,framework,spa,size,count) VALUES(?,?,?,?,?)",
                params![name, framework, spa, size as i64, assets.len() as i64],
            )?;
            let id = tx.last_insert_rowid();
            {
                let mut insert = tx.prepare("INSERT INTO files VALUES(?,?,?)")?;
                for (path, body) in &assets {
                    insert.execute(params![id, path, body])?;
                }
            }
            tx.execute("INSERT INTO sites(host,domain,active,owner) VALUES(?,?,?,?) ON CONFLICT(host) DO UPDATE SET active=excluded.active",params![name,domain,id,user.id])?;
            tx.execute("DELETE FROM releases WHERE host=?1 AND id NOT IN (SELECT id FROM releases WHERE host=?1 ORDER BY id DESC LIMIT 5)",[&name])?;
            // Enforce limits after pruning and before exposing the new active version.
            let (total, sites): (i64, i64) = tx.query_row(
                "SELECT COALESCE(SUM(size),0),(SELECT COUNT(*) FROM sites) FROM releases",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )?;
            ensure!(
                total <= 1024 * 1024 * 1024 && sites <= 1000,
                "Workspace capacity exceeded (1 GiB retained data or 1000 sites)"
            );
            tx.commit()?;
            Ok(json!({"host":name,"version":id,"files":assets.len(),"size":size}))
        }
        _ => bail!("Unknown tool"),
    }
}
pub fn read(db: &Connection, host: &str, path: &str) -> Result<(String, Vec<u8>, bool)> {
    let raw = percent_encoding::percent_decode_str(path).decode_utf8()?;
    let key = raw.strip_prefix('/').unwrap_or(&raw);
    let base = key.strip_suffix('/').unwrap_or(key);
    ensure!(base.is_empty() || valid_file(base), "Invalid path");
    let tx = db.unchecked_transaction()?;
    let (id, spa): (i64, bool) = tx.query_row(
        "SELECT s.active,r.spa FROM sites s JOIN releases r ON s.active=r.id WHERE s.host=?",
        [host],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    let mut paths = if base.is_empty() {
        vec!["index.html".to_owned()]
    } else {
        vec![
            key.to_owned(),
            format!("{base}.html"),
            format!("{base}/index.html"),
        ]
    };
    if spa && !base.rsplit('/').next().unwrap().contains('.') {
        paths.push("index.html".into());
    }
    let mut stmt = tx.prepare("SELECT body FROM files WHERE release=? AND path=?")?;
    for (key, missing) in paths
        .into_iter()
        .map(|p| (p, false))
        .chain([("404.html".to_owned(), true)])
    {
        if let Some(body) = stmt.query_row(params![id, key], |r| r.get(0)).optional()? {
            return Ok((key, body, missing));
        }
    }
    bail!("Not found")
}

#[cfg(test)]
mod tests {
    use super::*;
    fn init() -> Connection {
        let mut db = Connection::open_in_memory().unwrap();
        setup(&db).unwrap();
        for domain in ["one.test", "two.test"] {
            run(
                &mut db,
                "admin.one.test",
                "add_domain",
                &json!({"domain":domain}),
            )
            .unwrap();
        }
        db
    }
    #[test]
    fn route_and_file_boundaries() {
        let mut db = init();
        for bad in ["-a", "a.", "a..b", "a:b", "/", "ANY", "", "a/b"] {
            assert!(!label(bad));
        }
        for bad in [
            "../x",
            "x/../../outside",
            "/index.html",
            "a\\b",
            ".env",
            "a//b",
            "a/./b",
        ] {
            assert!(!valid_file(bad));
        }
        let post = |db: &mut Connection, host: &str, domain: &str| {
            run(
                db,
                "admin.one.test",
                "publish_site",
                &json!({"domain":domain,"subdomain":host,"html":domain}),
            )
        };
        assert!(post(&mut db, "admin", "one.test").is_err());
        assert!(post(&mut db, "demo", "unknown.test").is_err());
        for d in ["one.test", "two.test"] {
            post(&mut db, "demo", d).unwrap();
            assert_eq!(
                read(&db, &format!("demo.{d}"), "/").unwrap().1,
                d.as_bytes()
            );
        }
        assert!(read(&db, "demo.one.test", "/%2e%2e/index.html").is_err());
        assert!(read(&db, "unknown.one.test", "/").is_err());
        assert!(
            run(
                &mut db,
                "admin.one.test",
                "remove_domain",
                &json!({"domain":"one.test"})
            )
            .is_err()
        );
    }
    #[test]
    fn release_retention_and_compare_before_write() {
        let mut db = init();
        let mut args = json!({"domain":"one.test","subdomain":"app","html":"Hello"});
        for _ in 0..7 {
            let release = run(&mut db, "admin.one.test", "publish_site", &args).unwrap();
            assert!(run(&mut db, "admin.one.test", "publish_site", &args).is_err());
            args["version"] = release["version"].clone();
        }
        let host = json!({"host":"app.one.test","version":1});
        assert_eq!(
            run(&mut db, "admin.one.test", "history", &host)
                .unwrap()
                .as_array()
                .unwrap()
                .len(),
            5
        );
        assert!(run(&mut db, "admin.one.test", "activate", &host).is_err());
        assert!(run(&mut db, "admin.one.test", "delete_site", &host).is_err());
        args["html"] = json!("");
        assert!(run(&mut db, "admin.one.test", "publish_site", &args).is_err());
        assert_eq!(read(&db, "app.one.test", "/").unwrap().1, b"Hello");
        assert_eq!(
            db.query_row("SELECT COUNT(*) FROM files", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            5
        );
    }
    #[test]
    fn static_exports_and_spa() {
        let mut db = init();
        let mut args = json!({"domain":"one.test","subdomain":"store","spa":true,"files":{
            "index.html":"app","faq.html":"FAQ","support/index.html":"help","404.html":"missing","a b.js":"ok"
        }});
        for (i, f) in FRAMEWORKS.iter().enumerate() {
            args["framework"] = json!(f);
            let result = run(&mut db, "admin.one.test", "publish_site", &args).unwrap();
            args["version"] = result["version"].clone();
            assert_eq!(result["version"], i + 1);
        }
        for (path, body, missing) in [
            ("/faq", "FAQ", false),
            ("/support/", "help", false),
            ("/a%20b.js", "ok", false),
            ("/account", "app", false),
            ("/none.css", "missing", true),
        ] {
            let (_, data, status) = read(&db, "store.one.test", path).unwrap();
            assert_eq!(data, body.as_bytes());
            assert_eq!(missing, status);
        }
    }
}
