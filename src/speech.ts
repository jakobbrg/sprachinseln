/**
 * Sprechen mit der KI:
 *  - Aufnahme über das Mikrofon (MediaRecorder)
 *  - Umwandlung in Text über OpenAI (gpt-4o-transcribe, Ersatz: whisper-1)
 *  - Vorlesen von KI-Nachrichten über die OpenAI-Stimme
 */
import type { Settings } from "./types";
import { authHeader, openaiError } from "./llm";
import { openaiSpeech } from "./audio";
import { t } from "./i18n";
import { invoke } from "@tauri-apps/api/core";
import { isTauri, osName } from "./platform";

export const canTalk = (s: Settings) => !!s.openaiKey.trim() && typeof MediaRecorder !== "undefined";

// ------------------------------------------------------------ Aufnahme

export interface Recording {
  stop: () => Promise<Blob>;
  cancel: () => void;
}

const MIME_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

export async function startRecording(): Promise<Recording> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error(t().micUnsupported);
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    // In der Mac-App gleich die richtige Stelle in den Systemeinstellungen öffnen
    if (isTauri && (await osName()) === "macos") {
      await invoke("open_mic_settings").catch(() => {});
      throw new Error(t().micDeniedMac);
    }
    throw new Error(t().micDenied);
  }
  const mimeType = MIME_TYPES.find((m) => MediaRecorder.isTypeSupported?.(m));
  const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.start();
  const release = () => stream.getTracks().forEach((tr) => tr.stop());
  return {
    stop: () =>
      new Promise((resolve) => {
        rec.onstop = () => {
          release();
          resolve(new Blob(chunks, { type: rec.mimeType || mimeType || "audio/webm" }));
        };
        rec.stop();
      }),
    cancel: () => {
      rec.onstop = release;
      if (rec.state !== "inactive") rec.stop();
      else release();
    },
  };
}

// ------------------------------------------------------------ Sprache → Text

const extFor = (type: string) => (type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : type.includes("wav") ? "wav" : "webm");

/** Wandelt eine Aufnahme in Text um. `lang` (z. B. "de") verbessert die Erkennung. */
export async function transcribe(s: Settings, audio: Blob, lang?: string): Promise<string> {
  if (audio.size < 1500) return ""; // zu kurz, nichts gesagt
  const models = [...new Set([s.openaiSttModel || "gpt-4o-transcribe", "gpt-4o-mini-transcribe", "whisper-1"])];
  let lastErr: Error | null = null;
  for (const model of models) {
    const form = new FormData();
    form.append("file", audio, `speech.${extFor(audio.type)}`);
    form.append("model", model);
    if (lang) form.append("language", lang);
    const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: authHeader(s.openaiKey),
      body: form,
    });
    if (res.ok) return String((await res.json()).text ?? "").trim();
    lastErr = await openaiError(res.clone());
    // Modell nicht verfügbar → das nächste probieren
    if (res.status === 404 || (res.status === 400 && /model/i.test(lastErr.message))) continue;
    throw lastErr;
  }
  throw lastErr ?? new Error(t().micFailed);
}

// ------------------------------------------------------------ Text → Sprache (Vorlesen)

const voicePlayer = new Audio();
let speakToken = 0;

export function stopSpeaking() {
  speakToken++;
  voicePlayer.pause();
}

/** Liest eine KI-Nachricht in der angegebenen Sprache vor; löst auf, wenn fertig gesprochen. */
export async function speakText(s: Settings, text: string, langCode: string, langName: string): Promise<void> {
  const my = ++speakToken;
  voicePlayer.pause();
  const buf = await openaiSpeech(s, langCode, langName, text, undefined, "conversation");
  if (my !== speakToken) return;
  const url = URL.createObjectURL(new Blob([buf], { type: "audio/mpeg" }));
  voicePlayer.src = url;
  await new Promise<void>((resolve) => {
    const done = () => {
      voicePlayer.removeEventListener("ended", done);
      voicePlayer.removeEventListener("pause", done);
      voicePlayer.removeEventListener("error", done);
      URL.revokeObjectURL(url);
      resolve();
    };
    voicePlayer.addEventListener("ended", done);
    voicePlayer.addEventListener("pause", done);
    voicePlayer.addEventListener("error", done);
    voicePlayer.play().catch(done);
  });
}
