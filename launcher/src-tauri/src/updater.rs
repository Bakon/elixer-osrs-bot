// osrs-bot: updater for installs made from the release zip. It never runs on
// its own: the launcher stays fully offline until the user clicks Update in
// the footer, and it refuses while scripts are running.
//
// Runtime files (scripts, libraries, script-library.json, ...) follow the
// `main` branch of the GitHub repo: the zip ships runtime/.elixer-manifest.json
// (the git blob hash of every tracked runtime file at the packaged commit), so
// an update only downloads the files whose hash changed and removes the ones
// that were deleted upstream. Files the repo doesn't track (credentials,
// configs, logs, caches) are never touched.
//
// The launcher exe itself follows the latest GitHub release: when its tag
// differs from this build's version, the new exe is swapped in next to the
// running one and the app restarts.
//
// The author's install (runtime inside the git checkout) never self-updates.
// Downloads go through Windows' own curl.exe so the app needs no HTTP stack.
use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
    process::Command,
    sync::Mutex,
};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, State};

use crate::LauncherVariables;

const REPO: &str = "Bakon/elixer-osrs-bot";
const BRANCH: &str = "main";
const MANIFEST: &str = ".elixer-manifest.json";
const STAGING: &str = ".update-staging";
const EXE_ASSET: &str = "elixer-launcher.exe";

#[derive(Serialize, Deserialize, Default)]
struct Manifest {
    commit: String,
    // runtime-relative path -> git blob sha
    files: BTreeMap<String, String>,
}

#[derive(Serialize, Default)]
pub struct UpdateReport {
    checked: bool,
    updated: usize,
    removed: usize,
    error: Option<String>,
}

fn curl() -> Command {
    let exe = std::env::var("SystemRoot")
        .map(|root| PathBuf::from(root).join("System32").join("curl.exe"))
        .ok()
        .filter(|p| p.is_file())
        .unwrap_or_else(|| PathBuf::from("curl.exe"));
    let mut cmd = Command::new(exe);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    cmd.args([
        "--silent",
        "--show-error",
        "--fail",
        "--location",
        "--max-time",
        "120",
        "--user-agent",
        "elixer-launcher",
    ]);
    cmd
}

fn get(url: &str, accept: &str) -> Result<String, String> {
    let out = curl()
        .args(["--header", &format!("Accept: {accept}"), url])
        .output()
        .map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err(format!("{url}: {}", String::from_utf8_lossy(&out.stderr).trim()));
    }
    String::from_utf8(out.stdout).map_err(|e| e.to_string())
}

fn download(url: &str, dest: &Path) -> Result<(), String> {
    if let Some(dir) = dest.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let out = curl()
        .arg("--output")
        .arg(dest)
        .arg(url)
        .output()
        .map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err(format!("{url}: {}", String::from_utf8_lossy(&out.stderr).trim()));
    }
    Ok(())
}

fn encode_path(path: &str) -> String {
    let mut out = String::with_capacity(path.len());
    for b in path.bytes() {
        if b.is_ascii_alphanumeric() || b"-._~/".contains(&b) {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

fn update_runtime(simba: &Path, report: &mut UpdateReport) -> Result<(), String> {
    let manifest_path = simba.join(MANIFEST);
    let text = fs::read_to_string(&manifest_path)
        .map_err(|_| "no update manifest in this install".to_string())?;
    let mut manifest: Manifest = serde_json::from_str(&text).map_err(|e| e.to_string())?;

    let commit = get(
        &format!("https://api.github.com/repos/{REPO}/commits/{BRANCH}"),
        "application/vnd.github.sha",
    )?
    .trim()
    .to_string();
    if commit.len() != 40 || !commit.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("unexpected response for the latest commit".into());
    }
    if commit == manifest.commit {
        return Ok(());
    }

    let tree: Value = serde_json::from_str(&get(
        &format!("https://api.github.com/repos/{REPO}/git/trees/{commit}?recursive=1"),
        "application/vnd.github+json",
    )?)
    .map_err(|e| e.to_string())?;
    if tree["truncated"].as_bool() == Some(true) {
        return Err("repository tree listing was truncated".into());
    }
    let mut latest = BTreeMap::new();
    for entry in tree["tree"].as_array().ok_or("unexpected tree response")? {
        if entry["type"].as_str() != Some("blob") {
            continue;
        }
        let (Some(path), Some(sha)) = (entry["path"].as_str(), entry["sha"].as_str()) else {
            continue;
        };
        if let Some(rel) = path.strip_prefix("runtime/") {
            latest.insert(rel.to_string(), sha.to_string());
        }
    }
    // Never act on an empty listing - that would delete the whole install.
    if latest.is_empty() {
        return Err("repository tree has no runtime files".into());
    }

    let changed: Vec<String> = latest
        .iter()
        .filter(|(rel, sha)| {
            manifest.files.get(*rel) != Some(*sha) || !simba.join(rel.as_str()).exists()
        })
        .map(|(rel, _)| rel.clone())
        .collect();

    // Download everything first; only swap files in once all downloads worked.
    let staging = simba.join(STAGING);
    let _ = fs::remove_dir_all(&staging);
    for rel in &changed {
        let url = format!(
            "https://raw.githubusercontent.com/{REPO}/{commit}/runtime/{}",
            encode_path(rel)
        );
        if let Err(e) = download(&url, &staging.join(rel)) {
            let _ = fs::remove_dir_all(&staging);
            return Err(e);
        }
    }

    // A file that can't be replaced right now (in use) keeps its old manifest
    // entry, so the next start retries it.
    let mut complete = true;
    for rel in &changed {
        let local = simba.join(rel);
        if let Some(dir) = local.parent() {
            let _ = fs::create_dir_all(dir);
        }
        if fs::rename(staging.join(rel), &local).is_ok() {
            manifest.files.insert(rel.clone(), latest[rel].clone());
            report.updated += 1;
        } else {
            complete = false;
        }
    }
    let removed: Vec<String> = manifest
        .files
        .keys()
        .filter(|rel| !latest.contains_key(*rel))
        .cloned()
        .collect();
    for rel in removed {
        let local = simba.join(&rel);
        if !local.exists() || fs::remove_file(&local).is_ok() {
            manifest.files.remove(&rel);
            report.removed += 1;
        } else {
            complete = false;
        }
    }
    let _ = fs::remove_dir_all(&staging);

    if complete {
        manifest.commit = commit;
    }
    let text = serde_json::to_string_pretty(&manifest).map_err(|e| e.to_string())?;
    fs::write(&manifest_path, text).map_err(|e| e.to_string())
}

fn parse_version(text: &str) -> Option<(u64, u64, u64)> {
    let mut parts = text.trim().trim_start_matches('v').split('.');
    let mut next = || parts.next()?.parse::<u64>().ok();
    Some((next()?, next()?, next()?))
}

fn update_launcher(app: &AppHandle) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let _ = fs::remove_file(exe.with_extension("exe.old"));

    let release: Value = serde_json::from_str(&get(
        &format!("https://api.github.com/repos/{REPO}/releases/latest"),
        "application/vnd.github+json",
    )?)
    .map_err(|e| e.to_string())?;
    let tag = release["tag_name"].as_str().unwrap_or_default();
    let current = app.package_info().version.to_string();
    match (parse_version(tag), parse_version(&current)) {
        (Some(latest), Some(running)) if latest > running => {}
        _ => return Ok(()), // up to date, newer than the release, or unparseable
    }
    // Guard against a restart loop if a release's exe reports another version.
    let marker = exe.with_extension("exe.tag");
    if fs::read_to_string(&marker).unwrap_or_default().trim() == tag {
        return Ok(());
    }
    let Some(url) = release["assets"]
        .as_array()
        .and_then(|assets| {
            assets
                .iter()
                .find(|a| a["name"].as_str() == Some(EXE_ASSET))
        })
        .and_then(|a| a["browser_download_url"].as_str())
    else {
        return Ok(());
    };

    let new = exe.with_extension("exe.new");
    download(url, &new)?;
    let bytes = fs::read(&new).map_err(|e| e.to_string())?;
    if bytes.len() < 1_000_000 || !bytes.starts_with(b"MZ") {
        let _ = fs::remove_file(&new);
        return Err("downloaded launcher is not a valid exe".into());
    }
    let old = exe.with_extension("exe.old");
    fs::rename(&exe, &old).map_err(|e| e.to_string())?;
    if let Err(e) = fs::rename(&new, &exe) {
        let _ = fs::rename(&old, &exe);
        return Err(e.to_string());
    }
    let _ = fs::write(&marker, tag);
    app.restart();
}

#[tauri::command(async)]
pub fn run_update(
    app: AppHandle,
    launcher: State<'_, Mutex<LauncherVariables>>,
) -> Result<UpdateReport, String> {
    let simba = launcher.lock().unwrap().simba.clone();
    let mut report = UpdateReport::default();
    let author = simba
        .parent()
        .map(|repo| repo.join(".git").exists())
        .unwrap_or(true);
    if author {
        return Ok(report);
    }
    // Swapping files (or restarting into a new launcher) under a running bot
    // could break it mid-run.
    if !crate::simba::find_orphan_scripts(&[])?.is_empty() {
        return Err("Stop the running scripts first".into());
    }
    report.checked = true;
    if let Err(e) = update_runtime(&simba, &mut report) {
        report.error = Some(e);
    }
    if let Err(e) = update_launcher(&app) {
        report.error.get_or_insert(e);
    }
    println!(
        "osrs-bot: update check - {} updated, {} removed, error: {:?}",
        report.updated, report.removed, report.error
    );
    Ok(report)
}
