/**
 * Sprechen mit der KI:
 *  - Aufnahme über das Mikrofon (MediaRecorder)
 *  - Ersatz-Transkription über OpenAI (für Browser oder nicht-europäische Sprachen)
 *  - Vorlesen von KI-Nachrichten mit Echtzeit-Audiopegel für die Sprechmodus-Visualisierung
 */
import type { Settings } from "./types";
import { authHeader, cleanGeminiKey, geminiError, openaiError, GEMINI_INTERACTIONS, GEMINI_API_REVISION } from "./llm";
import { effectiveEngine, geminiSpeech, openaiSpeech } from "./audio";
import { langByCode } from "./languages";
import { t } from "./i18n";
import { invoke } from "@tauri-apps/api/core";
import { bufferToBase64, isTauri, osName } from "./platform";
import { readVoiceBars } from "./stt";

import { hasNativeSpeechRecognition } from "./liveSpeech";

export const canTalk = (s: Settings) =>
  (isTauri || hasNativeSpeechRecognition() || !!s.openaiKey.trim() || !!cleanGeminiKey(s.geminiKey)) &&
  typeof navigator !== "undefined" &&
  (hasNativeSpeechRecognition() || !!navigator.mediaDevices?.getUserMedia);

export type AudioLevelCb = (level: number, bars: number[]) => void;

// ------------------------------------------------------------ Aufnahme

export interface Recording {
  stop: () => Promise<Blob>;
  cancel: () => void;
}

const MIME_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

/** Passenden Aufnahme-MIME-Typ wählen (auf iOS Safari ist das audio/mp4) */
export function pickRecorderMime(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  return MIME_TYPES.find((m) => MediaRecorder.isTypeSupported?.(m));
}

export async function openMicStream(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error(t().micUnsupported);
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
    });
  } catch {
    // In der Mac-App gleich die richtige Stelle in den Systemeinstellungen öffnen
    if (isTauri && (await osName()) === "macos") {
      await invoke("open_mic_settings").catch(() => {});
      throw new Error(t().micDeniedMac);
    }
    throw new Error(t().micDenied);
  }
}

export async function startRecording(): Promise<Recording> {
  const stream = await openMicStream();
  const mimeType = pickRecorderMime();
  const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.start();
  const release = () => stream.getTracks().forEach((tr) => tr.stop());
  const isSafari = typeof navigator !== "undefined" && /Safari/.test(navigator.userAgent) && !/Chrome|Chromium/.test(navigator.userAgent);
  return {
    stop: () =>
      new Promise((resolve) => {
        rec.onstop = () => {
          release();
          resolve(new Blob(chunks, { type: rec.mimeType || mimeType || (isSafari ? "audio/mp4" : "audio/webm") }));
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

// ------------------------------------------------------------ Sprache → Text (OpenAI-Ersatzweg)

const extFor = (type: string) =>
  type.includes("mp4") || type.includes("aac") ? "m4a" : type.includes("ogg") ? "ogg" : type.includes("wav") ? "wav" : "webm";

/** Liest einen gestreamten Transkriptions-Antwortkörper (Server-Sent Events) und meldet Zwischenstände */
async function readStream(res: Response, onText: (text: string) => void): Promise<string> {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let rest = "";
  let text = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    rest += dec.decode(value, { stream: true });
    const lines = rest.split("\n");
    rest = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      try {
        const ev = JSON.parse(data);
        if (ev.type === "transcript.text.delta" && ev.delta) {
          text += ev.delta;
          onText(text.trim());
        } else if (ev.type === "transcript.text.done" && typeof ev.text === "string") {
          text = ev.text;
          onText(text.trim());
        }
      } catch {
        /* unvollständige Zeile */
      }
    }
  }
  return text.trim();
}

/** Wandelt eine fertige Aufnahme über Google Gemini in Text um (Ersatzweg für Gemini-Nutzer im Browser). */
async function transcribeGemini(s: Settings, audio: Blob, lang?: string, onText?: (text: string) => void): Promise<string> {
  const key = cleanGeminiKey(s.geminiKey);
  const data = bufferToBase64(await audio.arrayBuffer());
  const mime = (audio.type || "audio/webm").split(";")[0];
  const prompt = lang
    ? `Transcribe the following speech verbatim in language code "${lang}". Output only the transcript, nothing else.`
    : "Transcribe the following speech verbatim. Output only the transcript, nothing else.";
  const res = await fetch(GEMINI_INTERACTIONS, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": key,
      "Api-Revision": GEMINI_API_REVISION,
    },
    body: JSON.stringify({
      model: "gemini-3.5-transcribe",
      store: false,
      input: [
        {
          type: "user_input",
          content: [
            { type: "audio", data, mime_type: mime },
            { type: "text", text: prompt },
          ],
        },
      ],
    }),
  });
  if (!res.ok) throw await geminiError(res);
  const json = (await res.json()) as {
    steps?: { type?: string; content?: { type?: string; text?: string }[] }[];
  };
  const parts: string[] = [];
  for (const step of json.steps ?? []) {
    if (step.type !== "model_output") continue;
    for (const c of step.content ?? []) {
      if (c.type === "text" && c.text) parts.push(c.text);
    }
  }
  const text = parts.join("").trim();
  if (text) onText?.(text);
  return text;
}

/**
 * Wandelt eine fertige Aufnahme über OpenAI oder Gemini in Text um (Ersatzweg für Browser oder nicht-europäische Sprachen).
 */
export async function transcribe(s: Settings, audio: Blob, lang?: string, onText?: (text: string) => void): Promise<string> {
  if (audio.size < 1500) return ""; // zu kurz, nichts gesagt
  const hasOpenAI = !!s.openaiKey.trim();
  const hasGemini = !!cleanGeminiKey(s.geminiKey);
  if (!hasOpenAI && !hasGemini) throw new Error(t().micNeedsKey);
  if (hasGemini && (!hasOpenAI || s.provider === "gemini-api")) {
    return transcribeGemini(s, audio, lang, onText);
  }
  const models = [...new Set(["gpt-4o-transcribe", s.openaiSttModel, "gpt-transcribe", "gpt-4o-mini-transcribe", "whisper-1"].filter(Boolean))];
  let lastErr: Error | null = null;
  for (const model of models) {
    const stream = !!onText && model !== "whisper-1";
    const form = new FormData();
    form.append("file", audio, `speech.${extFor(audio.type)}`);
    form.append("model", model);
    if (lang && model !== "gpt-transcribe") form.append("language", lang);
    if (stream) form.append("stream", "true");
    const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: authHeader(s.openaiKey),
      body: form,
    });
    if (res.ok) return stream ? readStream(res, onText!) : String((await res.json()).text ?? "").trim();
    lastErr = await openaiError(res.clone());
    if (res.status === 404 || (res.status === 400 && /model|language|stream/i.test(lastErr.message))) continue;
    throw lastErr;
  }
  throw lastErr ?? new Error(t().micFailed);
}

// ------------------------------------------------------------ Text → Sprache (Vorlesen mit Pegel)

const ZERO_BARS = [0, 0, 0, 0, 0];
let speakToken = 0;
let activeCleanup: (() => void) | null = null;
let sharedCtx: AudioContext | null = null;
const speechAudio = typeof Audio !== "undefined" ? new Audio() : null;
if (speechAudio) {
  speechAudio.setAttribute("playsinline", "");
  speechAudio.preload = "auto";
}
const SILENT_WAV = "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";
let speechUnlocked = false;

function getAudioCtx(): AudioContext {
  if (!sharedCtx || sharedCtx.state === "closed") {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    sharedCtx = new Ctor();
  }
  return sharedCtx;
}

/** Synchron beim Tippen aufrufen, damit iOS Safari Web Audio & <audio> für KI-Antworten freigibt */
export function unlockSpeechAudio() {
  if (typeof window === "undefined") return;
  try {
    const ctx = getAudioCtx();
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
  } catch {
    /* ignorieren */
  }
  if (!speechUnlocked && speechAudio && !speechAudio.src) {
    speechUnlocked = true;
    speechAudio.src = SILENT_WAV;
    const p = speechAudio.play();
    if (p) {
      p.then(() => {
        if (speechAudio.src === SILENT_WAV) {
          speechAudio.pause();
          speechAudio.currentTime = 0;
        }
      }).catch(() => {
        speechUnlocked = false;
      });
    }
  }
}

export function stopSpeaking() {
  speakToken++;
  activeCleanup?.();
  activeCleanup = null;
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    speechSynthesis.cancel();
  }
}

async function playWithAudioElement(buf: ArrayBuffer, my: number, onAudio?: AudioLevelCb, mime = "audio/mpeg"): Promise<void> {
  const url = URL.createObjectURL(new Blob([buf], { type: mime }));
  const audio = speechAudio ?? new Audio();
  audio.src = url;
  await new Promise<void>((resolve) => {
    let raf = 0;
    let doneFlag = false;
    const startMs = performance.now();
    const finish = () => {
      if (doneFlag) return;
      doneFlag = true;
      cancelAnimationFrame(raf);
      audio.pause();
      audio.onended = null;
      audio.onerror = null;
      URL.revokeObjectURL(url);
      onAudio?.(0, ZERO_BARS);
      if (activeCleanup === finish) activeCleanup = null;
      resolve();
    };
    activeCleanup = finish;
    audio.onended = finish;
    audio.onerror = finish;
    if (my !== speakToken) return finish();
    audio.play().catch(finish);
    if (onAudio) {
      const tick = () => {
        if (doneFlag || my !== speakToken) return;
        const s = (performance.now() - startMs) / 1000;
        const bars = [0, 1, 2, 3, 4].map((i) => 0.16 + 0.24 * Math.abs(Math.sin(s * 3.8 + i * 0.9)));
        onAudio(0.32, bars);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }
  });
}

/** Spielt einen Audio-Puffer (MP3/WAV) über Web Audio ab und meldet live Frequenzbänder für den Kreis. */
async function playBufferWithMeter(buf: ArrayBuffer, my: number, onAudio?: AudioLevelCb, mime = "audio/mpeg"): Promise<void> {
  const ctx = getAudioCtx();
  if (ctx.state === "suspended") {
    await ctx.resume().catch(() => {});
  }
  let decoded: AudioBuffer;
  try {
    if (ctx.state !== "running") throw new Error("suspended");
    decoded = await ctx.decodeAudioData(buf.slice(0));
  } catch {
    return playWithAudioElement(buf, my, onAudio, mime);
  }
  if (my !== speakToken) return;

  const source = ctx.createBufferSource();
  source.buffer = decoded;
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 128;
  analyser.smoothingTimeConstant = 0.76;
  source.connect(analyser);
  analyser.connect(ctx.destination);

  const freq = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
  let raf = 0;
  let ended = false;

  await new Promise<void>((resolve) => {
    const finish = () => {
      if (ended) return;
      ended = true;
      cancelAnimationFrame(raf);
      try {
        source.stop();
      } catch {
        /* bereits beendet */
      }
      source.disconnect();
      analyser.disconnect();
      onAudio?.(0, ZERO_BARS);
      if (activeCleanup === finish) activeCleanup = null;
      resolve();
    };
    activeCleanup = finish;
    source.onended = finish;
    if (my !== speakToken) return finish();
    source.start();

    if (onAudio) {
      const tick = () => {
        if (ended || my !== speakToken) return;
        const { level, bars } = readVoiceBars(analyser, freq, 1.15);
        onAudio(level, bars);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }
  });
}

/** Fallback-Vorlesen über die eingebaute Sprachausgabe, falls kein OpenAI-Schlüssel hinterlegt ist. */
function speakWithSynthesis(text: string, langCode: string, my: number, onAudio?: AudioLevelCb): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return resolve();
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const locale = langByCode(langCode)?.locale ?? langCode;
    u.lang = locale;
    const voices = speechSynthesis.getVoices();
    const norm = (x: string) => x.toLowerCase().replace("_", "-");
    const voice =
      voices.find((v) => norm(v.lang) === norm(locale)) ??
      voices.find((v) => norm(v.lang).startsWith(`${langCode}-`) || norm(v.lang) === langCode);
    if (voice) u.voice = voice;

    let raf = 0;
    let doneFlag = false;
    const startMs = performance.now();
    const finish = () => {
      if (doneFlag) return;
      doneFlag = true;
      cancelAnimationFrame(raf);
      onAudio?.(0, ZERO_BARS);
      if (activeCleanup === finish) activeCleanup = null;
      resolve();
    };
    activeCleanup = () => {
      speechSynthesis.cancel();
      finish();
    };
    u.onend = finish;
    u.onerror = finish;
    if (my !== speakToken) return finish();
    speechSynthesis.speak(u);

    if (onAudio) {
      const tick = () => {
        if (doneFlag || my !== speakToken) return;
        const s = (performance.now() - startMs) / 1000;
        const bars = [0, 1, 2, 3, 4].map((i) => 0.16 + 0.24 * Math.abs(Math.sin(s * 3.8 + i * 0.9)));
        onAudio(0.32, bars);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }
  });
}

/** Liest eine KI-Nachricht in der angegebenen Sprache vor; respektiert die gewählte Aussprache-Engine (auch kostenlos). */
export async function speakText(
  s: Settings,
  text: string,
  langCode: string,
  langName: string,
  onAudio?: AudioLevelCb,
): Promise<void> {
  const my = ++speakToken;
  activeCleanup?.();
  activeCleanup = null;

  const engine = effectiveEngine(s);
  if (engine === "browser" || engine === "system") {
    return speakWithSynthesis(text, langCode, my, onAudio);
  }
  if (engine === "gemini") {
    const buf = await geminiSpeech(s, langCode, langName, text, undefined, "conversation");
    if (my !== speakToken) return;
    return playBufferWithMeter(buf, my, onAudio, "audio/wav");
  }
  const buf = await openaiSpeech(s, langCode, langName, text, undefined, "conversation");
  if (my !== speakToken) return;
  return playBufferWithMeter(buf, my, onAudio, "audio/mpeg");
}
