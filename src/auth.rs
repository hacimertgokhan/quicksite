use anyhow::{Context, Result, bail, ensure};
use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier, password_hash::SaltString};
use rand_core::{OsRng, RngCore};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

pub fn setup(db: &Connection) -> Result<()> {
    db.execute_batch("CREATE TABLE IF NOT EXISTS accounts(id INTEGER PRIMARY KEY,username TEXT UNIQUE NOT NULL,role TEXT NOT NULL,password TEXT,disabled INTEGER NOT NULL DEFAULT 0,invite TEXT,expires INTEGER,agent TEXT UNIQUE,failures INTEGER DEFAULT 0,retry INTEGER DEFAULT 0);
 INSERT OR IGNORE INTO accounts(id,username,role) VALUES(0,'owner','Owner');
 CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,uid INTEGER NOT NULL,expires INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS sessions_uid ON sessions(uid);")?;
    if !db.column_exists(None, "sites", "owner")? {
        db.execute(
            "ALTER TABLE sites ADD COLUMN owner INTEGER NOT NULL DEFAULT 0",
            [],
        )?;
    }
    Ok(())
}

#[derive(Clone)]
pub struct User {
    pub id: i64,
    pub role: String,
    pub name: String,
    pub configured: bool,
}
impl User {
    pub fn owner() -> Self {
        Self {
            id: 0,
            role: "Owner".into(),
            name: "owner".into(),
            configured: false,
        }
    }
    pub fn scope(&self) -> Option<i64> {
        (self.role == "Publisher").then_some(self.id)
    }
    pub fn info(&self) -> Value {
        json!({"id":self.id,"role":self.role,"username":self.name,"configured":self.configured})
    }
    pub fn allow(&self, tool: &str) -> bool {
        match tool {
            "list_sites" | "list_domains" | "traffic" | "history" | "check_dns" | "me"
            | "logout" | "change_password" => true,
            "publish_site" | "activate" | "move_site" | "delete_site" | "rotate_key"
            | "revoke_key" => self.role != "Viewer",
            _ => self.role == "Owner",
        }
    }
}
pub fn digest(s: &str) -> String {
    format!("{:x}", Sha256::digest(s.as_bytes()))
}
fn random() -> String {
    let mut bytes = [0u8; 32];
    OsRng.fill_bytes(&mut bytes);
    format!("{:x}", Sha256::digest(bytes))
}
pub fn find(db: &Connection, raw: &str, agent: bool) -> Option<User> {
    if raw.len() != 64 {
        return None;
    }
    let clause = if agent {
        "agent=?1"
    } else {
        "id=(SELECT uid FROM sessions WHERE hash=?1 AND expires>unixepoch())"
    };
    db.query_row(&format!("SELECT id,username,role,password IS NOT NULL FROM accounts WHERE disabled=0 AND {clause}"),[digest(raw)],|r|Ok(User{id:r.get(0)?,name:r.get(1)?,role:r.get(2)?,configured:r.get(3)?})).ok()
}
fn password_hash(password: &str) -> Result<String> {
    ensure!(
        (12..=256).contains(&password.len()) && password.trim().len() >= 12,
        "Use a password of 12–256 bytes"
    );
    Argon2::default()
        .hash_password(password.as_bytes(), &SaltString::generate(&mut OsRng))
        .map(|h| h.to_string())
        .map_err(|_| anyhow::anyhow!("Password hashing failed"))
}
fn verify(password: &str, hash: &str) -> bool {
    password.len() <= 256
        && PasswordHash::new(hash).is_ok_and(|p| {
            Argon2::default()
                .verify_password(password.as_bytes(), &p)
                .is_ok()
        })
}
fn invalidate(db: &Connection, id: i64) -> Result<()> {
    db.execute("DELETE FROM sessions WHERE uid=?", [id])?;
    db.execute(
        "UPDATE accounts SET agent=NULL,invite=NULL WHERE id=?",
        [id],
    )?;
    Ok(())
}
pub fn login(db: &mut Connection, input: &Value) -> Result<(Value, String)> {
    let username = input["username"]
        .as_str()
        .unwrap_or("")
        .trim()
        .to_lowercase();
    let password = input["password"].as_str().unwrap_or("");
    let invite = input["invite"].as_str().unwrap_or("");
    let id = if !invite.is_empty() {
        let hash = digest(invite);
        let id:i64=db.query_row("SELECT id FROM accounts WHERE invite=? AND expires>unixepoch() AND disabled=0 AND id<>0",[&hash],|r|r.get(0)).context("Invitation invalid or expired")?;
        let encoded = password_hash(password)?;
        ensure!(db.execute("UPDATE accounts SET password=?,invite=NULL,failures=0,retry=0 WHERE id=? AND invite=? AND disabled=0 AND expires>unixepoch()",params![encoded,id,hash])?==1,"Invitation already used");
        id
    } else {
        let (id,hash):(i64,String)=db.query_row("SELECT id,password FROM accounts WHERE username=? AND disabled=0 AND retry<=unixepoch()",[username],|r|Ok((r.get(0)?,r.get(1)?))).context("Invalid sign-in or temporarily locked")?;
        if !verify(password, &hash) {
            db.execute("UPDATE accounts SET failures=(failures+1)%5,retry=CASE WHEN failures>=4 THEN unixepoch()+60 ELSE retry END WHERE id=?", [id])?;
            bail!("Invalid sign-in or temporarily locked")
        }
        ensure!(
            db.execute(
                "UPDATE accounts SET failures=0,retry=0 WHERE id=? AND password=? AND disabled=0",
                params![id, hash]
            )? == 1,
            "Account changed"
        );
        id
    };
    issue(db, id)
}
pub fn issue(db: &Connection, id: i64) -> Result<(Value, String)> {
    let raw = random();
    db.execute("DELETE FROM sessions WHERE expires<=unixepoch() OR hash IN (SELECT hash FROM sessions WHERE uid=? ORDER BY expires DESC,rowid DESC LIMIT -1 OFFSET 7)",[id])?;
    db.execute(
        "INSERT INTO sessions VALUES(?,?,unixepoch()+43200)",
        params![digest(&raw), id],
    )?;
    let user = find(db, &raw, false).context("Account unavailable")?;
    Ok((user.info(), raw))
}
pub fn account(
    db: &mut Connection,
    user: &User,
    tool: &str,
    input: &Value,
    session: &str,
    master: bool,
) -> Result<Value> {
    ensure!(user.allow(tool), "Permission denied");
    let role = input["role"].as_str().unwrap_or("");
    let id = input["id"].as_i64().unwrap_or(-1);
    match tool {
        "me" => Ok(user.info()),
        "logout" => {
            db.execute("DELETE FROM sessions WHERE hash=?", [digest(session)])?;
            Ok(json!({}))
        }
        "change_password" => {
            let hash: Option<String> =
                db.query_row("SELECT password FROM accounts WHERE id=?", [user.id], |r| {
                    r.get(0)
                })?;
            ensure!(
                master
                    || hash
                        .as_ref()
                        .is_none_or(|h| verify(input["current"].as_str().unwrap_or(""), h)),
                "Incorrect current password"
            );
            let encoded = password_hash(input["password"].as_str().unwrap_or(""))?;
            let tx = db.transaction()?;
            ensure!(tx.execute("UPDATE accounts SET password=?,failures=0,retry=0 WHERE id=? AND password IS ?",params![encoded,user.id,hash])?==1,"Account changed");
            invalidate(&tx, user.id)?;
            tx.commit()?;
            Ok(json!({"signedOut":true}))
        }
        "rotate_key" | "revoke_key" => {
            let raw = (tool == "rotate_key").then(random);
            db.execute(
                "UPDATE accounts SET agent=? WHERE id=?",
                params![raw.as_deref().map(digest), user.id],
            )?;
            Ok(json!({"token":raw}))
        }
        "users" => {
            let mut stmt=db.prepare("SELECT id,username,role,disabled,password IS NOT NULL,(SELECT count(*) FROM sites WHERE owner=accounts.id) FROM accounts ORDER BY id")?;
            let rows=stmt.query_map([],|r|Ok(json!({"id":r.get::<_,i64>(0)?,"username":r.get::<_,String>(1)?,"role":r.get::<_,String>(2)?,"disabled":r.get::<_,bool>(3)?,"configured":r.get::<_,bool>(4)?,"sites":r.get::<_,i64>(5)?})))?;
            Ok(Value::Array(rows.collect::<rusqlite::Result<Vec<_>>>()?))
        }
        "invite" => {
            ensure!(
                matches!(role, "Publisher" | "Viewer"),
                "Choose a supported role"
            );
            let name = input["username"]
                .as_str()
                .unwrap_or("")
                .trim()
                .to_ascii_lowercase();
            ensure!(
                (3..=40).contains(&name.len())
                    && name
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b)),
                "Use 3–40 letters, digits, dots, dashes or underscores"
            );
            let raw = random();
            ensure!(db.execute("INSERT OR IGNORE INTO accounts(username,role,invite,expires) VALUES(?,?,?,unixepoch()+86400)",params![name,role,digest(&raw)])?==1,"Username already exists");
            Ok(json!({"invite":raw}))
        }
        "set_role" | "disable" | "enable" | "reset_invite" => {
            ensure!(id > 0, "Owner cannot be changed");
            let tx = db.transaction()?;
            tx.query_row("SELECT id FROM accounts WHERE id=?", [id], |r| {
                r.get::<_, i64>(0)
            })
            .optional()?
            .context("Unknown account")?;
            invalidate(&tx, id)?;
            let mut value = json!({});
            match tool {
                "set_role" => {
                    ensure!(matches!(role, "Publisher" | "Viewer"), "Unknown role");
                    tx.execute("UPDATE accounts SET role=? WHERE id=?", params![role, id])?;
                }
                "reset_invite" => {
                    let raw = random();
                    tx.execute("UPDATE accounts SET disabled=0,password=NULL,invite=?,expires=unixepoch()+86400 WHERE id=?",params![digest(&raw),id])?;
                    value = json!({"invite":raw});
                }
                _ => {
                    tx.execute(
                        "UPDATE accounts SET disabled=? WHERE id=?",
                        params![tool == "disable", id],
                    )?;
                }
            }
            tx.commit()?;
            Ok(value)
        }
        _ => bail!("Unknown account action"),
    }
}
