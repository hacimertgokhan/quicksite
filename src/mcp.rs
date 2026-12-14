use crate::store;
use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use rusqlite::Connection;
use serde_json::{Value as V, json};

fn tools() -> Vec<V> {
    let string = json!({"type":"string"});
    let version = json!({"type":"integer","minimum":1,"description":"Active version from list_sites, required for updates"});
    let tool = |name: &str, description: &str, properties: V, required: V| json!({"name":name,"description":description,"inputSchema":{"type":"object","properties":properties,"required":required,"additionalProperties":false}});
    vec![
        tool(
            "list_domains",
            "List root domains configured by the operator",
            json!({}),
            json!([]),
        ),
        tool(
            "list_sites",
            "List live hosts, versions, framework and size",
            json!({}),
            json!([]),
        ),
        tool(
            "publish_site",
            "Publish immediately. Send html for one page or files for a complete static build including index.html. Omit version to create. Pass active version for a full replacement.",
            json!({
            "domain":string,"subdomain":string,"html":string,"spa":{"type":"boolean"},"framework":{"type":"string","enum":store::FRAMEWORKS},"version":version,
            "files":{"type":"object","additionalProperties":{"oneOf":[string,{"type":"object","properties":{"base64":string},"required":["base64"]}]}}
            }),
            json!(["domain", "subdomain"]),
        ),
        tool(
            "history",
            "List the last five releases of a full hostname",
            json!({"host":string}),
            json!(["host"]),
        ),
        tool(
            "activate",
            "Make a retained release live",
            json!({"host":string,"version":{"type":"integer"}}),
            json!(["host", "version"]),
        ),
    ]
}
pub fn rpc(
    db: &mut Connection,
    admin: &str,
    msg: &V,
    scheme: &str,
    port: &str,
    user: &crate::auth::User,
) -> Response {
    let id = &msg["id"];
    let err = |code: i32, message: &str| {
        Json(json!({"jsonrpc":"2.0","id":id,"error":{"code":code,"message":message}}))
            .into_response()
    };
    if msg["jsonrpc"] != "2.0" || !msg["method"].is_string() {
        return err(-32600, "Invalid request");
    }
    if msg.get("id").is_none() {
        return StatusCode::ACCEPTED.into_response();
    }
    let params = &msg["params"];
    let result = match msg["method"].as_str().unwrap() {
        "initialize" => {
            json!({"protocolVersion":"2025-06-18","serverInfo":{"name":"quicksite","version":env!("CARGO_PKG_VERSION")},"capabilities":{"tools":{"listChanged":false}}})
        }
        "ping" => json!({}),
        "tools/list" => json!({"tools":tools()}),
        "tools/call" => {
            let name = params["name"].as_str().unwrap_or("");
            if !tools().iter().any(|t| t["name"] == name) {
                return err(-32602, "Unknown tool");
            }
            match store::run_as(db, admin, name, &params["arguments"], user) {
                Ok(mut v) => {
                    if name == "publish_site" {
                        let host = v["host"].as_str().unwrap();
                        let suffix = if admin == "localhost" && !host.ends_with(".localhost") {
                            ".localhost"
                        } else {
                            ""
                        };
                        v["url"] = json!(format!("{scheme}://{host}{suffix}{port}"));
                    }
                    json!({"content":[{"type":"text","text":v.to_string()}],"isError":false})
                }
                Err(e) => json!({"content":[{"type":"text","text":e.to_string()}],"isError":true}),
            }
        }
        _ => return err(-32601, "Method not found"),
    };
    Json(json!({"jsonrpc":"2.0","id":id,"result":result})).into_response()
}
