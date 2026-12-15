//! Sprachinseln – Desktop-Backend.
//!
//! Aufgaben des Rust-Teils:
//! * Lerndaten als JSON im App-Datenordner speichern
//! * Audiodateien ablegen und an das Frontend ausliefern
//! * Die lokal installierten KI-CLIs (Claude Code / Codex) aufrufen, damit
//!   ein bestehendes Claude- bzw. ChatGPT-Abo genutzt werden kann
//! * Unter macOS Audiodateien mit den Systemstimmen (`say`) erzeugen

mod stt;

use base64::Engine;
use serde::Serialize;
use std::fs;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};
use tauri::{ipc::Response, AppHandle, Manager};

type CmdResult<T> = Result<T, String>;

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn data_dir(app: &AppHandle) -> CmdResult<PathBuf> {
    let dir = app.path().app_data_dir().map_err(err)?;
    fs::create_dir_all(&dir).map_err(err)?;
    Ok(dir)
}

fn audio_dir(app: &AppHandle) -> CmdResult<PathBuf> {
    let dir = data_dir(app)?.join("audio");
    fs::create_dir_all(&dir).map_err(err)?;
    Ok(dir)
}

/// Audiodateinamen dürfen nur harmlose Zeichen enthalten (kein Pfad-Ausbruch).
fn safe_file_name(name: &str) -> CmdResult<String> {
    let ok = !name.is_empty()
        && name.len() <= 160
        && !name.starts_with('.')
        && !name.contains("..")
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.');
    if ok {
        Ok(name.to_string())
    } else {
        Err(format!("Ungültiger Dateiname: {name}"))
    }
}

// ---------------------------------------------------------------- Daten

#[tauri::command]
fn load_data(app: AppHandle) -> CmdResult<Option<String>> {
    let path = data_dir(&app)?.join("data.json");
    if !path.exists() {
        return Ok(None);
    }
    fs::read_to_string(path).map(Some).map_err(err)
}

#[tauri::command]
fn save_data(app: AppHandle, json: String) -> CmdResult<()> {
    let dir = data_dir(&app)?;
    let path = dir.join("data.json");
    let tmp = dir.join("data.json.tmp");
    // Vorherigen Stand als Sicherung behalten
    if path.exists() {
        let _ = fs::copy(&path, dir.join("data.backup.json"));
    }
    fs::write(&tmp, json).map_err(err)?;
    fs::rename(&tmp, &path).map_err(err)
}

#[tauri::command]
fn data_location(app: AppHandle) -> CmdResult<String> {
    Ok(data_dir(&app)?.to_string_lossy().to_string())
}

#[tauri::command]
fn platform() -> &'static str {
    std::env::consts::OS
}

/// Öffnet auf dem Mac direkt die Mikrofon-Freigabe in den Systemeinstellungen
#[tauri::command]
fn open_mic_settings() -> CmdResult<()> {
    #[cfg(target_os = "macos")]
    std::process::Command::new("open")
        .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone")
        .spawn()
        .map_err(err)?;
    Ok(())
}

// ---------------------------------------------------------------- Audio

#[tauri::command]
fn save_audio(app: AppHandle, name: String, base64: String) -> CmdResult<()> {
    let name = safe_file_name(&name)?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(base64)
        .map_err(err)?;
    fs::write(audio_dir(&app)?.join(name), bytes).map_err(err)
}

#[tauri::command]
fn read_audio(app: AppHandle, name: String) -> CmdResult<Response> {
    let name = safe_file_name(&name)?;
    let bytes = fs::read(audio_dir(&app)?.join(name)).map_err(err)?;
    Ok(Response::new(bytes))
}

#[tauri::command]
fn delete_audio(app: AppHandle, names: Vec<String>) -> CmdResult<()> {
    let dir = audio_dir(&app)?;
    for name in names {
        if let Ok(name) = safe_file_name(&name) {
            let _ = fs::remove_file(dir.join(name));
        }
    }
    Ok(())
}

#[derive(Serialize)]
struct Voice {
    name: String,
    locale: String,
}

/// Listet die macOS-Systemstimmen (`say -v ?`). Auf anderen Systemen leer.
#[tauri::command]
fn list_voices() -> Vec<Voice> {
    if !cfg!(target_os = "macos") {
        return vec![];
    }
    let Ok(out) = Command::new("say").args(["-v", "?"]).output() else {
        return vec![];
    };
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter_map(|line| {
            let left = line.split('#').next()?.trim_end();
            let (name, locale) = left.rsplit_once(char::is_whitespace)?;
            Some(Voice {
                name: name.trim().to_string(),
                locale: locale.trim().to_string(),
            })
        })
        .collect()
}

/// Erzeugt mit `say` eine AAC-Datei (.m4a) im Audio-Ordner.
#[tauri::command]
async fn tts_say(app: AppHandle, text: String, voice: String, name: String) -> CmdResult<()> {
    if !cfg!(target_os = "macos") {
        return Err("Systemstimmen als Datei gibt es nur unter macOS.".into());
    }
    let name = safe_file_name(&name)?;
    let out_path = audio_dir(&app)?.join(&name);
    let text_path = std::env::temp_dir().join(format!("sprachinseln-{name}.txt"));
    tauri::async_runtime::spawn_blocking(move || {
        fs::write(&text_path, text).map_err(err)?;
        let mut cmd = Command::new("say");
        if !voice.is_empty() {
            cmd.args(["-v", &voice]);
        }
        let status = cmd
            .args(["--file-format=m4af", "--data-format=aac", "-o"])
            .arg(&out_path)
            .arg("-f")
            .arg(&text_path)
            .status()
            .map_err(err);
        let _ = fs::remove_file(&text_path);
        match status? {
            s if s.success() => Ok(()),
            s => Err(format!("say ist fehlgeschlagen ({s})")),
        }
    })
    .await
    .map_err(err)?
}

// ---------------------------------------------------------------- KI-CLIs

/// GUI-Apps erben unter macOS nicht den PATH der Shell. Darum über eine
/// Login-Shell starten und typische Installationsorte ergänzen.
fn cli_command(bin: &str, args: &[String]) -> Command {
    #[cfg(unix)]
    {
        let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
        let home = std::env::var("HOME").unwrap_or_default();
        let extra = [
            format!("{home}/.local/bin"),
            format!("{home}/.claude/local"),
            format!("{home}/.npm-global/bin"),
            format!("{home}/.bun/bin"),
            format!("{home}/.volta/bin"),
            "/opt/homebrew/bin".into(),
            "/usr/local/bin".into(),
        ];
        let path = format!(
            "{}:{}",
            std::env::var("PATH").unwrap_or_default(),
            extra.join(":")
        );
        let mut cmd = Command::new(shell);
        cmd.arg("-l")
            .arg("-c")
            .arg("export PATH=\"$PATH:$SI_EXTRA_PATH\"; exec \"$0\" \"$@\"")
            .arg(bin)
            .args(args)
            .env("SI_EXTRA_PATH", path);
        cmd
    }
    #[cfg(windows)]
    {
        let mut cmd = Command::new("cmd");
        cmd.arg("/C").arg(bin).args(args);
        cmd
    }
}

/// Startet einen Prozess, schreibt `input` auf stdin und wartet höchstens `timeout`.
fn run_with_timeout(mut cmd: Command, input: &str, timeout: Duration) -> CmdResult<(bool, String, String)> {
    let work = std::env::temp_dir().join("sprachinseln-cli");
    fs::create_dir_all(&work).map_err(err)?;
    let mut child = cmd
        .current_dir(&work)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Konnte das Programm nicht starten: {e}"))?;

    let mut stdin = child.stdin.take().ok_or("stdin fehlt")?;
    let input = input.to_string();
    let writer = std::thread::spawn(move || {
        let _ = stdin.write_all(input.as_bytes());
    });
    let mut stdout = child.stdout.take().ok_or("stdout fehlt")?;
    let mut stderr = child.stderr.take().ok_or("stderr fehlt")?;
    let out_reader = std::thread::spawn(move || {
        let mut s = String::new();
        let _ = stdout.read_to_string(&mut s);
        s
    });
    let err_reader = std::thread::spawn(move || {
        let mut s = String::new();
        let _ = stderr.read_to_string(&mut s);
        s
    });

    let start = Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait().map_err(err)? {
            break status;
        }
        if start.elapsed() > timeout {
            let _ = child.kill();
            return Err("Zeitüberschreitung: Die KI hat zu lange gebraucht.".into());
        }
        std::thread::sleep(Duration::from_millis(150));
    };
    let _ = writer.join();
    let out = out_reader.join().unwrap_or_default();
    let errs = err_reader.join().unwrap_or_default();
    Ok((status.success(), out, errs))
}

fn tail(s: &str, n: usize) -> String {
    let chars: Vec<char> = s.trim().chars().collect();
    let start = chars.len().saturating_sub(n);
    chars[start..].iter().collect()
}

/// Ruft `claude` (Claude Code, nutzt das Claude-Abo) oder `codex`
/// (OpenAI Codex CLI, nutzt das ChatGPT-Abo) im Nicht-interaktiven Modus auf.
#[tauri::command]
async fn run_cli(
    kind: String,
    bin: Option<String>,
    model: Option<String>,
    system: String,
    prompt: String,
) -> CmdResult<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let model = model.filter(|m| !m.trim().is_empty());
        match kind.as_str() {
            "claude" => {
                let bin = bin.filter(|b| !b.trim().is_empty()).unwrap_or("claude".into());
                let mut args: Vec<String> = [
                    "-p",
                    "--output-format",
                    "text",
                    "--tools",
                    "",
                    "--strict-mcp-config",
                    "--no-session-persistence",
                    "--system-prompt",
                ]
                .iter()
                .map(|s| s.to_string())
                .collect();
                args.push(system);
                if let Some(m) = model {
                    args.push("--model".into());
                    args.push(m);
                }
                let (ok, out, errs) =
                    run_with_timeout(cli_command(&bin, &args), &prompt, Duration::from_secs(600))?;
                if ok && !out.trim().is_empty() {
                    Ok(out.trim().to_string())
                } else {
                    Err(format!(
                        "Claude Code meldet einen Fehler: {}",
                        tail(&format!("{out}\n{errs}"), 600)
                    ))
                }
            }
            "codex" => {
                let bin = bin.filter(|b| !b.trim().is_empty()).unwrap_or("codex".into());
                let out_file = std::env::temp_dir().join(format!(
                    "sprachinseln-codex-{}.txt",
                    std::time::SystemTime::now()
                        .duration_since(std::time::UNIX_EPOCH)
                        .map(|d| d.as_nanos())
                        .unwrap_or(0)
                ));
                let mut args: Vec<String> = [
                    "exec",
                    "--skip-git-repo-check",
                    "--sandbox",
                    "read-only",
                    "--color",
                    "never",
                    "--output-last-message",
                ]
                .iter()
                .map(|s| s.to_string())
                .collect();
                args.push(out_file.to_string_lossy().to_string());
                if let Some(m) = model {
                    args.push("--model".into());
                    args.push(m);
                }
                args.push("-".into());
                let input = format!(
                    "{system}\n\n---\n\n{prompt}\n\n(Antworte nur mit dem gewünschten Text. Benutze keine Werkzeuge und lies oder schreibe keine Dateien.)"
                );
                let (ok, out, errs) =
                    run_with_timeout(cli_command(&bin, &args), &input, Duration::from_secs(600))?;
                let answer = fs::read_to_string(&out_file).unwrap_or_default();
                let _ = fs::remove_file(&out_file);
                if ok && !answer.trim().is_empty() {
                    Ok(answer.trim().to_string())
                } else {
                    Err(format!(
                        "Codex meldet einen Fehler: {}",
                        tail(&format!("{out}\n{errs}"), 600)
                    ))
                }
            }
            "agy" => {
                let bin = bin.filter(|b| !b.trim().is_empty()).unwrap_or("agy".into());
                let mut args: Vec<String> = vec![
                    "--output-format".into(),
                    "text".into(),
                    "-p".into(),
                    "Folge exakt den Systemanweisungen und der Anfrage aus stdin. Antworte ausschließlich mit dem gewünschten Text. Benutze keine Werkzeuge und lies oder schreibe keine Dateien.".into(),
                ];
                if let Some(m) = model {
                    args.push("--model".into());
                    args.push(m);
                }
                let input = format!("{system}\n\n---\n\n{prompt}");
                let (ok, out, errs) =
                    run_with_timeout(cli_command(&bin, &args), &input, Duration::from_secs(600))?;
                if ok && !out.trim().is_empty() {
                    Ok(out.trim().to_string())
                } else {
                    Err(format!(
                        "Antigravity CLI (agy) meldet einen Fehler: {}",
                        tail(&format!("{out}\n{errs}"), 600)
                    ))
                }
            }
            other => Err(format!("Unbekannte CLI: {other}")),
        }
    })
    .await
    .map_err(err)?
}

/// Prüft, ob die CLI gefunden wird, und liefert ihre Versionsangabe.
#[tauri::command]
async fn check_cli(kind: String, bin: Option<String>) -> CmdResult<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let bin = bin
            .filter(|b| !b.trim().is_empty())
            .unwrap_or_else(|| kind.clone());
        let (ok, out, errs) = run_with_timeout(
            cli_command(&bin, &["--version".to_string()]),
            "",
            Duration::from_secs(30),
        )?;
        if ok {
            Ok(out.trim().to_string())
        } else {
            Err(format!("„{bin}“ wurde nicht gefunden. {}", tail(&errs, 300)))
        }
    })
    .await
    .map_err(err)?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![
            load_data,
            save_data,
            data_location,
            platform,
            open_mic_settings,
            save_audio,
            read_audio,
            delete_audio,
            list_voices,
            tts_say,
            run_cli,
            check_cli,
            stt::stt_status,
            stt::stt_ensure_model,
            stt::stt_transcribe
        ])
        .run(tauri::generate_context!())
        .expect("Sprachinseln konnte nicht gestartet werden");
}
