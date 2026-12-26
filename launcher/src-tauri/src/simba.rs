use std::{
    fs::{create_dir_all, File},
    io::{self, BufRead, BufReader},
    path::{Path, PathBuf},
    process::Stdio,
    thread,
    time::{Duration, Instant},
};
#[cfg(windows)]
use std::os::windows::process::CommandExt;

use tauri::{ipc::Channel, Error};

// osrs-bot: suppress the console window Windows would otherwise pop up for
// each spawned child (the mklink junction calls and Simba itself).
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[cfg(windows)]
fn no_window(cmd: &mut std::process::Command) {
    cmd.creation_flags(CREATE_NO_WINDOW);
}
#[cfg(not(windows))]
fn no_window(_cmd: &mut std::process::Command) {}

pub fn read_plugins_version(path: &Path) -> Result<String, Error> {
    let file = match File::open(path) {
        Ok(f) => f,
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            return Ok("Not installed".to_string());
        }
        Err(e) => return Err(e.into()),
    };
    let reader = BufReader::new(file);

    let mut year = None;
    let mut month = None;
    let mut day = None;
    let mut hash = None;

    for line in reader.lines() {
        let line = line?;
        let line = line.trim();

        // osrs-bot: parse leniently — a malformed version.simba must not crash
        // the settings page. Unparseable numbers/missing fields -> "unknown".
        let parse_field = |val: &str| val.trim_end_matches(';').trim().parse::<u32>().ok();
        if line.starts_with("WL_PLUGINS_VERSION_YEAR") {
            if let Some(val) = line.split('=').nth(1) {
                year = parse_field(val);
            }
        } else if line.starts_with("WL_PLUGINS_VERSION_MONTH") {
            if let Some(val) = line.split('=').nth(1) {
                month = parse_field(val);
            }
        } else if line.starts_with("WL_PLUGINS_VERSION_DAY") {
            if let Some(val) = line.split('=').nth(1) {
                day = parse_field(val);
            }
        } else if line.starts_with("WL_PLUGINS_VERSION_COMMIT_HASH") {
            if let Some(val) = line.split('=').nth(1) {
                let val = val.trim_end_matches(';').trim();
                hash = Some(val.trim_matches('\'').to_string());
            }
        }
    }

    match (year, month, day, hash) {
        (Some(y), Some(m), Some(d), Some(h)) => Ok(format!("{}.{:02}.{:02}-{}", y, m, d, h)),
        _ => Ok("unknown".to_string()),
    }
}

pub fn ensure_simba_directories(path: &PathBuf) -> std::io::Result<()> {
    create_dir_all(path)?;

    let dirs = [
        "Configs",
        "Data",
        "Includes",
        "Plugins",
        "Screenshots",
        "Scripts",
    ];

    for dir in &dirs {
        create_dir_all(&path.join(dir))?;
    }

    Ok(())
}

pub async fn run_simba(path: PathBuf, args: Vec<String>) {
    println!("Attempt to run Simba from: {:?}", path);

    if args.len() != 6 {
        println!("run_simba: expected 6 arguments, got {}; not launching.", args.len());
        return;
    }

    // osrs-bot offline: use a local Simba build; never download Simba or
    // WaspLib (the old download path did remove_dir_all(Includes/WaspLib) then
    // re-download, which offline wiped WaspLib).
    let exe_path = {
        let explicit = path.join(format!("Simba-{}.exe", args[1]));
        if explicit.exists() {
            explicit
        } else {
            match find_local_simba(&path) {
                Some(p) => p,
                None => {
                    println!("No local Simba-*.exe found in {:?}; not launching.", path);
                    return;
                }
            }
        }
    };

    let script_file = path.join("Scripts").join(&args[0]);

    let mut cmd = std::process::Command::new(exe_path);
    cmd.arg("--open")
        .arg(script_file)
        .env("SCRIPT_ID", &args[3])
        .env("SCRIPT_REVISION", &args[4])
        .env("WASP_REFRESH_TOKEN", &args[5]);

    if args[1] != "latest" {
        cmd.env("SCRIPT_SIMBA_VERSION", &args[1]);
    }

    if (args[2] != "latest") && (args[2] != "none") {
        cmd.env("SCRIPT_WASPLIB_VERSION", &args[2]);
    }

    no_window(&mut cmd);
    let _ = cmd.spawn().map_err(|err| err.to_string());
}

// osrs-bot: find any existing Simba-*.exe in the Simba folder (newest first)
// so we can run offline without downloading a specific build.
fn find_local_simba(dir: &Path) -> Option<PathBuf> {
    let mut candidates: Vec<(std::time::SystemTime, PathBuf)> = std::fs::read_dir(dir)
        .ok()?
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .map(|n| n.starts_with("Simba") && n.ends_with(".exe"))
                .unwrap_or(false)
        })
        .filter_map(|p| {
            let m = std::fs::metadata(&p).ok()?.modified().ok()?;
            Some((m, p))
        })
        .collect();
    candidates.sort_by(|a, b| b.0.cmp(&a.0));
    candidates.into_iter().next().map(|(_, p)| p)
}

// osrs-bot: Simba processes running a script (--run) that this launcher
// instance doesn't track — survivors of a previous launcher session. Returns
// (pid, absolute script path). Command lines come from WMI because Toolhelp
// snapshots don't carry them; editors (--open) and compile checks are skipped.
pub fn find_orphan_scripts(tracked: &[u32]) -> Result<Vec<(u32, String)>, String> {
    let mut cmd = std::process::Command::new("powershell");
    cmd.arg("-NoProfile").arg("-Command").arg(
        "Get-CimInstance Win32_Process -Filter \"Name LIKE 'Simba%.exe'\" | \
         ForEach-Object { \"$($_.ProcessId)`t$($_.CommandLine)\" }",
    );
    no_window(&mut cmd);
    let out = cmd.output().map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&out.stdout);

    let mut result = Vec::new();
    for line in text.lines() {
        let Some((pid, cmdline)) = line.split_once('\t') else {
            continue;
        };
        let Ok(pid) = pid.trim().parse::<u32>() else {
            continue;
        };
        if tracked.contains(&pid) {
            continue;
        }
        let Some(rest) = cmdline.split(" --run ").nth(1) else {
            continue;
        };
        let script = rest.trim().trim_matches('"');
        // osrs-bot: the launcher's own short client cleanup, not a user's script.
        if script.ends_with(RELEASE_CLIENT_SCRIPT) {
            continue;
        }
        result.push((pid, script.to_string()));
    }
    Ok(result)
}

// osrs-bot: the panic hotkey's action — kill every Simba process that is
// running a script (tracked and orphaned alike; an empty tracked list makes
// find_orphan_scripts return them all). Returns how many were killed.
pub fn kill_all_running_scripts() -> usize {
    let mut killed = 0;
    if let Ok(list) = find_orphan_scripts(&[]) {
        for (pid, script) in list {
            match kill_simba_pid(pid) {
                Ok(()) => {
                    println!("osrs-bot: panic-killed PID {} ({})", pid, script);
                    killed += 1;
                }
                Err(e) => println!("osrs-bot: failed to kill PID {}: {}", pid, e),
            }
        }
    }
    killed
}

pub const RELEASE_CLIENT_SCRIPT: &str = "release-client.simba";

// osrs-bot: a script that stops can leave its client half taken: keys or mouse
// buttons still held (shift, the camera arrows), the bot's mouse drawn as a red
// dot, and the player's own mouse and keyboard switched off. A killed script
// never runs its own cleanup, so run Scripts/release-client.simba on that
// client after every script. Bounded, so a stuck run can't hold up the stop.
pub fn release_client(path: &Path, client_pid: u32) {
    let script = path.join("Scripts").join(RELEASE_CLIENT_SCRIPT);
    if client_pid == 0 || !script.exists() {
        return;
    }
    let Some(exe) = find_local_simba(path) else {
        return;
    };

    let mut cmd = std::process::Command::new(exe);
    cmd.current_dir(path)
        .arg("--run")
        .arg(&script)
        .env("TARGET_PID", client_pid.to_string())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    no_window(&mut cmd);

    let mut child = match cmd.spawn() {
        Ok(child) => child,
        Err(e) => {
            println!("osrs-bot: release-client failed to start: {}", e);
            return;
        }
    };

    let deadline = Instant::now() + Duration::from_secs(20);
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(100)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                println!("osrs-bot: release-client gave up on client {}", client_pid);
                return;
            }
        }
    }

    if let Some(mut out) = child.stdout.take() {
        let mut text = String::new();
        let _ = io::Read::read_to_string(&mut out, &mut text);
        for line in text.lines() {
            println!("[RELEASE] {}", line);
        }
    }
}

pub fn kill_simba_pid(pid: u32) -> Result<(), String> {
    // The image-name filter makes this a no-op if the PID got reused by an
    // unrelated process between listing and killing.
    let mut cmd = std::process::Command::new("taskkill");
    cmd.arg("/PID")
        .arg(pid.to_string())
        .arg("/FI")
        .arg("IMAGENAME eq Simba*")
        .arg("/F");
    no_window(&mut cmd);
    let out = cmd.output().map_err(|e| e.to_string())?;
    if out.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

pub async fn run_simba_script(
    path: PathBuf,
    target: isize,
    pid: u32,
    args: Vec<String>,
    channel: Channel<String>,
) -> Result<std::process::Child, String> {
    println!("Attempt to run Simba from: {:?}", path);

    if args.len() != 6 {
        return Err(format!("Expected 6 arguments, but got {}", args.len()));
    }

    // osrs-bot offline: use an existing local Simba build; never download
    // Simba or WaspLib from the server (WaspLib already lives in Includes/).
    let exe_path = {
        let explicit = path.join(format!("Simba-{}.exe", args[1]));
        if explicit.exists() {
            explicit
        } else {
            find_local_simba(&path)
                .ok_or_else(|| format!("No Simba-*.exe found in {:?}. Cannot run offline.", path))?
        }
    };

    let script_file: String = path
        .join("Scripts")
        .join(args[0].clone())
        .to_string_lossy()
        .to_string();

    // osrs-bot: WaspLib and SRL-T are plain folders under Includes/ now (the v1
    // generation was retired, so there's nothing to switch between at launch).

    let trgt = format!("--target={}", target);
    let mut cmd = std::process::Command::new(exe_path);
    cmd.current_dir(&path); // osrs-bot: scripts load "Resources\..." relative to CWD, so run from the Simba dir

    cmd.arg(trgt)
        .arg("--keep-formatting")
        .arg("--run")
        .arg(script_file)
        // osrs-bot: hand the chosen client's PID to RemoteInput so it pairs THAT
        // client instead of auto-selecting the first one (fixes wrong-client +
        // the "auto select client?" popup when multiple clients are open).
        .env("TARGET_PID", pid.to_string())
        .env("SCRIPT_ID", &args[3])
        .env("SCRIPT_REVISION", &args[4])
        .env("WASP_REFRESH_TOKEN", &args[5]);

    if args[1] != "latest" {
        cmd.env("SCRIPT_SIMBA_VERSION", &args[1]);
    }

    if (args[2] != "latest") && (args[2] != "none") {
        cmd.env("SCRIPT_WASPLIB_VERSION", &args[2]);
    }

    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
    no_window(&mut cmd);

    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    println!("Sending messages to channel: {}", channel.id());

    let stdout = child.stdout.take().ok_or("Failed to capture stdout")?;
    let stderr = child.stderr.take().ok_or("Failed to capture stderr")?;

    // osrs-bot: persist every console line to runtime/Logs/<script>.log so
    // runs can be analyzed per script afterwards (timings, attention modes,
    // stop reasons). The previous run is kept as <script>.prev.log.
    let log_file = {
        let log_dir = path.join("Logs");
        let _ = create_dir_all(&log_dir);
        let stem = std::path::Path::new(&args[0])
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("script")
            .to_string();
        let log_path = log_dir.join(format!("{}.log", stem));
        let prev_path = log_dir.join(format!("{}.prev.log", stem));
        let _ = std::fs::rename(&log_path, &prev_path);
        std::fs::File::create(&log_path)
            .ok()
            .map(|f| std::sync::Arc::new(std::sync::Mutex::new(f)))
    };

    // Read lines as raw bytes and decode lossily: Simba re-encodes non-ASCII
    // characters through the console codepage, producing bytes that are not
    // valid UTF-8. `.lines().flatten()` silently DROPPED those lines entirely,
    // which made every log line containing e.g. an em-dash vanish without a
    // trace.
    let process_stdout = channel.clone();
    let stdout_log = log_file.clone();
    thread::spawn(move || {
        use std::io::Write;
        let mut reader = BufReader::new(stdout);
        let mut buf: Vec<u8> = Vec::new();
        loop {
            buf.clear();
            match reader.read_until(b'\n', &mut buf) {
                Ok(0) | Err(_) => break,
                Ok(_) => {
                    let line = String::from_utf8_lossy(&buf)
                        .trim_end_matches(['\r', '\n'])
                        .to_string();
                    println!("[SIMBA] {}", line); // osrs-bot: echo to launcher stdout for debugging
                    if let Some(log) = &stdout_log {
                        if let Ok(mut f) = log.lock() {
                            let _ = writeln!(f, "{}", line);
                        }
                    }
                    let _ = process_stdout.send(line);
                }
            }
        }
    });

    let stderr_log = log_file;
    thread::spawn(move || {
        use std::io::Write;
        let mut reader = BufReader::new(stderr);
        let mut buf: Vec<u8> = Vec::new();
        loop {
            buf.clear();
            match reader.read_until(b'\n', &mut buf) {
                Ok(0) | Err(_) => break,
                Ok(_) => {
                    let line = String::from_utf8_lossy(&buf)
                        .trim_end_matches(['\r', '\n'])
                        .to_string();
                    println!("[SIMBA-ERR] {}", line); // osrs-bot: echo to launcher stdout for debugging
                    if let Some(log) = &stderr_log {
                        if let Ok(mut f) = log.lock() {
                            let _ = writeln!(f, "ERROR: {}", line);
                        }
                    }
                    let _ = channel.send(format!("ERROR: {}", line));
                }
            }
        }
    });

    Ok(child)
}
