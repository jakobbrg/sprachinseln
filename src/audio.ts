/**
 * Aussprache: Audiodateien erzeugen und abspielen.
 *  - system  → macOS-Systemstimmen via `say`, als .m4a gespeichert (kostenlos, offline)
 *  - openai  → OpenAI Text-to-Speech, als .mp3 gespeichert (API-Schlüssel nötig)
 *  - browser → Sprachausgabe des Browsers/Webviews, live (keine Datei)
 */
import type { Sentence, Settings, Sheet, TtsEngine } from "./types";
import { audioUrl, isTauri, storeAudio, systemSay, systemVoices, type SystemVoice } from "./platform";
import { langByCode, langLabel } from "./languages";
import { t } from "./i18n";
import { openaiError, authHeader } from "./llm";

let os = "browser";
export const setOs = (name: string) => (os = name);

export function effectiveEngine(s: Settings): TtsEngine {
  if (s.tts === "system" && isTauri && os === "macos") return "system";
  if (s.tts === "openai" && s.openaiKey) return "openai";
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

export async function openaiSpeech(
  s: Settings,
  langCode: string,
  langName: string,
  text: string,
  voice?: string,
  style: "learning" | "conversation" = "learning",
): Promise<ArrayBuffer> {
  const model = s.openaiTtsModel || "gpt-4o-mini-tts";
  const res = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeader(s.openaiKey) },
    body: JSON.stringify({
      model,
      voice: voice || s.openaiVoice || "coral",
      input: text,
      // Nur die gpt-…-tts-Modelle verstehen Regieanweisungen
      ...(model.startsWith("gpt-")
        ? {
            instructions:
              style === "conversation" ? conversationInstructions(langCode, langName) : accentInstructions(langCode, langName),
          }
        : {}),
      response_format: "mp3",
    }),
  });
  if (!res.ok) throw await openaiError(res);
  return res.arrayBuffer();
}

/** Kurze Hörprobe einer OpenAI-Stimme (ohne zu speichern) */
export async function previewOpenAI(s: Settings, sheet: Sheet, voice: string): Promise<string> {
  const text = sheet.sections[0]?.sentences[0]?.target ?? langByCode(sheet.langCode)?.endonym ?? "Hello";
  const buf = await openaiSpeech(s, sheet.langCode, sheet.language, text, voice);
  return URL.createObjectURL(new Blob([buf], { type: "audio/mpeg" }));
}

/** Erzeugt die Audiodatei für einen Satz. Gibt den Dateinamen zurück (oder undefined bei „browser“). */
export async function generateAudio(s: Settings, sheet: Sheet, sentence: Sentence): Promise<string | undefined> {
  let engine = effectiveEngine(s);
  if (engine === "system") {
    const voice = sheet.voice || (await bestVoice(sheet.langCode));
    if (voice) {
      const name = `${sheet.id}_${sentence.id}.m4a`;
      await systemSay(sentence.target, voice, name);
      return name;
    }
    // Keine passende Mac-Stimme: lieber OpenAI als eine Stimme mit falschem Akzent
    if (!s.openaiKey) throw new Error(t().noVoice(langLabel(sheet.langCode, sheet.language)));
    engine = "openai";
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
