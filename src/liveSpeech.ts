/**
 * Live-Spracherkennung fürs Gespräch:
 *  - Primär: eingebaute Web Speech API (SpeechRecognition / webkitSpeechRecognition)
 *    → 0 MB Download, 0 €, echte Live-Wörter während des Sprechens (~50 ms)
 *    → parallel Web Audio AnalyserNode für die lebendige Cyan-Welle
 *  - Fallback (z. B. Firefox): bestehende Parakeet-/Cloud-Aufnahme aus live.ts
 */
import type { Settings } from "./types";
import { langByCode } from "./languages";
import { openMicStream } from "./speech";
import { readVoiceBars } from "./stt";
import { startLive, type LiveSession } from "./live";

interface SpeechRecEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      0: { transcript: string };
    };
  };
}

interface SpeechRecLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecCtor = new () => SpeechRecLike;

function getSpeechRecCtor(): SpeechRecCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecCtor;
    webkitSpeechRecognition?: SpeechRecCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const hasNativeSpeechRecognition = (): boolean => !!getSpeechRecCtor();

export interface StreamVoiceOptions {
  settings: Settings;
  /** ISO-Sprachcode (z. B. "de", "en") */
  lang?: string;
  /** Wird laufend beim Sprechen mit dem aktuellen Gesamttext (final + interim) aufgerufen */
  onLiveText: (text: string, isFinal: boolean) => void;
  /** Wird beim allerersten Sprachlaut ausgelöst (für sofortiges Barge-In) */
  onSpeechStart?: () => void;
  /** Wird nach einer entspannten Sprechpause ausgelöst – liefert den fertigen Text */
  onUtteranceDone: (text: string) => void;
  /** Lautstärke 0–1 */
  onLevel?: (level: number) => void;
  /** 5 Frequenzbänder 0–1 */
  onSpectrum?: (bars: number[]) => void;
  /** Dauer der Denkpause in ms, bevor ein Satz abgeschlossen wird */
  pauseMs?: number;
}

export interface StreamVoiceSession {
  /** Aktuell gesprochenen Text sofort abschließen und zurückgeben (ohne Stoppen oder mit Stoppen) */
  flush: () => string;
  /** Komplette Aufnahme sauber beenden */
  stop: () => void;
  /** Laufenden Puffer leeren (z. B. nachdem ein Text abgeschickt wurde) */
  clearBuffer: () => void;
}

const ZERO_BARS = [0, 0, 0, 0, 0];

/**
 * Startet eine durchgehende Live-Sprachsession.
 * Nutzt wenn möglich die 0-MB Web Speech API für sofortiges Wort-für-Wort-Streaming;
 * fällt sonst unsichtbar auf `startLive` (Parakeet / Cloud) zurück.
 */
export async function startStreamVoice(o: StreamVoiceOptions): Promise<StreamVoiceSession> {
  const Ctor = getSpeechRecCtor();
  const pauseMs = o.pauseMs ?? 2000;

  if (!Ctor) {
    // Fallback für Browser ohne SpeechRecognition (z. B. Firefox)
    let active = true;
    let currentSess: LiveSession | null = null;
    let liveBuf = "";
    let speechNotified = false;

    const launchFallbackTurn = async () => {
      if (!active) return;
      liveBuf = "";
      speechNotified = false;
      currentSess = await startLive({
        settings: o.settings,
        lang: o.lang,
        pauseMs,
        onLevel: (lvl) => {
          o.onLevel?.(lvl);
          if (lvl > 0.16 && !speechNotified) {
            speechNotified = true;
            o.onSpeechStart?.();
          }
        },
        onSpectrum: o.onSpectrum,
        onText: (txt) => {
          liveBuf = txt;
          o.onLiveText(txt, false);
        },
        onPause: async () => {
          const s = currentSess;
          currentSess = null;
          if (!s || !active) return;
          try {
            const finalText = (await s.stop()).trim();
            if (active && finalText) {
              o.onLiveText(finalText, true);
              o.onUtteranceDone(finalText);
            }
          } catch {
            /* ignorieren */
          }
          if (active) {
            launchFallbackTurn().catch(() => {});
          }
        },
      });
    };

    await launchFallbackTurn();
    return {
      flush: () => {
        const txt = liveBuf.trim();
        liveBuf = "";
        return txt;
      },
      clearBuffer: () => {
        liveBuf = "";
      },
      stop: () => {
        active = false;
        currentSess?.cancel();
        currentSess = null;
        o.onLevel?.(0);
        o.onSpectrum?.(ZERO_BARS);
      },
    };
  }

  // ---- Primärweg: Web Speech API + Web Audio Welle (0 MB, ~50 ms Live-Wörter)
  let stopped = false;
  let finalText = "";
  let interimText = "";
  let silenceTimer: ReturnType<typeof setTimeout> | null = null;
  let notifiedSpeech = false;

  // Mikrofon-Pegel für die leuchtende Cyan-Welle (optional – falls blockiert, läuft SpeechRecognition trotzdem)
  let stream: MediaStream | null = null;
  let ctx: AudioContext | null = null;
  let raf = 0;

  try {
    stream = await openMicStream();
    const AudioCtor =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new AudioCtor();
    if (ctx.state === "suspended") await ctx.resume().catch(() => {});
    const src = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 128;
    analyser.smoothingTimeConstant = 0.68;
    src.connect(analyser);
    const freqBuf = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    const tick = () => {
      if (stopped) return;
      const { level, bars } = readVoiceBars(analyser, freqBuf, 1.45);
      o.onLevel?.(level);
      o.onSpectrum?.(bars);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  } catch {
    /* Mikrofon-Pegel optional, SpeechRecognition übernimmt */
  }

  const rec = new Ctor();
  const locale = (o.lang && langByCode(o.lang)?.locale) || o.lang || "de-DE";
  rec.lang = locale;
  rec.continuous = true;
  rec.interimResults = true;
  rec.maxAlternatives = 1;

  const combined = () => [finalText.trim(), interimText.trim()].filter(Boolean).join(" ").trim();

  const clearTimer = () => {
    if (silenceTimer) {
      clearTimeout(silenceTimer);
      silenceTimer = null;
    }
  };

  const commitIfAny = () => {
    clearTimer();
    const txt = combined();
    if (!txt) return;
    finalText = "";
    interimText = "";
    notifiedSpeech = false;
    o.onLiveText(txt, true);
    o.onUtteranceDone(txt);
  };

  const scheduleCommit = () => {
    clearTimer();
    silenceTimer = setTimeout(commitIfAny, pauseMs);
  };

  rec.onresult = (ev) => {
    if (stopped) return;
    let newFinal = "";
    let newInterim = "";
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const r = ev.results[i];
      const t = r[0]?.transcript ?? "";
      if (r.isFinal) newFinal += (newFinal ? " " : "") + t.trim();
      else newInterim += (newInterim ? " " : "") + t.trim();
    }
    if (newFinal) {
      finalText = [finalText.trim(), newFinal.trim()].filter(Boolean).join(" ");
    }
    interimText = newInterim.trim();

    const txt = combined();
    if (txt) {
      if (!notifiedSpeech) {
        notifiedSpeech = true;
        o.onSpeechStart?.();
      }
      o.onLiveText(txt, false);
      scheduleCommit();
    }
  };

  rec.onerror = (ev) => {
    // "no-speech" und "aborted" sind normal bei langen Pausen – leise weiterlaufen lassen
    if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
      stopped = true;
    }
  };

  rec.onend = () => {
    if (stopped) return;
    // Safari/iOS beendet SpeechRecognition nach Pausen oft von selbst → nahtlos neu starten
    setTimeout(() => {
      if (stopped) return;
      try {
        rec.start();
      } catch {
        /* bereits gestartet */
      }
    }, 120);
  };

  try {
    rec.start();
  } catch {
    /* ignorieren */
  }

  return {
    flush: () => {
      clearTimer();
      const txt = combined();
      finalText = "";
      interimText = "";
      notifiedSpeech = false;
      return txt;
    },
    clearBuffer: () => {
      clearTimer();
      finalText = "";
      interimText = "";
      notifiedSpeech = false;
    },
    stop: () => {
      if (stopped) return;
      stopped = true;
      clearTimer();
      cancelAnimationFrame(raf);
      try {
        rec.onend = null;
        rec.onresult = null;
        rec.abort();
      } catch {
        /* ignorieren */
      }
      ctx?.close().catch(() => {});
      stream?.getTracks().forEach((tr) => tr.stop());
      o.onLevel?.(0);
      o.onSpectrum?.(ZERO_BARS);
    },
  };
}
