use std::{
    fs::remove_dir_all,
    path::PathBuf,
    sync::{Arc, Mutex},
};

use serde_json::json;
use tauri::{ipc::Channel, Emitter, Manager, State};
use tauri_plugin_store::StoreExt;

use crate::{
    client::{bring_window_to_top, list_processes, WindowMatch},
    simba::{run_simba, run_simba_script},
    LauncherVariables,
};

// osrs-bot: the client of every script this launcher runs, and whether that
// script is on its way out (stopped or ended, its client not given back yet).
// No new script starts on such a client until it is given back, so that
// cleanup never touches the new script.
struct ScriptClient {
    id: u32,
    pid: u32,
    stopping: bool,
}

static SCRIPT_CLIENTS: Mutex<Vec<ScriptClient>> = Mutex::new(Vec::new());

fn mark_stopping(id: u32) {
    if let Some(script) = SCRIPT_CLIENTS.lock().unwrap().iter_mut().find(|s| s.id == id) {
        script.stopping = true;
    }
}

fn forget_script(id: u32) {
    SCRIPT_CLIENTS.lock().unwrap().retain(|s| s.id != id);
}

fn client_stopping(pid: u32) -> bool {
    SCRIPT_CLIENTS
        .lock()
        .unwrap()
        .iter()
        .any(|s| s.pid == pid && s.stopping)
}

// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
#[tauri::command]
pub fn get_dev_mode(launcher_vars: State<'_, Mutex<LauncherVariables>>) -> bool {
    let launcher_vars = launcher_vars.lock().unwrap();
    launcher_vars.devmode
}

#[tauri::command]
pub fn set_dev_mode(
    app: tauri::AppHandle,
    launcher: State<'_, Mutex<LauncherVariables>>,
    state: bool,
) {
    let mut launcher = launcher.lock().unwrap();
    launcher.devmode = state;

    let store = app
        .store("settings.json")
        .expect("Failed to retrieve settings.json store!");
    store.set("devmode", state);
}

#[tauri::command]
pub fn get_dev_updates(launcher: State<'_, Mutex<LauncherVariables>>) -> bool {
    let launcher_vars = launcher.lock().unwrap();
    launcher_vars.dev_updates
}

#[tauri::command]
pub fn set_dev_updates(
    app: tauri::AppHandle,
    launcher_vars: State<'_, Mutex<LauncherVariables>>,
    state: bool,
) {
    let mut launcher_vars = launcher_vars.lock().unwrap();
    launcher_vars.dev_updates = state;

    let store = app
        .store("settings.json")
        .expect("Failed to retrieve settings.json store!");
    store.set("dev_updates", state);
}

#[tauri::command]
pub fn get_executable_path(launcher: State<'_, Mutex<LauncherVariables>>, exe: String) -> String {
    let paths = launcher.lock().unwrap();
    match exe.as_str() {
        "simba" => paths.simba.to_str().unwrap().to_string(),
        "devsimba" => paths.devsimba.to_str().unwrap().to_string(),
        _ => paths.simba.to_str().unwrap().to_string(),
    }
}

#[tauri::command]
pub fn set_executable_path(
    app: tauri::AppHandle,
    launcher_vars: State<'_, Mutex<LauncherVariables>>,
    exe: String,
    path: String,
) {
    let mut paths = launcher_vars.lock().unwrap();
    match exe.as_str() {
        "simba" => paths.simba = PathBuf::from(path.clone()),
        "devsimba" => paths.devsimba = PathBuf::from(path.clone()),
        _ => {}
    }

    let store = app
        .store("settings.json")
        .expect("Failed to retrieve settings.json store!");
    // osrs-bot: merge into the existing paths object instead of replacing it,
    // so setting "devsimba" no longer erases a saved "simba" path (and vice
    // versa).
    let mut paths_value = store.get("paths").unwrap_or_else(|| json!({}));
    if !paths_value.is_object() {
        paths_value = json!({});
    }
    if let Some(map) = paths_value.as_object_mut() {
        map.insert(exe, json!(path));
    }
    store.set("paths", paths_value);
}

#[tauri::command]
pub fn delete_cache(
    launcher_vars: State<'_, Mutex<LauncherVariables>>,
    exe: String,
) -> Result<(), String> {
    delete_simba_dir(&launcher_vars, &exe, &["Data", "Cache"], "cache")
}

#[tauri::command]
pub fn delete_assets(
    launcher_vars: State<'_, Mutex<LauncherVariables>>,
    exe: String,
) -> Result<(), String> {
    delete_simba_dir(&launcher_vars, &exe, &["Data", "Assets"], "assets")
}

#[tauri::command]
pub fn delete_configs(
    launcher_vars: State<'_, Mutex<LauncherVariables>>,
    exe: String,
) -> Result<(), String> {
    delete_simba_dir(&launcher_vars, &exe, &["Configs"], "configs")
}

// osrs-bot: remove a Simba subfolder, returning a friendly error instead of
// panicking when it's locked (e.g. Simba still running).
fn delete_simba_dir(
    launcher_vars: &State<'_, Mutex<LauncherVariables>>,
    exe: &str,
    parts: &[&str],
    label: &str,
) -> Result<(), String> {
    let mut path = {
        let paths = launcher_vars.lock().unwrap();
        if exe == "devsimba" {
            paths.devsimba.clone()
        } else {
            paths.simba.clone()
        }
    };
    for p in parts {
        path = path.join(p);
    }
    if path.exists() {
        remove_dir_all(&path)
            .map_err(|e| format!("Failed to delete {label} (is Simba running?): {e}"))?;
        println!("Deleted folder: {:?}", path);
    }
    Ok(())
}

#[tauri::command]
pub async fn run_executable(
    launcher_vars: State<'_, Mutex<LauncherVariables>>,
    exe: String,
    args: Vec<String>,
) -> Result<String, String> {
    let path = {
        let paths = launcher_vars.lock().unwrap();
        match exe.as_str() {
            "simba" => paths.simba.clone(),
            "devsimba" => paths.devsimba.clone(),
            _ => paths.simba.clone(),
        }
    };

    if exe == "simba" || exe == "devsimba" {
        run_simba(path, args).await;
        Ok("Process started successfully".to_string())
    } else {
        Err("Unrecognized executable. Only \"simba\" or \"devsimba\" is allowed.".to_string())
    }
}

#[tauri::command]
pub async fn run_script(
    app: tauri::AppHandle,
    launcher: State<'_, Mutex<LauncherVariables>>,
    args: Vec<String>,
    channel: Channel<String>,
) -> Result<String, String> {
    let (simba_path, hwnd, pid) = {
        let guard = launcher.lock().unwrap();
        match &guard.client {
            Some(client) => (guard.simba.clone(), client.hwnd, client.pid),
            None => return Err("Client is null".to_string()),
        }
    };

    let id = channel.id();
    // osrs-bot: for the client cleanup once this script stops (not after the
    // cleanup script itself, when that one is run by hand).
    let cleanup_path = simba_path.clone();
    let client_pid = pid;
    let cleans_client = args
        .first()
        .map_or(true, |s| !s.ends_with(crate::simba::RELEASE_CLIENT_SCRIPT));

    // osrs-bot: a script stopped on this client a moment ago may still be
    // giving it back; starting now would run into that.
    if client_stopping(pid) {
        return Err(
            "The last script on this client is still stopping. Try again in a few seconds."
                .to_string(),
        );
    }

    let process = run_simba_script(simba_path, hwnd, pid, args, channel).await?;

    let shared_process = Arc::new(Mutex::new(Some(process)));

    SCRIPT_CLIENTS.lock().unwrap().push(ScriptClient {
        id,
        pid,
        stopping: false,
    });

    let guard = launcher.lock().unwrap();
    guard
        .scripts
        .lock()
        .unwrap()
        .insert(id, shared_process.clone());

    let app_clone = app.clone();

    std::thread::spawn(move || loop {
        let status = {
            let mut inner_guard = shared_process.lock().unwrap();
            if let Some(child) = inner_guard.as_mut() {
                child.try_wait()
            } else {
                return;
            }
        };

        match status {
            Ok(Some(exit_status)) => {
                println!("Process {} exited with status: {}", id, exit_status);

                // osrs-bot: whether it ended, crashed or got stopped, give its
                // client back before another script may start on it. Our
                // handle on the dead Simba goes first, so RemoteInput sees it
                // gone and lets the cleanup pair.
                mark_stopping(id);
                shared_process.lock().unwrap().take();
                if cleans_client {
                    crate::simba::release_client(&cleanup_path, client_pid);
                }
                forget_script(id);

                if let Some(launcher_state) = app_clone.try_state::<Mutex<LauncherVariables>>() {
                    let guard = launcher_state.lock().unwrap();
                    guard.scripts.lock().unwrap().remove(&id);
                }

                let _ = app_clone.emit("process-finished", id);
                break;
            }
            Ok(None) => {
                std::thread::sleep(std::time::Duration::from_millis(500));
            }
            Err(e) => {
                println!("Error checking process status: {}", e);
                forget_script(id);
                break;
            }
        }
    });

    Ok("Process started successfully".to_string())
}

#[tauri::command]
pub async fn kill_script(
    launcher: tauri::State<'_, Mutex<LauncherVariables>>,
    id: u32,
) -> Result<String, String> {
    let handle = {
        let launcher_guard = launcher.lock().unwrap();
        let scripts_guard = launcher_guard.scripts.lock().unwrap();
        scripts_guard.get(&id).cloned()
    };

    // osrs-bot: Stop on a script that is already stopping or gone (a second
    // click, or it just ended by itself) has nothing left to do; that's fine.
    let Some(shared_process) = handle else {
        return Ok(format!("Process {} already finished", id));
    };

    // osrs-bot: only kill here. The script's watcher in run_script sees it
    // exit, gives the client back and then reports it finished, so a Stop
    // gets the same cleanup as a script that ends by itself.
    if let Some(child) = shared_process.lock().unwrap().as_mut() {
        child.kill().map_err(|e| format!("Failed to kill: {}", e))?;
    } else {
        return Ok(format!("Process {} is already stopping", id));
    }
    mark_stopping(id);
    Ok(format!("Process {} killed", id))
}

#[derive(serde::Serialize)]
pub struct OrphanScript {
    pid: u32,
    script: String,
}

fn tracked_script_pids(launcher: &State<'_, Mutex<LauncherVariables>>) -> Vec<u32> {
    let guard = launcher.lock().unwrap();
    let scripts = guard.scripts.lock().unwrap();
    scripts
        .values()
        .filter_map(|p| p.lock().unwrap().as_ref().map(|c| c.id()))
        .collect()
}

// osrs-bot: scripts started by a previous launcher session keep running when
// the launcher restarts. List them so the Running tab can show them (without
// logs — the pipes died with the old launcher) and offer a kill switch.
#[tauri::command]
pub async fn list_orphan_scripts(
    launcher: State<'_, Mutex<LauncherVariables>>,
) -> Result<Vec<OrphanScript>, String> {
    let tracked = tracked_script_pids(&launcher);
    Ok(crate::simba::find_orphan_scripts(&tracked)?
        .into_iter()
        .map(|(pid, path)| OrphanScript {
            pid,
            script: std::path::Path::new(&path)
                .file_stem()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or(path),
        })
        .collect())
}

#[tauri::command]
pub async fn kill_orphan_script(pid: u32) -> Result<(), String> {
    crate::simba::kill_simba_pid(pid)
}

#[tauri::command]
pub async fn list_clients() -> Result<Vec<WindowMatch>, String> {
    list_processes()
}

#[tauri::command]
pub async fn set_client(
    launcher: State<'_, Mutex<LauncherVariables>>,
    client: Option<WindowMatch>,
) -> tauri::Result<()> {
    let mut launcher = launcher.lock().unwrap();
    launcher.client = client;
    Ok(())
}

#[tauri::command]
pub async fn show_client(launcher: State<'_, Mutex<LauncherVariables>>) -> Result<(), String> {
    let launcher = launcher.lock().unwrap();
    match &launcher.client {
        Some(client) => {
            let hwnd = client.hwnd;
            if bring_window_to_top(hwnd) {
                Ok(())
            } else {
                Err("Failed to bring window to front. The handle might be invalid.".to_string())
            }
        }
        None => Err("Client is null".to_string()),
    }
}

// ---------------------------------------------------------------------------
// osrs-bot: list scripts from the local Simba/Scripts folder (offline mode),
// returned in the exact shape the Svelte UI expects (see src/lib/types).
// ---------------------------------------------------------------------------
#[derive(serde::Serialize)]
pub struct LocalScriptProtected {
    username: String,
    avatar: String,
    revision: u32,
    updated_at: u64,
}

#[derive(serde::Serialize)]
pub struct LocalScriptMetadata {
    status: String,
    #[serde(rename = "type")]
    kind: String,
    stage: String,
}

#[derive(serde::Serialize)]
pub struct LocalScript {
    id: String,
    url: String,
    title: String,
    description: String,
    content: String,
    published: bool,
    protected: LocalScriptProtected,
    metadata: LocalScriptMetadata,
    access: bool,
}

fn extract_quoted(content: &str, key: &str) -> Option<String> {
    for line in content.lines() {
        if line.contains(key) {
            if let Some(start) = line.find('\'') {
                if let Some(end) = line[start + 1..].find('\'') {
                    return Some(line[start + 1..start + 1 + end].to_string());
                }
            }
        }
    }
    None
}

fn first_comment(content: &str) -> String {
    if let Some(start) = content.find("(*") {
        if let Some(end) = content[start + 2..].find("*)") {
            return content[start + 2..start + 2 + end]
                .trim()
                .chars()
                .take(4000)
                .collect();
        }
    }
    String::new()
}

// osrs-bot / Elixer: read/write the AI-chat config (Configs/elixer.ini). This
// is the same file the antiban handler reads at runtime; it holds the
// API key so it is gitignored. Simple single-section [AIChat] INI.
fn elixer_ini_path(launcher: &State<'_, Mutex<LauncherVariables>>) -> PathBuf {
    let simba = launcher.lock().unwrap().simba.clone();
    simba.join("Configs").join("elixer.ini")
}

#[tauri::command]
pub fn get_elixer_config(
    launcher: State<'_, Mutex<LauncherVariables>>,
) -> Result<serde_json::Value, String> {
    let text = std::fs::read_to_string(elixer_ini_path(&launcher)).unwrap_or_default();
    let mut enabled = false;
    let mut achievements = false;
    let mut api_key = String::new();
    let mut interval = 60i64;
    let mut prompt = String::new();
    for line in text.lines() {
        let line = line.trim();
        if let Some((k, v)) = line.split_once('=') {
            let v = v.trim().to_string();
            match k.trim().to_ascii_lowercase().as_str() {
                "enabled" => enabled = v.eq_ignore_ascii_case("true"),
                "achievements" => achievements = v.eq_ignore_ascii_case("true"),
                "apikey" => api_key = v,
                "intervalminutes" => interval = v.parse().unwrap_or(60),
                "prompt" => prompt = v,
                _ => {}
            }
        }
    }
    Ok(json!({
        "enabled": enabled,
        "achievements": achievements,
        "apiKey": api_key,
        "interval": interval,
        "prompt": prompt
    }))
}

#[tauri::command]
pub fn set_elixer_config(
    launcher: State<'_, Mutex<LauncherVariables>>,
    enabled: bool,
    achievements: bool,
    api_key: String,
    interval: i64,
    prompt: String,
) -> Result<(), String> {
    // Keep it single-line safe for Simba's ReadINI (values are read to EOL).
    let sanitize = |s: &str| s.replace(['\r', '\n'], " ");
    let contents = format!(
        "[AIChat]\nEnabled={}\nAchievements={}\nApiKey={}\nIntervalMinutes={}\nPrompt={}\n",
        enabled,
        achievements,
        sanitize(&api_key),
        interval.max(0),
        sanitize(&prompt)
    );
    let path = elixer_ini_path(&launcher);
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    std::fs::write(&path, contents).map_err(|e| e.to_string())
}

// osrs-bot: read/write flags in the shared, global script config. Scripts flip
// these via their GUI and the change sticks across every script, so exposing
// the important ones (remote input) in the launcher avoids one script silently
// breaking another.
fn shared_config_path(launcher: &State<'_, Mutex<LauncherVariables>>) -> PathBuf {
    let simba = launcher.lock().unwrap().simba.clone();
    simba.join("Configs").join("wasplib.json")
}

#[tauri::command]
pub fn get_shared_config(
    launcher: State<'_, Mutex<LauncherVariables>>,
) -> Result<serde_json::Value, String> {
    let path = shared_config_path(&launcher);
    match std::fs::read_to_string(&path) {
        Ok(text) => serde_json::from_str(&text).map_err(|e| e.to_string()),
        Err(_) => Ok(json!({})),
    }
}

// Set one field of the shared config. `value` is any JSON value
// (bool/number/string) so the frontend can match the existing types (some
// numbers are stored as strings, e.g. max_actions "0.00"). `section` "" writes
// a top-level key; otherwise it writes section.key, or section.sub.key when
// `sub` is set.
#[tauri::command]
pub fn set_shared_value(
    launcher: State<'_, Mutex<LauncherVariables>>,
    section: String,
    sub: Option<String>,
    key: String,
    value: serde_json::Value,
) -> Result<(), String> {
    let path = shared_config_path(&launcher);
    let mut cfg: serde_json::Value = std::fs::read_to_string(&path)
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_else(|| json!({}));
    if !cfg.is_object() {
        cfg = json!({});
    }
    let target = if section.is_empty() {
        &mut cfg
    } else {
        if !cfg[&section].is_object() {
            cfg[&section] = json!({});
        }
        match sub {
            Some(s) => {
                if !cfg[&section][&s].is_object() {
                    cfg[&section][&s] = json!({});
                }
                &mut cfg[&section][&s]
            }
            None => &mut cfg[&section],
        }
    };
    target[&key] = value;
    let text = serde_json::to_string_pretty(&cfg).map_err(|e| e.to_string())?;
    std::fs::write(&path, text).map_err(|e| e.to_string())
}

fn titleize(part: &str) -> String {
    part.split(|c| c == '-' || c == '_')
        .filter(|s| !s.is_empty())
        .map(|w| {
            let mut ch = w.chars();
            match ch.next() {
                Some(f) => f.to_uppercase().collect::<String>() + ch.as_str(),
                None => String::new(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn collect_scripts(dir: &std::path::Path, base: &std::path::Path, out: &mut Vec<LocalScript>) {
    let entries = match std::fs::read_dir(dir) {
        Ok(e) => e,
        Err(_) => return,
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            // osrs-bot: skip local-only folders like _audit (backup copies of
            // the same scripts) so the catalog doesn't show duplicates.
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if name.starts_with('_') || name.starts_with('.') {
                continue;
            }
            collect_scripts(&path, base, out);
        } else if path.extension().and_then(|e| e.to_str()) == Some("simba") {
            let stem = path
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("script")
                .to_string();
            let content = std::fs::read_to_string(&path).unwrap_or_default();
            let id = extract_quoted(&content, "SCRIPT_ID")
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| stem.clone());
            let revision = extract_quoted(&content, "SCRIPT_REVISION")
                .and_then(|s| s.parse::<u32>().ok())
                .unwrap_or(1);
            let (name_part, author) = match stem.rfind("-by-") {
                Some(i) => (stem[..i].to_string(), stem[i + 4..].replace(['-', '_'], " ")),
                None => (stem.clone(), String::from("local")),
            };
            let rel = path
                .strip_prefix(base)
                .unwrap_or(&path)
                .to_string_lossy()
                .replace('\\', "/");
            let author_display = if author.trim().is_empty() {
                "local".to_string()
            } else {
                author.clone()
            };
            let title_str = titleize(&name_part);
            // osrs-bot: most scripts carry their own documentation in the first
            // (*...*) comment block — show that instead of a generic notice.
            let header_doc = first_comment(&content);
            let doc_body = if header_doc.is_empty() {
                "_This script has no documentation block._".to_string()
            } else {
                // Render the raw header preformatted so ASCII layouts survive.
                format!("```text\n{}\n```", header_doc.replace("```", "'''"))
            };
            let doc = format!(
                "**Revision:** {rev}  \n**File:** `{file}`\n\n---\n\n{body}\n\nSelect your game client in the bar below, then press **Run** to launch it in Simba.",
                rev = revision,
                file = rel,
                body = doc_body
            );
            out.push(LocalScript {
                id,
                url: rel,
                title: title_str,
                description: format!("Local script — revision {}.", revision),
                content: doc,
                published: true,
                protected: LocalScriptProtected {
                    username: author_display.clone(),
                    avatar: String::new(),
                    revision,
                    updated_at: 0,
                },
                metadata: LocalScriptMetadata {
                    status: "official".into(),
                    kind: "free".into(),
                    stage: "stable".into(),
                },
                access: true,
            });
        }
    }
}

#[tauri::command]
pub fn list_local_scripts(
    launcher: State<'_, Mutex<LauncherVariables>>,
) -> Result<Vec<LocalScript>, String> {
    let simba = {
        let guard = launcher.lock().unwrap();
        guard.simba.clone()
    };
    let scripts_dir = simba.join("Scripts");
    let mut out = Vec::new();
    // Scripts live flat in Scripts/; collect_scripts skips _/.-prefixed dirs
    // (e.g. the local _audit backup).
    collect_scripts(&scripts_dir, &scripts_dir, &mut out);
    out.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    Ok(out)
}

// osrs-bot: the shared script catalog (names, skills, descriptions, images,
// works/broken verdicts, scripts disabled for other users) lives in
// runtime/script-library.json, so it ships with the repo and the release zip
// and every install shows the same catalog. Only the author's install - the
// runtime inside a git checkout - may write it; everyone else reads it.
fn script_library_paths(
    launcher: &State<'_, Mutex<LauncherVariables>>,
) -> (std::path::PathBuf, bool) {
    let simba = {
        let guard = launcher.lock().unwrap();
        guard.simba.clone()
    };
    let author = simba
        .parent()
        .map(|repo| repo.join(".git").exists())
        .unwrap_or(false);
    (simba.join("script-library.json"), author)
}

#[derive(serde::Serialize)]
pub struct ScriptLibraryFile {
    author: bool,
    content: String,
}

#[tauri::command]
pub fn read_script_library(
    launcher: State<'_, Mutex<LauncherVariables>>,
) -> Result<ScriptLibraryFile, String> {
    let (path, author) = script_library_paths(&launcher);
    let content = std::fs::read_to_string(&path).unwrap_or_default();
    Ok(ScriptLibraryFile { author, content })
}

#[tauri::command]
pub fn write_script_library(
    launcher: State<'_, Mutex<LauncherVariables>>,
    content: String,
) -> Result<(), String> {
    let (path, author) = script_library_paths(&launcher);
    if !author {
        return Err("Only the author install can edit the shared script library".into());
    }
    std::fs::write(&path, content).map_err(|e| e.to_string())
}

// osrs-bot: system-wide panic hotkey. Empty string = disabled (the default).
// Registered globally via the global-shortcut plugin, so it fires even while
// the launcher is unfocused — the whole point: with native input the bot owns
// the real mouse, so reaching the Stop button is a fight. The hotkey kills
// every Simba process that is running a script.
pub fn register_panic_hotkey(app: &tauri::AppHandle, shortcut: &str) -> Result<(), String> {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

    app.global_shortcut()
        .unregister_all()
        .map_err(|e| e.to_string())?;

    let shortcut = shortcut.trim();
    if shortcut.is_empty() {
        return Ok(());
    }

    app.global_shortcut()
        .on_shortcut(shortcut, |_app, _sc, event| {
            if event.state() == ShortcutState::Pressed {
                let killed = crate::simba::kill_all_running_scripts();
                println!(
                    "osrs-bot: panic hotkey pressed — killed {} running script(s)",
                    killed
                );
            }
        })
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_panic_hotkey(app: tauri::AppHandle) -> String {
    app.store("settings.json")
        .ok()
        .and_then(|s| s.get("panic_hotkey"))
        .and_then(|v| v.as_str().map(String::from))
        .unwrap_or_default()
}

#[tauri::command]
pub fn set_panic_hotkey(app: tauri::AppHandle, shortcut: String) -> Result<(), String> {
    register_panic_hotkey(&app, &shortcut)?;
    let store = app.store("settings.json").map_err(|e| e.to_string())?;
    store.set("panic_hotkey", serde_json::json!(shortcut.trim()));
    Ok(())
}
