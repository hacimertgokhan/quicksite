mod auth;
mod dns;
mod mcp;
mod pack;
mod store;
mod traffic;
use axum::{
    Json, Router,
    body::to_bytes,
    extract::{Request, State},
    http::{Method, StatusCode as S, header, uri::Authority},
    response::{IntoResponse, Response},
};
use rusqlite::Connection;
use serde_json::{Value, json};
use std::{env, sync::Arc};
use subtle::ConstantTimeEq;
use tower::ServiceExt;
use tower_http::services::ServeDir;
struct Config {
    path: String,
    admin: String,
    token: String,
    mcp: String,
    scheme: String,
    limit: Arc<tokio::sync::Semaphore>,
    uploads: Arc<tokio::sync::Semaphore>,
}
fn error(s: S, message: &str) -> Response {
    (s, Json(json!({"error":message}))).into_response()
}
fn content_type(path: &str) -> String {
    let mime = mime_guess::from_path(path).first_or_octet_stream();
    if mime.type_() == "text" {
        format!("{}; charset=utf-8", mime.essence_str())
    } else {
        mime.essence_str().to_owned()
    }
}
fn authorized(given: &str, key: &str) -> bool {
    !key.is_empty() && bool::from(given.as_bytes().ct_eq(key.as_bytes()))
}
async fn handle(State(cfg): State<Arc<Config>>, req: Request) -> Response {
    let Some(host) = req
        .headers()
        .get(header::HOST)
        .and_then(|h| h.to_str().ok())
        .and_then(|h| h.parse::<Authority>().ok())
        .map(|a| a.host().to_ascii_lowercase())
    else {
        return S::BAD_REQUEST.into_response();
    };
    let path = req.uri().path().to_string();
    let track = req.method() == Method::GET;
    let read = req.method() == Method::GET || req.method() == Method::HEAD;
    let panel = host == cfg.admin;
    if panel && read && path == "/healthz" {
        return "ok".into_response();
    }
    if panel && read && path != "/mcp" && !path.starts_with("/api/") && path != "/_cert" {
        let mut response = ServeDir::new("dashboard/dist")
            .oneshot(req)
            .await
            .unwrap()
            .into_response();
        let headers = response.headers_mut();
        for (key, value) in [
            ("x-frame-options", "DENY"),
            ("x-content-type-options", "nosniff"),
            ("referrer-policy", "no-referrer"),
            ("cross-origin-opener-policy", "same-origin"),
            ("cross-origin-resource-policy", "same-origin"),
            (
                "permissions-policy",
                "camera=(), microphone=(), geolocation=(), payment=()",
            ),
            (
                "content-security-policy",
                "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'",
            ),
        ] {
            headers.insert(key, value.parse().unwrap());
        }
        return response;
    }
    let permit = match cfg.limit.clone().try_acquire_owned() {
        Ok(p) => p,
        Err(_) => return S::TOO_MANY_REQUESTS.into_response(),
    };
    let port = req
        .uri()
        .port_u16()
        .or_else(|| {
            req.headers()[header::HOST]
                .to_str()
                .ok()?
                .parse::<Authority>()
                .ok()?
                .port_u16()
        })
        .map(|p| format!(":{p}"))
        .unwrap_or_default();
    let cert = (panel || host == "quicksite") && read && path == "/_cert";
    let query = req
        .uri()
        .query()
        .unwrap_or("")
        .strip_prefix("domain=")
        .unwrap_or("")
        .to_ascii_lowercase();
    let mut actor = None;
    let mut credential_copy = String::new();
    let mut session = String::new();
    let mut master = false;
    let mut input = Value::Null;
    let mut upload_permit = None;
    if panel && !cert {
        if req.method() != Method::POST || !(path.starts_with("/api/") || path == "/mcp") {
            return S::METHOD_NOT_ALLOWED.into_response();
        }
        if req.headers().get_all(header::ORIGIN).iter().count() > 1
            || req.headers().get_all(header::AUTHORIZATION).iter().count() > 1
        {
            return S::BAD_REQUEST.into_response();
        }
        if let Some(origin) = req.headers().get(header::ORIGIN) {
            let expected = format!(
                "{}://{}",
                cfg.scheme,
                req.headers()[header::HOST].to_str().unwrap()
            );
            if origin != expected.as_str() {
                return S::FORBIDDEN.into_response();
            }
        }
        let key = req
            .headers()
            .get(header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.strip_prefix("Bearer "))
            .unwrap_or("");
        let mcp = path == "/mcp";
        master = authorized(key, if mcp { &cfg.mcp } else { &cfg.token });
        if master {
            actor = Some(auth::User::owner());
        } else if path != "/api/login" {
            let credential = if mcp {
                key.to_owned()
            } else {
                if req.headers().contains_key(header::AUTHORIZATION)
                    || !req.headers().contains_key(header::ORIGIN)
                {
                    return error(S::UNAUTHORIZED, "Invalid access token");
                }
                let prefix = if cfg.scheme == "https" {
                    "__Host-qs="
                } else {
                    "qs_local="
                };
                session = req
                    .headers()
                    .get(header::COOKIE)
                    .and_then(|v| v.to_str().ok())
                    .and_then(|v| v.split(';').find_map(|c| c.trim().strip_prefix(prefix)))
                    .unwrap_or("")
                    .to_owned();
                session.clone()
            };
            if credential.len() != 64 {
                return error(S::UNAUTHORIZED, "Invalid access token");
            }
            credential_copy.clone_from(&credential);
            let database = cfg.path.clone();
            actor = tokio::task::spawn_blocking(move || {
                Connection::open(database)
                    .ok()
                    .and_then(|db| auth::find(&db, &credential, mcp))
            })
            .await
            .ok()
            .flatten();
            if actor.is_none() {
                return error(S::UNAUTHORIZED, "Invalid access token");
            }
        }
        if path == "/api/login" && !req.headers().contains_key(header::ORIGIN) {
            return error(S::FORBIDDEN, "Sign in from the console");
        }
        let is_json = req
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.split(';').next())
            .is_some_and(|v| v.trim().eq_ignore_ascii_case("application/json"));
        if !is_json {
            return error(S::UNSUPPORTED_MEDIA_TYPE, "Expected application/json");
        }
        let limit = if matches!(path.as_str(), "/mcp" | "/api/publish_site") {
            let Ok(slot) = cfg.uploads.clone().try_acquire_owned() else {
                return error(S::TOO_MANY_REQUESTS, "Publisher busy");
            };
            upload_permit = Some(slot);
            48 * 1024 * 1024
        } else {
            64 * 1024
        };
        let body = match tokio::time::timeout(
            std::time::Duration::from_secs(60),
            to_bytes(req.into_body(), limit),
        )
        .await
        {
            Ok(Ok(bytes)) => bytes,
            Ok(Err(_)) => return error(S::PAYLOAD_TOO_LARGE, "Request exceeds endpoint limit"),
            Err(_) => return error(S::REQUEST_TIMEOUT, "Upload timed out"),
        };
        input = match serde_json::from_slice(&body) {
            Ok(v) => v,
            Err(_) => return error(S::BAD_REQUEST, "Invalid JSON"),
        };
    } else if !read {
        return S::METHOD_NOT_ALLOWED.into_response();
    }
    if panel && path == "/api/check_dns" {
        let domain = input["domain"].as_str().unwrap_or("").to_owned();
        let checked = domain.clone();
        let database = cfg.path.clone();
        let configured = tokio::task::spawn_blocking(move || {
            Connection::open(database)
                .and_then(|db| {
                    db.query_row("SELECT 1 FROM domains WHERE name=?", [checked], |_| Ok(()))
                })
                .is_ok()
        })
        .await
        .unwrap_or(false);
        if !configured || !store::domain_ok(&domain) {
            return error(S::BAD_REQUEST, "Unknown domain");
        }
        return Json(dns::check(&cfg.admin, &domain).await).into_response();
    }
    tokio::task::spawn_blocking(move || {
        let _permits = (permit, upload_permit);
        let Ok(mut db) = Connection::open(&cfg.path) else {
            return S::SERVICE_UNAVAILABLE.into_response();
        };
        if cert {
            return if query == cfg.admin || store::live(&db, &query) {
                S::OK
            } else {
                S::NOT_FOUND
            }
            .into_response();
        }
        if !panel {
            let host = if cfg.admin == "localhost"
                && host.matches('.').count() >= 2
                && host.ends_with(".localhost")
                && !store::live(&db, &host)
            {
                host.trim_end_matches(".localhost").to_owned()
            } else {
                host
            };
            let result = store::read(&db, &host, &path);
            if track {
                match &result {
                    Ok((file, bytes, missing)) => traffic::count(
                        &db,
                        &host,
                        !*missing && content_type(file).starts_with("text/html"),
                        bytes.len(),
                        *missing,
                    ),
                    Err(_) if store::live(&db, &host) => traffic::count(&db, &host, false, 0, true),
                    _ => {}
                }
            }
            return match result {
                Ok((file, data, missing)) => (
                    if missing { S::NOT_FOUND } else { S::OK },
                    [
                        (header::CONTENT_TYPE, content_type(&file).as_str()),
                        (header::CACHE_CONTROL, "no-cache"),
                        (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
                    ],
                    data,
                )
                    .into_response(),
                Err(_) => (S::NOT_FOUND, "Page not found").into_response(),
            };
        }
        let cookie = |value: &str, ttl: u32| {
            let (name, secure) = if cfg.scheme == "https" {
                ("__Host-qs", "; Secure")
            } else {
                ("qs_local", "")
            };
            format!("{name}={value}; Path=/; HttpOnly; SameSite=Strict; Max-Age={ttl}{secure}")
        };
        if path == "/api/login" {
            let signed = if master {
                auth::issue(&db, 0)
            } else {
                auth::login(&mut db, &input)
            };
            return match signed {
                Ok((profile, token)) => {
                    ([(header::SET_COOKIE, cookie(&token, 43200))], Json(profile)).into_response()
                }
                Err(_) => error(
                    S::UNAUTHORIZED,
                    "Invalid credentials, expired invitation or temporarily locked account",
                ),
            };
        }
        // Recheck credentials after receiving a potentially slow publication.
        if !master {
            actor = auth::find(&db, &credential_copy, path == "/mcp");
        }
        let Some(user) = actor else {
            return error(S::UNAUTHORIZED, "Invalid access token");
        };
        if path == "/mcp" {
            return mcp::rpc(&mut db, &cfg.admin, &input, &cfg.scheme, &port, &user);
        }
        let tool = &path[5..];
        if !user.allow(tool) {
            return error(S::FORBIDDEN, "Permission denied");
        }
        let result = match tool {
            "me" | "users" | "invite" | "disable" | "enable" | "reset_invite" | "set_role"
            | "change_password" | "rotate_key" | "revoke_key" | "logout" => {
                auth::account(&mut db, &user, tool, &input, &session, master)
            }
            _ => store::run_as(&mut db, &cfg.admin, tool, &input, &user),
        };
        match result {
            Ok(v) if matches!(tool, "logout" | "change_password") => {
                ([(header::SET_COOKIE, cookie("", 0))], Json(v)).into_response()
            }
            Ok(v) => Json(v).into_response(),
            Err(e) => error(S::BAD_REQUEST, &e.to_string()),
        }
    })
    .await
    .unwrap_or_else(|_| S::INTERNAL_SERVER_ERROR.into_response())
}
#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let args: Vec<_> = env::args().skip(1).collect();
    if args.first().is_some_and(|s| s == "pack") {
        return pack::pack(&args[1..]);
    }
    let token = env::var("QUICKSITE_TOKEN")?;
    let mcp = env::var("MCP_TOKEN").unwrap_or_default();
    anyhow::ensure!(
        token.len() >= 32 && (mcp.is_empty() || mcp.len() >= 32),
        "Use at least 32 random characters per token"
    );
    anyhow::ensure!(token != mcp, "Admin and MCP tokens must be different");
    let admin = env::var("ADMIN_HOST").unwrap_or_else(|_| "localhost".into());
    anyhow::ensure!(store::domain_ok(&admin), "Invalid ADMIN_HOST");
    let path = env::var("DATABASE").unwrap_or_else(|_| "quicksite.db".into());
    let db = Connection::open(&path)?;
    store::setup(&db)?;
    if admin == "localhost" {
        db.execute("INSERT OR IGNORE INTO domains VALUES('localhost')", [])?;
    }
    if let Ok(root) = env::var("PRIMARY_DOMAIN")
        && !root.is_empty()
    {
        anyhow::ensure!(
            store::domain_ok(&root) && root != "localhost" && admin != "localhost",
            "Set valid PRIMARY_DOMAIN and ADMIN_HOST values"
        );
        db.execute_batch("CREATE TABLE IF NOT EXISTS bootstrapped(domain TEXT PRIMARY KEY)")?;
        let tx = db.unchecked_transaction()?;
        if tx.execute("INSERT OR IGNORE INTO bootstrapped VALUES(?)", [&root])? == 1 {
            tx.execute("INSERT OR IGNORE INTO domains VALUES(?)", [root])?;
        }
        tx.commit()?;
    }
    drop(db);
    let maintenance = path.clone();
    tokio::spawn(async move {
        loop {
            tokio::time::sleep(std::time::Duration::from_secs(3600)).await;
            let db_path = maintenance.clone();
            let _ = tokio::task::spawn_blocking(move || {
                Connection::open(db_path).and_then(|db| traffic::prune(&db))
            })
            .await;
        }
    });
    let scheme = if admin == "localhost" {
        "http"
    } else {
        "https"
    }
    .to_string();
    let config = Config {
        path,
        admin,
        token,
        mcp,
        scheme,
        limit: Arc::new(tokio::sync::Semaphore::new(12)),
        uploads: Arc::new(tokio::sync::Semaphore::new(2)),
    };
    let addr = env::var("BIND").unwrap_or_else(|_| "127.0.0.1:8787".to_owned());
    let listener = tokio::net::TcpListener::bind(&addr).await?;
    println!("Quicksite listening on {addr}");
    axum::serve(
        listener,
        Router::new()
            .fallback(handle)
            .layer(axum::middleware::map_response(
                |mut response: Response| async move {
                    response
                        .headers_mut()
                        .entry(header::CACHE_CONTROL)
                        .or_insert("no-store".parse().unwrap());
                    response
                        .headers_mut()
                        .entry(header::X_CONTENT_TYPE_OPTIONS)
                        .or_insert("nosniff".parse().unwrap());
                    if response
                        .headers()
                        .get(header::CACHE_CONTROL)
                        .is_some_and(|value| value == "no-store")
                        && response
                            .headers()
                            .get(header::CONTENT_TYPE)
                            .is_some_and(|mime| mime.as_bytes().starts_with(b"application/json"))
                    {
                        response.headers_mut().insert(
                            "cross-origin-resource-policy",
                            "same-origin".parse().unwrap(),
                        );
                        response.headers_mut().insert(
                            header::CONTENT_SECURITY_POLICY,
                            "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"
                                .parse()
                                .unwrap(),
                        );
                    }
                    response
                },
            ))
            .with_state(Arc::new(config)),
    )
    .with_graceful_shutdown(shutdown())
    .await?;
    Ok(())
}

async fn shutdown() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        let mut term = signal(SignalKind::terminate()).expect("install SIGTERM handler");
        tokio::select! { _ = term.recv()=>{}, _ = tokio::signal::ctrl_c()=>{} }
    }
    #[cfg(not(unix))]
    let _ = tokio::signal::ctrl_c().await;
}
