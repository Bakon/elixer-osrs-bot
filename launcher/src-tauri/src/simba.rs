use std::{
    fs::{create_dir_all, File},
    io::{BufRead, BufReader},
    path::{Path, PathBuf},
    process::Stdio,
    sync::{
        atomic::{AtomicBool, AtomicU32, Ordering},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};
#[cfg(windows)]
use std::os::windows::process::CommandExt;

use tauri::ipc::Channel;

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

    // osrs-bot offline: use a local Simba build; never download Simba or the
    // libraries.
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
        .env("SCRIPT_REVISION", &args[4]);

    if args[1] != "latest" {
        cmd.env("SCRIPT_SIMBA_VERSION", &args[1]);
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
        // The crash recorder a script starts next to itself.
        if script.contains(RECORDER_SCRIPT) {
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
const RECORDER_SCRIPT: &str = "subprocess.simba";

// osrs-bot: a script counts as stopped as soon as its Simba is gone; giving
// its client back runs on behind that. Meanwhile a file marks the client busy,
// and a script starting on it waits for the file to go before it takes the
// client (SRL-T TRemoteInput.WaitForClientRelease), so the two never work one
// client at the same time.
pub fn release_marker(client_pid: u32) -> PathBuf {
    std::env::temp_dir().join(format!("elixer-release-{}", client_pid))
}

// The Pause button: while this file exists, the script waits between two steps
// (SRL-T TAntiban.WaitWhilePaused). One per run, named after its channel.
pub fn pause_marker(channel_id: u32) -> PathBuf {
    std::env::temp_dir().join(format!("elixer-pause-{}", channel_id))
}

// The client of every release going on, once per release.
static RELEASING: Mutex<Vec<u32>> = Mutex::new(Vec::new());

// Keeps the client marked busy until dropped, also when the release panics.
pub struct ClientRelease(u32);

impl Drop for ClientRelease {
    fn drop(&mut self) {
        end_release(self.0);
    }
}

pub fn begin_release(client_pid: u32) -> ClientRelease {
    let mut releasing = RELEASING.lock().unwrap();
    releasing.push(client_pid);
    let _ = std::fs::write(release_marker(client_pid), b"");
    ClientRelease(client_pid)
}

fn end_release(client_pid: u32) {
    let mut releasing = RELEASING.lock().unwrap();
    if let Some(i) = releasing.iter().position(|p| *p == client_pid) {
        releasing.remove(i);
    }
    if !releasing.contains(&client_pid) {
        let _ = std::fs::remove_file(release_marker(client_pid));
    }
}

// One release at a time per client: two at once garble each other's input.
static CLIENT_TURNS: Mutex<Vec<(u32, Arc<Mutex<()>>)>> = Mutex::new(Vec::new());

fn client_turn(client_pid: u32) -> Arc<Mutex<()>> {
    let mut turns = CLIENT_TURNS.lock().unwrap();
    if let Some((_, turn)) = turns.iter().find(|(pid, _)| *pid == client_pid) {
        return turn.clone();
    }
    let turn = Arc::new(Mutex::new(()));
    turns.push((client_pid, turn.clone()));
    turn
}

pub fn releases_running() -> bool {
    !RELEASING.lock().unwrap().is_empty()
}

// A launcher that closed during a release leaves its marker behind, and one
// that closed while scripts ran leaves their output files. Simba keeps writing
// into a deleted output file without trouble.
pub fn clear_release_markers() {
    let Ok(entries) = std::fs::read_dir(std::env::temp_dir()) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with("elixer-release-")
            || name.starts_with("elixer-pause-")
            || name.starts_with(OUTPUT_PREFIX)
        {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

// osrs-bot: Simba writes its output into a file, never into a pipe to the
// launcher. A pipe breaks when the launcher closes while a script runs, and
// Simba then stops on a "Disk Full" error at its next log line. A file keeps
// working whatever the launcher does; the launcher reads along.
const OUTPUT_PREFIX: &str = "elixer-output-";
static OUTPUT_COUNT: AtomicU32 = AtomicU32::new(0);

// osrs-bot: the antiban's line with the character name (hex) for the stats page.
const ACCOUNT_MARKER: &str = "##elixer-stat account ";
// The XP bar's count, each time it goes up: too frequent for the log file.
const XP_MARKER: &str = "##elixer-stat xp ";

fn output_file(kind: &str) -> PathBuf {
    let n = OUTPUT_COUNT.fetch_add(1, Ordering::SeqCst);
    std::env::temp_dir().join(format!("{}{}-{}-{}.log", OUTPUT_PREFIX, std::process::id(), n, kind))
}

fn decode_line(buf: &[u8]) -> String {
    String::from_utf8_lossy(buf)
        .trim_end_matches(['\r', '\n'])
        .to_string()
}

// Reads a file Simba writes to, line by line as it grows, until `done` is set
// (Simba has exited) and everything in it is read.
fn follow_output(
    path: PathBuf,
    done: Arc<AtomicBool>,
    mut on_line: impl FnMut(String) + Send + 'static,
) -> thread::JoinHandle<()> {
    thread::spawn(move || {
        let Ok(file) = File::open(&path) else {
            return;
        };
        let mut reader = BufReader::new(file);
        let mut buf: Vec<u8> = Vec::new();
        let mut last_pass = false;
        loop {
            let read = reader.read_until(b'\n', &mut buf).unwrap_or(0);
            if buf.ends_with(b"\n") {
                on_line(decode_line(&buf));
                buf.clear();
                continue;
            }
            if read > 0 {
                continue;
            }
            // At the end of what's written so far (maybe half a line).
            if last_pass {
                if !buf.is_empty() {
                    on_line(decode_line(&buf));
                }
                break;
            }
            // Once Simba is gone, one more pass reads what it wrote last.
            last_pass = done.load(Ordering::SeqCst);
            if !last_pass {
                thread::sleep(Duration::from_millis(50));
            }
        }
    })
}

// The readers of a running script's output. Dropping it, once Simba has
// exited, reads the last lines and removes the files.
pub struct ScriptOutput {
    done: Arc<AtomicBool>,
    readers: Vec<thread::JoinHandle<()>>,
    files: Vec<PathBuf>,
}

impl Drop for ScriptOutput {
    fn drop(&mut self) {
        self.done.store(true, Ordering::SeqCst);
        for reader in self.readers.drain(..) {
            let _ = reader.join();
        }
        for file in &self.files {
            let _ = std::fs::remove_file(file);
        }
    }
}

// osrs-bot: a script that stops can leave its client half taken: keys or mouse
// buttons still held (shift, the camera arrows), the bot's mouse drawn as a red
// dot, and the player's own mouse and keyboard switched off. A killed script
// never runs its own cleanup, so run Scripts/release-client.simba on that
// client after every script. Bounded, so a stuck run can't keep the client
// busy for long.
pub fn release_client(path: &Path, client_pid: u32) {
    let script = path.join("Scripts").join(RELEASE_CLIENT_SCRIPT);
    if client_pid == 0 || !script.exists() {
        return;
    }
    let Some(exe) = find_local_simba(path) else {
        return;
    };

    let turn = client_turn(client_pid);
    let _turn = turn.lock().unwrap_or_else(|e| e.into_inner());

    let out_path = output_file("release");
    let Ok(out) = File::create(&out_path) else {
        return;
    };

    let mut cmd = std::process::Command::new(exe);
    cmd.current_dir(path)
        .arg("--run")
        .arg(&script)
        .env("TARGET_PID", client_pid.to_string())
        .env_remove("CLIENT_RELEASE_FILE")
        .stdout(Stdio::from(out))
        .stderr(Stdio::null());
    no_window(&mut cmd);

    let mut child = match cmd.spawn() {
        Ok(child) => child,
        Err(e) => {
            println!("osrs-bot: release-client failed to start: {}", e);
            let _ = std::fs::remove_file(&out_path);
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
                let _ = std::fs::remove_file(&out_path);
                return;
            }
        }
    }

    if let Ok(bytes) = std::fs::read(&out_path) {
        for line in String::from_utf8_lossy(&bytes).lines() {
            println!("[RELEASE] {}", line);
        }
    }
    let _ = std::fs::remove_file(&out_path);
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
) -> Result<(std::process::Child, ScriptOutput), String> {
    println!("Attempt to run Simba from: {:?}", path);

    if args.len() != 6 {
        return Err(format!("Expected 6 arguments, but got {}", args.len()));
    }

    // osrs-bot offline: use an existing local Simba build; never download
    // Simba or the libraries (they already live in Includes/).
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
        .env("CLIENT_RELEASE_FILE", release_marker(pid))
        .env("PAUSE_FILE", pause_marker(channel.id()))
        .env("SCRIPT_ID", &args[3])
        .env("SCRIPT_REVISION", &args[4])
        // A script that ends itself leaves Simba waiting for Enter on its
        // hidden console; with no input it closes right away instead.
        .stdin(Stdio::null());

    if args[1] != "latest" {
        cmd.env("SCRIPT_SIMBA_VERSION", &args[1]);
    }

    let out_path = output_file("out");
    let err_path = output_file("err");
    let out = File::create(&out_path).map_err(|e| e.to_string())?;
    let err = File::create(&err_path).map_err(|e| e.to_string())?;
    cmd.stdout(Stdio::from(out)).stderr(Stdio::from(err));
    no_window(&mut cmd);

    let child = match cmd.spawn() {
        Ok(child) => child,
        Err(e) => {
            let _ = std::fs::remove_file(&out_path);
            let _ = std::fs::remove_file(&err_path);
            return Err(e.to_string());
        }
    };
    println!("Sending messages to channel: {}", channel.id());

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
        File::create(&log_path)
            .ok()
            .map(|f| std::sync::Arc::new(std::sync::Mutex::new(f)))
    };

    // Lines are decoded lossily: Simba re-encodes non-ASCII characters through
    // the console codepage, producing bytes that are not valid UTF-8.
    let done = Arc::new(AtomicBool::new(false));
    let process_stdout = channel.clone();
    let stdout_log = log_file.clone();
    let stdout_reader = follow_output(out_path.clone(), done.clone(), move |line| {
        use std::io::Write;
        // osrs-bot: the character name and XP count are for the stats page
        // only, so their lines stay out of the log file and the debug echo.
        if !line.contains(ACCOUNT_MARKER) && !line.contains(XP_MARKER) {
            println!("[SIMBA] {}", line); // osrs-bot: echo to launcher stdout for debugging
            if let Some(log) = &stdout_log {
                if let Ok(mut f) = log.lock() {
                    let _ = writeln!(f, "{}", line);
                }
            }
        }
        let _ = process_stdout.send(line);
    });

    let stderr_log = log_file;
    let stderr_reader = follow_output(err_path.clone(), done.clone(), move |line| {
        use std::io::Write;
        println!("[SIMBA-ERR] {}", line); // osrs-bot: echo to launcher stdout for debugging
        if let Some(log) = &stderr_log {
            if let Ok(mut f) = log.lock() {
                let _ = writeln!(f, "ERROR: {}", line);
            }
        }
        let _ = channel.send(format!("ERROR: {}", line));
    });

    let output = ScriptOutput {
        done,
        readers: vec![stdout_reader, stderr_reader],
        files: vec![out_path, err_path],
    };
    Ok((child, output))
}
