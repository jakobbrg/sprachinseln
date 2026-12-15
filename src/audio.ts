/**
 * Aussprache: Audiodateien erzeugen und abspielen.
 *  - gemini  → Google Gemini 3.8 Flash TTS (130+ Sprachen), als .wav gespeichert
 *  - openai  → OpenAI Text-to-Speech / Audio, als .mp3 gespeichert
 *  - system  → macOS-Systemstimmen via `say`, als .m4a gespeichert (kostenlos, offline)
 *  - browser → Sprachausgabe des Browsers/Webviews, live (kostenlos, keine Datei)
 */
import type { Sentence, Settings, Sheet, TtsEngine } from "./types";
import { audioUrl, isTauri, storeAudio, systemSay, systemVoices, type SystemVoice } from "./platform";
import { langByCode, langLabel } from "./languages";
import { t } from "./i18n";
import {
  openaiError,
  authHeader,
  cleanGeminiKey,
  geminiError,
  GEMINI_INTERACTIONS,
  GEMINI_API_REVISION,
} from "./llm";

export const GEMINI_VOICES = [
  "Kore",
  "Puck",
  "Zephyr",
  "Charon",
  "Fenrir",
  "Aoede",
  "Leda",
  "Orus",
  "Iapetus",
  "Sulafat",
  "Achird",
  "Vindemiatrix",
] as const;

let os = "browser";
export const setOs = (name: string) => (os = name);

/**
 * Bestimmt die tatsächlich aktive Audio-Engine.
 * Kostenlose Optionen („system“ / „browser“) werden strikt respektiert – auch wenn API-Schlüssel hinterlegt sind.
 */
export function effectiveEngine(s: Settings): TtsEngine {
  if (s.tts === "browser") return "browser";
  if (s.tts === "system") return isTauri && os === "macos" ? "system" : "browser";
  if (s.tts === "gemini" && cleanGeminiKey(s.geminiKey)) return "gemini";
  if (s.tts === "openai" && s.openaiKey.trim()) return "openai";
  return "browser";
}

const NOVELTY = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Grandma|Grandpa|Rocko|Fred|Junior|Ralph|Kathy|Princess)\b/;

export function voicesFor(langCode: string, voices: SystemVoice[]): SystemVoice[] {
  return voices.filter((v) => v.locale.split(/[_-]/)[0] === langCode && !NOVELTY.test(v.name));
}

/** Wählt die natürlichste installierte Stimme (Premium > Erweitert > Standard), bevorzugt die Hauptregion. */
export async function bestVoice(langCode: string): Promise<string> {
  const list = voicesFor(langCode, await systemVoices());
  const pref = langByCode(langCode)?.locale.replace("-", "_");
  const rank = (v: SystemVoice) =>
    (/(Premium)/i.test(v.name) ? 40 : 0) +
    (/(Erweitert|Enhanced|Verbessert|Optimiert)/i.test(v.name) ? 30 : 0) +
    (!v.name.includes("(") ? 10 : 0) +
    (pref && v.locale === pref ? 15 : 0);
  return [...list].sort((a, b) => rank(b) - rank(a))[0]?.name ?? "";
}

/**
 * Regieanweisung für die OpenAI-Stimme. Auf Englisch, weil das Modell
 * englischen Anweisungen am zuverlässigsten folgt; die Region legt den Akzent fest.
 */
export function accentInstructions(langCode: string, fallbackName: string): string {
  const l = langByCode(langCode);
  const lang = l?.en ?? fallbackName;
  return [
    `Voice: a native speaker of ${lang} reading to a language learner.`,
    `Accent: ${l?.accent ?? `native ${lang}`}${l ? ` (${l.locale})` : ""}. Never use an English, American or any foreign accent.`,
    `Pronunciation: pronounce every word, sound and liaison exactly as an educated native speaker would, with natural native intonation and rhythm.`,
    `Pacing: calm and clear, slightly slower than normal conversation, without exaggerating.`,
    `Read the text exactly as written. Do not add, translate or explain anything.`,
  ].join("\n");
}

/** Regieanweisung fürs Gespräch (Interview): locker und in normalem Tempo statt Diktat-Ton */
export function conversationInstructions(langCode: string, fallbackName: string): string {
  const l = langByCode(langCode);
  const lang = l?.en ?? fallbackName;
  return [
    `Voice: a warm, friendly person having a relaxed conversation with a friend, in ${lang}.`,
    `Accent: natural native ${l?.accent ?? lang}.`,
    `Tone: casual, curious and encouraging; never robotic, never like a teacher or an announcer.`,
    `Pacing: normal conversational speed with natural pauses.`,
    `Read the text exactly as written.`,
  ].join("\n");
}

function base64ToBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

/** OpenAI Chat-Audio-Fallback (gpt-audio-mini / gpt-audio-1.5), z. B. nach Abschaltung von gpt-4o-mini-tts */
async function openaiChatAudio(
  s: Settings,
  model: string,
  instructions: string,
  text: string,
  voice: string,
): Promise<ArrayBuffer> {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeader(s.openaiKey) },
    body: JSON.stringify({
      model,
      modalities: ["text", "audio"],
      audio: { voice, format: "mp3" },
      messages: [
        { role: "system", content: instructions },
        { role: "user", content: text },
      ],
    }),
  });
  if (!res.ok) throw await openaiError(res);
  const json = (await res.json()) as { choices?: { message?: { audio?: { data?: string } } }[] };
  const data = json.choices?.[0]?.message?.audio?.data;
  if (!data) throw new Error(t().errEmpty);
  return base64ToBuffer(data);
}

export async function openaiSpeech(
  s: Settings,
  langCode: string,
  langName: string,
  text: string,
  voice?: string,
  style: "learning" | "conversation" = "learning",
): Promise<ArrayBuffer> {
  const model = s.openaiTtsModel || "gpt-4o-mini-tts";
  const chosenVoice = voice || s.openaiVoice || "coral";
  const instructions =
    style === "conversation" ? conversationInstructions(langCode, langName) : accentInstructions(langCode, langName);

  if (model.startsWith("gpt-audio")) {
    return openaiChatAudio(s, model, instructions, text, chosenVoice);
  }

  const res = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeader(s.openaiKey) },
    body: JSON.stringify({
      model,
      voice: chosenVoice,
      input: text,
      // Nur die gpt-…-tts-Modelle verstehen Regieanweisungen
      ...(model.startsWith("gpt-") ? { instructions } : {}),
      response_format: "mp3",
    }),
  });
  if (res.ok) return res.arrayBuffer();
  const err = await openaiError(res.clone());
  // Automatischer Übergang auf gpt-audio-mini, falls das ältere TTS-Modell abgeschaltet wurde
  if (res.status === 404 || (res.status === 400 && /model|deprecat/i.test(err.message))) {
    return openaiChatAudio(s, "gpt-audio-mini", instructions, text, chosenVoice);
  }
  throw err;
}

/** Sprachausgabe über Google Gemini 3.8 Flash TTS (130+ Sprachen, Dialekte & Stil-Anweisungen). Liefert WAV. */
export async function geminiSpeech(
  s: Settings,
  langCode: string,
  langName: string,
  text: string,
  voice?: string,
  style: "learning" | "conversation" = "learning",
): Promise<ArrayBuffer> {
  const key = cleanGeminiKey(s.geminiKey);
  if (!key) throw new Error(t().errNoGeminiKey);
  const stylePrompt =
    style === "conversation" ? conversationInstructions(langCode, langName) : accentInstructions(langCode, langName);
  const res = await fetch(GEMINI_INTERACTIONS, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": key,
      "Api-Revision": GEMINI_API_REVISION,
    },
    body: JSON.stringify({
      model: s.geminiTtsModel || "gemini-3.8-flash-tts",
      store: false,
      input: [
        {
          type: "user_input",
          content: [
            {
              type: "text",
              text,
              annotations: [{ type: "speech_metadata", style: stylePrompt }],
            },
          ],
        },
      ],
      response_format: { type: "audio" },
      generation_config: {
        speech_config: [{ voice: voice || s.geminiVoice || "Kore" }],
      },
    }),
  });
  if (!res.ok) throw await geminiError(res);
  const json = (await res.json()) as {
    steps?: { type?: string; content?: { type?: string; data?: string }[] }[];
  };
  let audioData: string | undefined;
  for (const step of json.steps ?? []) {
    if (step.type !== "model_output") continue;
    for (const c of step.content ?? []) {
      if (c.type === "audio" && c.data) audioData = c.data;
    }
  }
  if (!audioData) throw new Error(t().errEmpty);
  return base64ToBuffer(audioData);
}

/** Kurze Hörprobe einer OpenAI-Stimme (ohne zu speichern) */
export async function previewOpenAI(s: Settings, sheet: Sheet, voice: string): Promise<string> {
  const text = sheet.sections[0]?.sentences[0]?.target ?? langByCode(sheet.langCode)?.endonym ?? "Hello";
  const buf = await openaiSpeech(s, sheet.langCode, sheet.language, text, voice);
  return URL.createObjectURL(new Blob([buf], { type: "audio/mpeg" }));
}

/** Kurze Hörprobe einer Gemini-Stimme (ohne zu speichern) */
export async function previewGemini(s: Settings, sheet: Sheet, voice: string): Promise<string> {
  const text = sheet.sections[0]?.sentences[0]?.target ?? langByCode(sheet.langCode)?.endonym ?? "Hello";
  const buf = await geminiSpeech(s, sheet.langCode, sheet.language, text, voice);
  return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
}

/** Erzeugt die Audiodatei für einen Satz. Gibt den Dateinamen zurück (oder undefined bei „browser“). */
export async function generateAudio(s: Settings, sheet: Sheet, sentence: Sentence): Promise<string | undefined> {
  const engine = effectiveEngine(s);
  if (engine === "system") {
    const voice = sheet.voice || (await bestVoice(sheet.langCode));
    if (voice) {
      const name = `${sheet.id}_${sentence.id}.m4a`;
      await systemSay(sentence.target, voice, name);
      return name;
    }
    // Bewusst kein stiller Wechsel auf bezahlte APIs, wenn der Nutzer kostenlos gewählt hat
    throw new Error(t().noVoice(langLabel(sheet.langCode, sheet.language)));
  }
  if (engine === "gemini") {
    const buf = await geminiSpeech(s, sheet.langCode, sheet.language, sentence.target, sheet.geminiVoice);
    const name = `${sheet.id}_${sentence.id}.wav`;
    await storeAudio(name, buf);
    return name;
  }
  if (engine === "openai") {
    const buf = await openaiSpeech(s, sheet.langCode, sheet.language, sentence.target, sheet.openaiVoice);
    const name = `${sheet.id}_${sentence.id}.mp3`;
    await storeAudio(name, buf);
    return name;
  }
  return undefined;
}

// ------------------------------------------------------------ Wiedergabe

const player = new Audio();
player.setAttribute("playsinline", "");
player.preload = "auto";
let token = 0;
let audioUnlocked = false;

/** Kurzer stiller WAV-Puffer, um <audio> auf iOS Safari beim ersten Tippen synchron freizuschalten */
const SILENT_WAV = "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

export function unlockAudio() {
  if (audioUnlocked) return;
  audioUnlocked = true;
  if (!player.src) {
    player.src = SILENT_WAV;
    const p = player.play();
    if (p) {
      p.then(() => {
        if (player.src === SILENT_WAV) {
          player.pause();
          player.currentTime = 0;
        }
      }).catch(() => {
        audioUnlocked = false;
      });
    }
  }
}

export function stopPlayback() {
  token++;
  player.pause();
  if ("speechSynthesis" in window) speechSynthesis.cancel();
}

function speakBrowser(text: string, lang: string, rate: number, my: number): Promise<void> {
  return new Promise((resolve) => {
    if (!("speechSynthesis" in window)) return resolve();
    const u = new SpeechSynthesisUtterance(text);
    const locale = langByCode(lang)?.locale ?? lang;
    u.lang = locale;
    u.rate = rate;
    const voices = speechSynthesis.getVoices();
    const norm = (x: string) => x.toLowerCase().replace("_", "-");
    const voice =
      voices.find((v) => norm(v.lang) === norm(locale)) ?? voices.find((v) => norm(v.lang).startsWith(lang + "-") || norm(v.lang) === lang);
    if (voice) u.voice = voice;
    u.onend = u.onerror = () => resolve();
    if (my !== token) return resolve();
    speechSynthesis.resume?.();
    speechSynthesis.speak(u);
  });
}

/**
 * Spielt einen Satz ab. `ensure` erzeugt fehlende Audiodateien und speichert sie.
 * Löst auf, wenn der Satz zu Ende gesprochen ist (oder gestoppt wurde).
 */
export async function playSentence(
  sheet: Sheet,
  sentence: Sentence,
  rate: number,
  ensure: (s: Sentence) => Promise<string | undefined>,
  continueToken?: number,
): Promise<void> {
  const my = continueToken ?? ++token;
  if (continueToken === undefined) {
    player.pause();
    if ("speechSynthesis" in window) speechSynthesis.cancel();
  }
  const name = sentence.audio ?? (await ensure(sentence));
  if (my !== token) return;
  if (!name) return speakBrowser(sentence.target, sheet.langCode, rate, my);
  player.src = await audioUrl(name);
  if (my !== token) return;
  const applyRate = () => {
    player.playbackRate = rate;
    player.preservesPitch = true;
  };
  applyRate();
  if ("mediaSession" in navigator && typeof MediaMetadata !== "undefined") {
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: sentence.target,
        artist: sheet.language,
        album: "Sprachinseln",
      });
    } catch {
      /* nicht unterstützt */
    }
  }
  await new Promise<void>((resolve) => {
    const done = () => {
      player.removeEventListener("loadedmetadata", applyRate);
      player.removeEventListener("playing", applyRate);
      player.removeEventListener("ended", done);
      player.removeEventListener("pause", done);
      player.removeEventListener("error", done);
      resolve();
    };
    player.addEventListener("loadedmetadata", applyRate);
    player.addEventListener("playing", applyRate);
    player.addEventListener("ended", done);
    player.addEventListener("pause", done);
    player.addEventListener("error", done);
    player.play().then(applyRate).catch(done);
  });
}

/** Token für eine zusammenhängende Wiedergabe (Alle abspielen) */
export function newRun(): number {
  stopPlayback();
  return token;
}
export const isRunActive = (t: number) => t === token;

export const wait = (ms: number, t: number) =>
  new Promise<void>((resolve) => {
    const start = Date.now();
    const tick = () => (t !== token || Date.now() - start >= ms ? resolve() : setTimeout(tick, 50));
    tick();
  });
