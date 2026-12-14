//! Produce a publish_site request on stdout, without network access or credentials.
use crate::store::{FRAMEWORKS, domain_ok, valid_file};
use anyhow::{Context, Result, ensure};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::{Map, Value, json};
use std::{fs, io, path::Path};
#[derive(Default)]
struct Bundle {
    files: Map<String, Value>,
    size: u64,
}
impl Bundle {
    fn visit(&mut self, root: &Path, dir: &Path) -> Result<()> {
        for item in fs::read_dir(dir)? {
            let entry = item?;
            let path = entry.path();
            let relative = path
                .strip_prefix(root)?
                .to_str()
                .context("Use UTF-8 file names")?
                .replace(std::path::MAIN_SEPARATOR, "/");
            if entry.file_name() == ".DS_Store" {
                continue;
            }
            ensure!(
                valid_file(&relative),
                "Refusing hidden or invalid path: {relative}"
            );
            let kind = entry.file_type()?;
            if kind.is_dir() {
                self.visit(root, &path)?;
                continue;
            }
            ensure!(
                kind.is_file(),
                "Symlinks and special files cannot be published: {relative}"
            );
            ensure!(self.files.len() < 2000, "Too many files");
            self.size += entry.metadata()?.len();
            ensure!(self.size <= 32 * 1024 * 1024, "Folder exceeds 32 MiB");
            self.files
                .insert(relative, json!({"base64":STANDARD.encode(fs::read(path)?)}));
        }
        Ok(())
    }
}
pub fn pack(args: &[String]) -> Result<()> {
    ensure!(
        (4..=6).contains(&args.len()),
        "Usage: quicksite pack FOLDER DOMAIN SUBDOMAIN FRAMEWORK [--spa] [VERSION]"
    );
    let root = Path::new(&args[0]);
    ensure!(
        root.join("index.html").is_file(),
        "Choose a build folder containing index.html"
    );
    ensure!(
        domain_ok(&args[1]) && FRAMEWORKS.contains(&args[3].as_str()),
        "Check domain and framework"
    );
    let mut bundle = Bundle::default();
    bundle.visit(root, root)?;
    let mut payload =
        json!({"domain":args[1],"subdomain":args[2],"framework":args[3],"files":bundle.files});
    for arg in &args[4..] {
        if arg == "--spa" {
            payload["spa"] = json!(true)
        } else {
            payload["version"] = json!(arg.parse::<i64>()?)
        }
    }
    serde_json::to_writer(io::stdout().lock(), &payload)?;
    Ok(())
}
