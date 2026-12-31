// osrs-bot: updater for installs made from the release zip. Nothing touches
// the network at startup: the launcher checks in the background (silently, so
// it keeps working offline) whether something newer exists. New runtime files
// are then put in place on their own, but only while no script runs. A newer
// launcher only marks the Update button in the footer: swapping the exe means
// a restart, so that waits for a click, which refuses while scripts are
// running.
//
// Runtime files (scripts, libraries, script-library.json, ...) follow the
// `main` branch of the GitHub repo: the zip ships runtime/.elixer-manifest.json
// (the git blob hash of every tracked runtime file at the packaged commit), so
// an update only downloads the files whose hash changed and removes the ones
// that were deleted upstream. Files the repo doesn't track (credentials,
// configs, logs, caches) are never touched. The messages of the commits that
// touched the runtime double as the changelog shown on the button.
//
// The launcher exe itself follows the latest GitHub release. A new launcher is
// a new minor version (v2.4.0); the releases after it in that line (v2.4.1,
// v2.4.2, ...) are script updates that carry the same exe. When the latest
// release is a newer line than this build's, the new exe is swapped in next to
// the running one and the app restarts. runtime/VERSION holds the version of
// the scripts and libraries, the one number the launcher shows.
//
// From the Updates page an install can also take an older release: its
// launcher and its scripts and libraries, held there (updates bring the
// runtime to that release instead of to `main`, and leave the launcher) until
// it goes back to the latest.
//
// The author's install (runtime inside the git checkout) never self-updates.
// Downloads go through Windows' own curl.exe so the app needs no HTTP stack.
use std::{
    collections::{BTreeMap, HashSet},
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
const VERSION: &str = "VERSION";
const STAGING: &str = ".update-staging";
const EXE_ASSET: &str = "elixer-launcher.exe";
// Older launchers can't hold a version (they update the scripts by themselves),
// so a release from before this keeps the launcher and only its scripts go in.
const FIRST_VERSION: (u64, u64, u64) = (2, 2, 30);
// Older runtimes lack what this launcher relies on (giving the client back
// after a stop).
const FIRST_SCRIPTS: (u64, u64, u64) = (2, 2, 12);

// One update at a time: the silent one and a click share the staging folder
// and the manifest.
static UPDATING: Mutex<()> = Mutex::new(());

#[derive(Serialize, Deserialize, Default)]
struct Manifest {
    commit: String,
    // runtime-relative path -> git blob sha
    files: BTreeMap<String, String>,
    // held at a release: updates bring the runtime there instead of to `main`
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pin: Option<Pin>,
}

#[derive(Serialize, Deserialize, Clone)]
struct Pin {
    tag: String,
    commit: String,
}

#[derive(Serialize, Default)]
pub struct UpdateReport {
    checked: bool,
    // left alone because a script is running; the next try picks it up
    busy: bool,
    updated: usize,
    removed: usize,
    error: Option<String>,
    // the release the scripts are held at
    pinned: Option<String>,
}

#[derive(Serialize, Default)]
pub struct UpdateInfo {
    // runtime files that differ from `main` (changed, new or deleted)
    scripts: usize,
    // first lines of the commits behind those changes, newest first
    notes: Vec<String>,
    // tag of a newer launcher release
    launcher: Option<String>,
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

fn get_json(url: &str) -> Result<Value, String> {
    serde_json::from_str(&get(url, "application/vnd.github+json")?).map_err(|e| e.to_string())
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

fn is_author(simba: &Path) -> bool {
    simba
        .parent()
        .map(|repo| repo.join(".git").exists())
        .unwrap_or(true)
}

fn read_manifest(simba: &Path) -> Result<Manifest, String> {
    let text = fs::read_to_string(simba.join(MANIFEST))
        .map_err(|_| "no update manifest in this install".to_string())?;
    serde_json::from_str(&text).map_err(|e| e.to_string())
}

fn latest_commit() -> Result<String, String> {
    commit_of(BRANCH)
}

// The commit a branch or tag points at.
fn commit_of(git_ref: &str) -> Result<String, String> {
    let commit = get(
        &format!("https://api.github.com/repos/{REPO}/commits/{}", encode_path(git_ref)),
        "application/vnd.github.sha",
    )?
    .trim()
    .to_string();
    if commit.len() != 40 || !commit.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(format!("unexpected response for the commit of {git_ref}"));
    }
    Ok(commit)
}

// Where updates bring the runtime: the release it's held at, or `main`.
fn target_commit(manifest: &Manifest) -> Result<String, String> {
    match &manifest.pin {
        Some(pin) => Ok(pin.commit.clone()),
        None => latest_commit(),
    }
}

// runtime-relative path -> blob sha of every runtime file at `commit`.
fn runtime_files(commit: &str) -> Result<BTreeMap<String, String>, String> {
    let tree = get_json(&format!(
        "https://api.github.com/repos/{REPO}/git/trees/{commit}?recursive=1"
    ))?;
    if tree["truncated"].as_bool() == Some(true) {
        return Err("repository tree listing was truncated".into());
    }
    let mut files = BTreeMap::new();
    for entry in tree["tree"].as_array().ok_or("unexpected tree response")? {
        if entry["type"].as_str() != Some("blob") {
            continue;
        }
        let (Some(path), Some(sha)) = (entry["path"].as_str(), entry["sha"].as_str()) else {
            continue;
        };
        if let Some(rel) = path.strip_prefix("runtime/") {
            files.insert(rel.to_string(), sha.to_string());
        }
    }
    // Never act on an empty listing - that would delete the whole install.
    if files.is_empty() {
        return Err("repository tree has no runtime files".into());
    }
    Ok(files)
}

// (files to download, files to delete) to bring the install to `latest`.
fn diff(
    simba: &Path,
    manifest: &Manifest,
    latest: &BTreeMap<String, String>,
) -> (Vec<String>, Vec<String>) {
    let changed = latest
        .iter()
        .filter(|(rel, sha)| {
            manifest.files.get(*rel) != Some(*sha) || !simba.join(rel.as_str()).exists()
        })
        .map(|(rel, _)| rel.clone())
        .collect();
    let removed = manifest
        .files
        .keys()
        .filter(|rel| !latest.contains_key(*rel))
        .cloned()
        .collect();
    (changed, removed)
}

// First lines of the commits between `base` and `head` that touched the
// runtime, newest first. Only the changelog, so callers treat it as optional.
fn runtime_notes(base: &str, head: &str) -> Result<Vec<String>, String> {
    let range = get_json(&format!(
        "https://api.github.com/repos/{REPO}/compare/{base}...{head}"
    ))?;
    let runtime_commits = get_json(&format!(
        "https://api.github.com/repos/{REPO}/commits?sha={head}&path=runtime&per_page=100"
    ))?;
    let touched: HashSet<&str> = runtime_commits
        .as_array()
        .map(|list| list.iter().filter_map(|c| c["sha"].as_str()).collect())
        .unwrap_or_default();
    let notes = range["commits"]
        .as_array()
        .map(|list| {
            list.iter()
                .rev()
                .filter(|c| c["sha"].as_str().is_some_and(|sha| touched.contains(sha)))
                .filter_map(|c| c["commit"]["message"].as_str()?.lines().next())
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default();
    Ok(notes)
}

fn update_runtime(simba: &Path, report: &mut UpdateReport) -> Result<(), String> {
    let mut manifest = read_manifest(simba)?;
    report.pinned = manifest.pin.as_ref().map(|pin| pin.tag.clone());
    let commit = target_commit(&manifest)?;
    if commit == manifest.commit {
        return Ok(());
    }
    let latest = runtime_files(&commit)?;
    let (changed, removed) = diff(simba, &manifest, &latest);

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

    // A script may have started while this downloaded; swapping files under it
    // could break its run, so that waits for the next try.
    if scripts_running()? {
        let _ = fs::remove_dir_all(&staging);
        report.busy = true;
        return Ok(());
    }

    // A file that can't be replaced right now (in use) keeps its old manifest
    // entry, so the next update retries it.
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
    write_manifest(simba, &manifest)
}

fn parse_version(text: &str) -> Option<(u64, u64, u64)> {
    let mut parts = text.trim().trim_start_matches('v').split('.');
    let mut next = || parts.next()?.parse::<u64>().ok();
    Some((next()?, next()?, next()?))
}

// The launcher a version belongs to: script updates only change the patch.
fn launcher_line(text: &str) -> Option<(u64, u64)> {
    parse_version(text).map(|(major, minor, _)| (major, minor))
}

// (tag, exe download url) of the latest release, if it's newer than this build.
fn newer_release(app: &AppHandle) -> Result<Option<(String, String)>, String> {
    let release = get_json(&format!(
        "https://api.github.com/repos/{REPO}/releases/latest"
    ))?;
    let tag = release["tag_name"].as_str().unwrap_or_default().to_string();
    let current = app.package_info().version.to_string();
    match (launcher_line(&tag), launcher_line(&current)) {
        (Some(latest), Some(running)) if latest > running => {}
        _ => return Ok(None), // up to date, newer than the release, or unparseable
    }
    // Guard against a restart loop if a release's exe reports another version.
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    if fs::read_to_string(exe.with_extension("exe.tag"))
        .unwrap_or_default()
        .trim()
        == tag
    {
        return Ok(None);
    }
    Ok(exe_url(&release).map(|url| (tag, url)))
}

// Download url of a release's launcher exe.
fn exe_url(release: &Value) -> Option<String> {
    release["assets"]
        .as_array()
        .and_then(|assets| {
            assets
                .iter()
                .find(|a| a["name"].as_str() == Some(EXE_ASSET))
        })
        .and_then(|a| a["browser_download_url"].as_str())
        .map(str::to_string)
}

fn update_launcher(app: &AppHandle) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let _ = fs::remove_file(exe.with_extension("exe.old"));
    let Some((tag, url)) = newer_release(app)? else {
        return Ok(());
    };
    swap_launcher(app, &tag, &url)
}

// Puts the exe at `url` in place of this one and restarts into it.
fn swap_launcher(app: &AppHandle, tag: &str, url: &str) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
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
    let _ = fs::write(exe.with_extension("exe.tag"), tag);
    app.restart();
}

#[derive(Serialize)]
pub struct UpdateStatus {
    // the runtime is the git checkout: it follows git, not updates
    author: bool,
    // the commit the scripts and libraries are at ("" when unknown)
    commit: String,
    // the release they're held at
    pinned: Option<String>,
    // runtime/VERSION ("" when missing)
    version: String,
}

#[derive(Serialize)]
pub struct Release {
    tag: String,
    date: String,
    notes: String,
    // the commit it was made from (releases are made with an explicit target)
    commit: String,
}

// What this install runs, from its own files only (no network).
#[tauri::command]
pub fn update_status(launcher: State<'_, Mutex<LauncherVariables>>) -> UpdateStatus {
    let simba = launcher.lock().unwrap().simba.clone();
    let manifest = read_manifest(&simba).unwrap_or_default();
    UpdateStatus {
        author: is_author(&simba),
        commit: manifest.commit,
        pinned: manifest.pin.map(|pin| pin.tag),
        version: fs::read_to_string(simba.join(VERSION))
            .unwrap_or_default()
            .trim()
            .to_string(),
    }
}

// The releases, newest first, with their notes: only when the Updates page
// asks for them.
#[tauri::command(async)]
pub fn list_releases() -> Result<Vec<Release>, String> {
    let list = get_json(&format!(
        "https://api.github.com/repos/{REPO}/releases?per_page=30"
    ))?;
    let text = |r: &Value, key: &str| r[key].as_str().unwrap_or_default().to_string();
    Ok(list
        .as_array()
        .map(|all| {
            all.iter()
                .map(|r| Release {
                    tag: text(r, "tag_name"),
                    date: text(r, "published_at"),
                    notes: text(r, "body"),
                    commit: text(r, "target_commitish"),
                })
                .collect()
        })
        .unwrap_or_default())
}

// Read-only: what an update would bring, for the marker on the Update button.
#[tauri::command(async)]
pub fn check_update(
    app: AppHandle,
    launcher: State<'_, Mutex<LauncherVariables>>,
) -> Result<UpdateInfo, String> {
    let simba = launcher.lock().unwrap().simba.clone();
    let mut info = UpdateInfo::default();
    if is_author(&simba) {
        return Ok(info);
    }
    let manifest = read_manifest(&simba)?;
    let commit = target_commit(&manifest)?;
    if commit != manifest.commit {
        let (changed, removed) = diff(&simba, &manifest, &runtime_files(&commit)?);
        info.scripts = changed.len() + removed.len();
        if info.scripts > 0 {
            info.notes = runtime_notes(&manifest.commit, &commit).unwrap_or_default();
        }
    }
    // Held at a release: a newer launcher isn't for this install until it goes
    // back to the latest.
    if manifest.pin.is_none() {
        info.launcher = newer_release(&app).ok().flatten().map(|(tag, _)| tag);
    }
    Ok(info)
}

#[tauri::command(async)]
pub fn run_update(
    app: AppHandle,
    launcher: State<'_, Mutex<LauncherVariables>>,
) -> Result<UpdateReport, String> {
    let simba = launcher.lock().unwrap().simba.clone();
    let mut report = UpdateReport::default();
    if is_author(&simba) {
        return Ok(report);
    }
    let Ok(_updating) = UPDATING.try_lock() else {
        return Err("An update is already running".into());
    };
    // A client still being given back after a stop takes a few seconds; the
    // user already stopped everything, so wait for it instead of refusing.
    let since = std::time::Instant::now();
    while crate::simba::releases_running() && since.elapsed().as_secs() < 45 {
        std::thread::sleep(std::time::Duration::from_millis(200));
    }
    // Swapping files (or restarting into a new launcher) under a running bot
    // could break it mid-run.
    if scripts_running()? {
        return Err("Stop the running scripts first".into());
    }
    report.checked = true;
    if let Err(e) = update_runtime(&simba, &mut report) {
        report.error = Some(e);
    }
    if report.busy {
        return Err("Stop the running scripts first".into());
    }
    if report.pinned.is_none() {
        if let Err(e) = update_launcher(&app) {
            report.error.get_or_insert(e);
        }
    }
    println!(
        "osrs-bot: update - {} updated, {} removed, error: {:?}",
        report.updated, report.removed, report.error
    );
    Ok(report)
}

// Silent, from the background check: brings the runtime (scripts, libraries)
// up to date while no script runs. The launcher exe stays with the Update
// button, since swapping it means a restart.
#[tauri::command(async)]
pub fn update_scripts(
    launcher: State<'_, Mutex<LauncherVariables>>,
) -> Result<UpdateReport, String> {
    let simba = launcher.lock().unwrap().simba.clone();
    let mut report = UpdateReport::default();
    if is_author(&simba) {
        return Ok(report);
    }
    let Ok(_updating) = UPDATING.try_lock() else {
        report.busy = true;
        return Ok(report);
    };
    if scripts_running()? {
        report.busy = true;
        return Ok(report);
    }
    report.checked = true;
    if let Err(e) = update_runtime(&simba, &mut report) {
        report.error = Some(e);
    }
    println!(
        "osrs-bot: script update - {} updated, {} removed, busy: {}, error: {:?}",
        report.updated, report.removed, report.busy, report.error
    );
    Ok(report)
}

// A client being given back after a stop counts too: that run has Simba and
// RemoteInput open.
fn scripts_running() -> Result<bool, String> {
    Ok(crate::simba::releases_running() || !crate::simba::find_orphan_scripts(&[])?.is_empty())
}

fn write_manifest(simba: &Path, manifest: &Manifest) -> Result<(), String> {
    let text = serde_json::to_string_pretty(manifest).map_err(|e| e.to_string())?;
    fs::write(simba.join(MANIFEST), text).map_err(|e| e.to_string())
}

// Puts the launcher and the scripts and libraries of release `tag` in place
// and holds them there (a release from before FIRST_VERSION: only its scripts);
// without a tag, back to the latest of both. A launcher that differs restarts
// the app into it, so then this doesn't return.
#[tauri::command(async)]
pub fn set_version(
    app: AppHandle,
    launcher: State<'_, Mutex<LauncherVariables>>,
    tag: Option<String>,
) -> Result<UpdateReport, String> {
    let simba = launcher.lock().unwrap().simba.clone();
    if is_author(&simba) {
        return Err("This is the development copy: it follows git".into());
    }
    if let Some(tag) = &tag {
        if !parse_version(tag).is_some_and(|v| v >= FIRST_SCRIPTS) {
            return Err(format!("{tag} can't be picked"));
        }
    }
    let Ok(_updating) = UPDATING.try_lock() else {
        return Err("An update is already running".into());
    };
    if scripts_running()? {
        return Err("Stop the running scripts first".into());
    }
    // Where the launcher goes: that release's exe, or the latest if newer.
    let swap = match &tag {
        Some(tag)
            if parse_version(tag).is_some_and(|v| v >= FIRST_VERSION)
                && launcher_line(tag) != launcher_line(&app.package_info().version.to_string()) =>
        {
            let release = get_json(&format!(
                "https://api.github.com/repos/{REPO}/releases/tags/{}",
                encode_path(tag)
            ))?;
            Some((tag.clone(), exe_url(&release).ok_or("that release has no launcher")?))
        }
        Some(_) => None,
        None => newer_release(&app)?,
    };
    let pin = match tag {
        Some(tag) => Some(Pin { commit: commit_of(&tag)?, tag }),
        None => None,
    };

    let mut manifest = read_manifest(&simba)?;
    let before = manifest.pin.take();
    manifest.pin = pin;
    write_manifest(&simba, &manifest)?;
    let mut report = UpdateReport { checked: true, ..Default::default() };
    if let Err(e) = update_runtime(&simba, &mut report) {
        // Nothing was swapped yet: stay where it was.
        if let Ok(mut manifest) = read_manifest(&simba) {
            manifest.pin = before;
            let _ = write_manifest(&simba, &manifest);
        }
        return Err(e);
    }
    if report.busy {
        return Err("Stop the running scripts first".into());
    }
    println!(
        "osrs-bot: version set to {:?} - {} updated, {} removed",
        report.pinned, report.updated, report.removed
    );
    if let Some((tag, url)) = swap {
        swap_launcher(&app, &tag, &url)?;
    }
    Ok(report)
}
