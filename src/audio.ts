/**
 * Aussprache: Audiodateien erzeugen und abspielen.
 *  - system  → macOS-Systemstimmen via `say`, als .m4a gespeichert (kostenlos, offline)
 *  - openai  → OpenAI Text-to-Speech, als .mp3 gespeichert (API-Schlüssel nötig)
 *  - browser → Sprachausgabe des Browsers/Webviews, live (keine Datei)
 */
import type { Sentence, Settings, Sheet, TtsEngine } from "./types";
import { audioUrl, isTauri, storeAudio, systemSay, systemVoices, type SystemVoice } from "./platform";
import { preferredLocale } from "./languages";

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

/** Wählt die natürlichste installierte Stimme (Premium > Erweitert > Standard). */
export async function bestVoice(langCode: string): Promise<string> {
  const list = voicesFor(langCode, await systemVoices());
  const pref = preferredLocale[langCode];
  const rank = (v: SystemVoice) =>
    (/(Premium)/i.test(v.name) ? 40 : 0) +
    (/(Erweitert|Enhanced|Verbessert)/i.test(v.name) ? 30 : 0) +
    (!v.name.includes("(") ? 10 : 0) +
    (pref && v.locale === pref ? 5 : 0);
  return [...list].sort((a, b) => rank(b) - rank(a))[0]?.name ?? "";
}

/** Erzeugt die Audiodatei für einen Satz. Gibt den Dateinamen zurück (oder undefined bei „browser“). */
export async function generateAudio(s: Settings, sheet: Sheet, sentence: Sentence): Promise<string | undefined> {
  const engine = effectiveEngine(s);
  if (engine === "system") {
    const voice = sheet.voice || (await bestVoice(sheet.langCode));
    const name = `${sheet.id}_${sentence.id}.m4a`;
    await systemSay(sentence.target, voice, name);
    return name;
  }
  if (engine === "openai") {
    const res = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${s.openaiKey}` },
      body: JSON.stringify({
        model: "gpt-4o-mini-tts",
        voice: s.openaiVoice || "coral",
        input: sentence.target,
        instructions: `Sprich in perfekter, muttersprachlicher Aussprache (${sheet.language}), klar und natürlich, in ruhigem Tempo.`,
        response_format: "mp3",
      }),
    });
    if (!res.ok) throw new Error(`OpenAI-Sprachausgabe: ${res.status} ${await res.text()}`);
    const name = `${sheet.id}_${sentence.id}.mp3`;
    await storeAudio(name, await res.arrayBuffer());
    return name;
  }
  return undefined;
}

// ------------------------------------------------------------ Wiedergabe

const player = new Audio();
let token = 0;

export function stopPlayback() {
  token++;
  player.pause();
  if ("speechSynthesis" in window) speechSynthesis.cancel();
}

function speakBrowser(text: string, lang: string, rate: number, my: number): Promise<void> {
  return new Promise((resolve) => {
    if (!("speechSynthesis" in window)) return resolve();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    u.rate = rate;
    const voice = speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith(lang));
    if (voice) u.voice = voice;
    u.onend = u.onerror = () => resolve();
    if (my !== token) return resolve();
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
  player.playbackRate = rate;
  player.preservesPitch = true;
  await new Promise<void>((resolve) => {
    const done = () => {
      player.removeEventListener("ended", done);
      player.removeEventListener("pause", done);
      player.removeEventListener("error", done);
      resolve();
    };
    player.addEventListener("ended", done);
    player.addEventListener("pause", done);
    player.addEventListener("error", done);
    player.play().catch(done);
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
