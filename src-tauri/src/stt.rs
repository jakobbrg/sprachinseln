//! Lokale Spracherkennung mit NVIDIA Parakeet TDT 0.6B v3 (INT8 ONNX).
//!
//! Das Modell (~640 MB) wird beim ersten Start automatisch einmalig in den
//! App-Datenordner geladen (bleibt bei App-Updates erhalten) und anschließend
//! komplett lokal über ONNX Runtime ausgeführt.
//! Auf alten Intel-Macs (`x86_64-apple-darwin`) wird `"unsupported"` gemeldet,
//! sodass der Universal-Build sauber durchläuft und dort der OpenAI-Fallback greift.

use serde::Serialize;
use tauri::AppHandle;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SttStatus {
    /// "missing" | "downloading" | "loading" | "ready" | "error" | "unsupported"
    pub state: String,
    /// 0.0 ..= 100.0
    pub progress: f32,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub error: Option<String>,
}

impl SttStatus {
    fn of(
        state: &str,
        progress: f32,
        downloaded_bytes: u64,
        total_bytes: u64,
        error: Option<String>,
    ) -> Self {
        Self {
            state: state.to_string(),
            progress,
            downloaded_bytes,
            total_bytes,
            error,
        }
    }
}

#[cfg(not(all(target_os = "macos", target_arch = "x86_64")))]
mod native {
    use super::SttStatus;
    use base64::Engine;
    use std::fs::{self, File};
    use std::io::Write;
    use std::path::{Path, PathBuf};
    use std::sync::{Mutex, OnceLock};
    use std::time::Instant;
    use tauri::{AppHandle, Emitter, Manager};
    use transcribe_rs::onnx::parakeet::{ParakeetModel, ParakeetParams};
    use transcribe_rs::onnx::Quantization;

    const BASE_URL: &str =
        "https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx/resolve/main";

    /// Benötigte INT8-ONNX-Dateien inkl. geschätzter Größe (Bytes) für sauberen Fortschritt.
    const MODEL_FILES: &[(&str, u64)] = &[
        ("nemo128.onnx", 140_000),
        ("vocab.txt", 94_000),
        ("decoder_joint-model.int8.onnx", 18_205_000),
        ("encoder-model.int8.onnx", 652_180_000),
    ];

    struct SttRuntime {
        status: Mutex<SttStatus>,
        download_lock: tokio::sync::Mutex<()>,
        model: Mutex<Option<ParakeetModel>>,
    }

    fn runtime() -> &'static SttRuntime {
        static RT: OnceLock<SttRuntime> = OnceLock::new();
        RT.get_or_init(|| SttRuntime {
            status: Mutex::new(SttStatus::of("missing", 0.0, 0, total_estimate(), None)),
            download_lock: tokio::sync::Mutex::new(()),
            model: Mutex::new(None),
        })
    }

    fn total_estimate() -> u64 {
        MODEL_FILES.iter().map(|(_, sz)| *sz).sum()
    }

    fn model_dir(app: &AppHandle) -> Result<PathBuf, String> {
        let dir = app
            .path()
            .app_data_dir()
            .map_err(|e| e.to_string())?
            .join("models")
            .join("parakeet-tdt-0.6b-v3-int8");
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        Ok(dir)
    }

    fn files_ready(dir: &Path) -> bool {
        MODEL_FILES.iter().all(|(name, _)| {
            dir.join(name)
                .metadata()
                .map(|m| m.is_file() && m.len() > 0)
                .unwrap_or(false)
        })
    }

    fn existing_bytes(dir: &Path) -> u64 {
        MODEL_FILES
            .iter()
            .map(|(name, _)| dir.join(name).metadata().map(|m| m.len()).unwrap_or(0))
            .sum()
    }

    fn set_status(app: &AppHandle, st: SttStatus) {
        if let Ok(mut guard) = runtime().status.lock() {
            *guard = st.clone();
        }
        let _ = app.emit("stt-status", &st);
    }

    fn load_into_cache(dir: PathBuf) -> Result<(), String> {
        let mut guard = runtime().model.lock().map_err(|e| e.to_string())?;
        if guard.is_some() {
            return Ok(());
        }
        let loaded = ParakeetModel::load(&dir, &Quantization::Int8)
            .map_err(|e| format!("Parakeet-Modell konnte nicht geladen werden: {e}"))?;
        *guard = Some(loaded);
        Ok(())
    }

    pub fn status(app: AppHandle) -> Result<SttStatus, String> {
        let dir = model_dir(&app)?;
        let mut guard = runtime().status.lock().map_err(|e| e.to_string())?;
        if guard.state == "missing" || guard.state == "error" {
            if files_ready(&dir) {
                let bytes = existing_bytes(&dir);
                *guard = SttStatus::of("ready", 100.0, bytes, bytes, None);
            }
        }
        Ok(guard.clone())
    }

    pub async fn ensure_model(app: AppHandle, preload: bool) -> Result<SttStatus, String> {
        let _lock = runtime().download_lock.lock().await;
        let dir = model_dir(&app)?;

        if !files_ready(&dir) {
            let client = reqwest::Client::builder()
                .user_agent("Sprachinseln/1.0")
                .build()
                .map_err(|e| e.to_string())?;

            let mut expected: Vec<u64> = MODEL_FILES
                .iter()
                .map(|(name, est)| {
                    let p = dir.join(name);
                    p.metadata()
                        .map(|m| if m.len() > 0 { m.len() } else { *est })
                        .unwrap_or(*est)
                })
                .collect();

            let mut completed_bytes: u64 = 0;
            for (i, (name, _)) in MODEL_FILES.iter().enumerate() {
                let dest = dir.join(name);
                if dest
                    .metadata()
                    .map(|m| m.is_file() && m.len() > 0)
                    .unwrap_or(false)
                {
                    completed_bytes += dest.metadata().map(|m| m.len()).unwrap_or(0);
                    continue;
                }

                let total: u64 = expected.iter().sum();
                let pct = if total > 0 {
                    (completed_bytes as f64 / total as f64 * 100.0) as f32
                } else {
                    0.0
                };
                set_status(
                    &app,
                    SttStatus::of("downloading", pct, completed_bytes, total, None),
                );

                let url = format!("{BASE_URL}/{name}");
                let mut res = match client.get(&url).send().await {
                    Ok(r) => r,
                    Err(e) => {
                        let msg = format!("Download fehlgeschlagen ({name}): {e}");
                        let st =
                            SttStatus::of("error", pct, completed_bytes, total, Some(msg.clone()));
                        set_status(&app, st);
                        return Err(msg);
                    }
                };
                if !res.status().is_success() {
                    let msg = format!("Download fehlgeschlagen ({name}): HTTP {}", res.status());
                    let st = SttStatus::of("error", pct, completed_bytes, total, Some(msg.clone()));
                    set_status(&app, st);
                    return Err(msg);
                }
                if let Some(len) = res.content_length() {
                    if len > 0 {
                        expected[i] = len;
                    }
                }

                let part = dir.join(format!("{name}.part"));
                let mut file = File::create(&part).map_err(|e| e.to_string())?;
                let mut file_got: u64 = 0;
                let mut last_emit = Instant::now();

                loop {
                    match res.chunk().await {
                        Ok(Some(chunk)) => {
                            if let Err(e) = file.write_all(&chunk) {
                                let _ = fs::remove_file(&part);
                                let msg = format!("Schreibfehler ({name}): {e}");
                                let total_now: u64 = expected.iter().sum();
                                let st = SttStatus::of(
                                    "error",
                                    pct,
                                    completed_bytes + file_got,
                                    total_now,
                                    Some(msg.clone()),
                                );
                                set_status(&app, st);
                                return Err(msg);
                            }
                            file_got += chunk.len() as u64;
                            if last_emit.elapsed().as_millis() >= 150 {
                                let total_now: u64 = expected.iter().sum();
                                let got = completed_bytes + file_got;
                                let p = if total_now > 0 {
                                    ((got as f64 / total_now as f64) * 100.0).min(99.9) as f32
                                } else {
                                    0.0
                                };
                                set_status(
                                    &app,
                                    SttStatus::of("downloading", p, got, total_now, None),
                                );
                                last_emit = Instant::now();
                            }
                        }
                        Ok(None) => break,
                        Err(e) => {
                            let _ = fs::remove_file(&part);
                            let msg = format!("Download unterbrochen ({name}): {e}");
                            let total_now: u64 = expected.iter().sum();
                            let st = SttStatus::of(
                                "error",
                                pct,
                                completed_bytes + file_got,
                                total_now,
                                Some(msg.clone()),
                            );
                            set_status(&app, st);
                            return Err(msg);
                        }
                    }
                }
                file.flush().map_err(|e| e.to_string())?;
                drop(file);
                fs::rename(&part, &dest).map_err(|e| e.to_string())?;
                expected[i] = file_got;
                completed_bytes += file_got;
            }
        }

        let bytes = existing_bytes(&dir);
        if preload {
            let already_loaded = runtime().model.lock().map(|g| g.is_some()).unwrap_or(false);
            if !already_loaded {
                set_status(&app, SttStatus::of("loading", 100.0, bytes, bytes, None));
                let dir_clone = dir.clone();
                if let Err(msg) =
                    tauri::async_runtime::spawn_blocking(move || load_into_cache(dir_clone))
                        .await
                        .map_err(|e| e.to_string())
                        .and_then(|r| r)
                {
                    let st = SttStatus::of("error", 100.0, bytes, bytes, Some(msg.clone()));
                    set_status(&app, st);
                    return Err(msg);
                }
            }
        }

        let ready = SttStatus::of("ready", 100.0, bytes, bytes, None);
        set_status(&app, ready.clone());
        Ok(ready)
    }

    pub async fn transcribe(app: AppHandle, pcm_base64: String) -> Result<String, String> {
        let dir = model_dir(&app)?;
        if !files_ready(&dir) {
            return Err("Sprachmodell wird noch heruntergeladen.".into());
        }
        let raw = base64::engine::general_purpose::STANDARD
            .decode(pcm_base64)
            .map_err(|e| format!("Ungültige Audiodaten: {e}"))?;
        if raw.len() < 3200 {
            return Ok(String::new());
        }
        let samples: Vec<f32> = raw
            .chunks_exact(2)
            .map(|b| i16::from_le_bytes([b[0], b[1]]) as f32 / 32768.0)
            .collect();

        tauri::async_runtime::spawn_blocking(move || {
            let mut guard = runtime().model.lock().map_err(|e| e.to_string())?;
            if guard.is_none() {
                let loaded = ParakeetModel::load(&dir, &Quantization::Int8)
                    .map_err(|e| format!("Parakeet-Modell konnte nicht geladen werden: {e}"))?;
                *guard = Some(loaded);
            }
            let model = guard.as_mut().ok_or("Modell nicht geladen")?;
            let res = model
                .transcribe_with(&samples, &ParakeetParams::default())
                .map_err(|e| format!("Spracherkennung fehlgeschlagen: {e}"))?;
            Ok(res.text.trim().to_string())
        })
        .await
        .map_err(|e| e.to_string())?
    }
}

#[cfg(all(target_os = "macos", target_arch = "x86_64"))]
mod native {
    use super::SttStatus;
    use tauri::AppHandle;

    pub fn status(_app: AppHandle) -> Result<SttStatus, String> {
        Ok(SttStatus::of("unsupported", 0.0, 0, 0, None))
    }

    pub async fn ensure_model(_app: AppHandle, _preload: bool) -> Result<SttStatus, String> {
        Ok(SttStatus::of("unsupported", 0.0, 0, 0, None))
    }

    pub async fn transcribe(_app: AppHandle, _pcm_base64: String) -> Result<String, String> {
        Err("Lokales Parakeet-Modell wird auf Intel-Macs nicht unterstützt.".into())
    }
}

/// Liefert den aktuellen Zustand des lokalen Spracherkennungs-Modells.
#[tauri::command]
pub fn stt_status(app: AppHandle) -> Result<SttStatus, String> {
    native::status(app)
}

/// Lädt fehlende Modell-Dateien (einmalig) herunter und lädt das Modell bei Bedarf in den RAM.
#[tauri::command]
pub async fn stt_ensure_model(app: AppHandle, preload: Option<bool>) -> Result<SttStatus, String> {
    native::ensure_model(app, preload.unwrap_or(false)).await
}

/// Transkribiert 16-kHz-Mono-PCM16-Audio (Base64) lokal mit Parakeet TDT 0.6B v3.
#[tauri::command]
pub async fn stt_transcribe(app: AppHandle, pcm_base64: String) -> Result<String, String> {
    native::transcribe(app, pcm_base64).await
}
