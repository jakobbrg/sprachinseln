/**
 * Sprachaufnahme mit lokalem Parakeet TDT 0.6B v3 (INT8 ONNX im Rust-Backend).
 *
 * Ablauf:
 *  1. Mikrofon über Web Audio (AudioWorklet + AnalyserNode) erfassen
 *  2. Live-Lautstärke + 5-Band-Spektrum für die Kreis-Visualisierung melden
 *  3. Pausen-Erkennung (VAD) beendet die Aufnahme im Gesprächsmodus automatisch
 *  4. In der Desktop-App für alle 25 europäischen Sprachen lokal per Parakeet transkribieren;
 *     im Browser oder bei anderen Sprachen greift automatisch OpenAI-STT als Ersatz.
 */
import type { Settings } from "./types";
import { openMicStream, transcribe } from "./speech";
import { concatInt16, downsampleTo16k, readVoiceBars, supportsParakeet, transcribeLocal } from "./stt";

export interface LiveSession {
  /** Aufnahme beenden und den endgültigen Text liefern */
  stop: () => Promise<string>;
  /** Ohne Ergebnis abbrechen */
  cancel: () => void;
}

export interface LiveOptions {
  settings: Settings;
  /** Sprache als ISO-Code (z. B. "de"), leer = automatisch */
  lang?: string;
  /** Zwischenstand während des Sprechens (bei Streaming-Fallback) */
  onText?: (text: string) => void;
  /** Lautstärke 0–1 für die Anzeige */
  onLevel?: (level: number) => void;
  /** 5 Frequenzbänder (0–1) für die schwarze Audio-Visualisierung */
  onSpectrum?: (bars: number[]) => void;
  /** Wird aufgerufen, wenn nach dem Sprechen eine Pause entsteht (für automatisches Senden) */
  onPause?: () => void;
  /** Pause in ms, nach der onPause feuert */
  pauseMs?: number;
}

/** Kleiner AudioWorklet, der die rohen Mikrofon-Samples an den Hauptthread gibt */
const WORKLET = `
class Capture extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor("si-capture", Capture);
`;

const ZERO_BARS = [0, 0, 0, 0, 0];

export async function startLive(o: LiveOptions): Promise<LiveSession> {
  const stream = await openMicStream();
  const useLocal = supportsParakeet(o.lang);

  // Ersatz-Recorder für Browser / nicht-europäische Sprachen / Fallback falls Modell noch lädt
  const canRecordBlob = typeof MediaRecorder !== "undefined";
  const mime = canRecordBlob
    ? ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((m) => MediaRecorder.isTypeSupported?.(m))
    : undefined;
  const recorder = canRecordBlob ? new MediaRecorder(stream, mime ? { mimeType: mime } : undefined) : null;
  const blobChunks: Blob[] = [];
  if (recorder) {
    recorder.ondataavailable = (e) => e.data.size && blobChunks.push(e.data);
    recorder.start(250);
  }

  // Mikrofon → AudioWorklet (PCM 16 kHz) + AnalyserNode (Echtzeit-Spektrum)
  const ctx = new AudioContext();
  const workletUrl = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
  await ctx.audioWorklet.addModule(workletUrl);
  URL.revokeObjectURL(workletUrl);

  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 128;
  analyser.smoothingTimeConstant = 0.68;
  const node = new AudioWorkletNode(ctx, "si-capture");
  source.connect(analyser);
  source.connect(node);

  const pcmChunks: Int16Array[] = [];
  let speechMs = 0;
  let lastLoud = performance.now();
  let pauseFired = false;
  const pauseMs = o.pauseMs ?? 1350;

  let released = false;
  let raf = 0;
  const freqBuf = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));

  if (o.onSpectrum || o.onLevel) {
    const tick = () => {
      if (released) return;
      const { level, bars } = readVoiceBars(analyser, freqBuf, 1.45);
      o.onLevel?.(level);
      o.onSpectrum?.(bars);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }

  node.port.onmessage = (e: MessageEvent<Float32Array>) => {
    const frame = e.data;
    if (useLocal) {
      pcmChunks.push(downsampleTo16k(frame, ctx.sampleRate));
    }

    // Lautstärke + Stille-Erkennung (VAD)
    let sum = 0;
    for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
    const rms = Math.sqrt(sum / frame.length);
    const frameMs = (frame.length / ctx.sampleRate) * 1000;
    const now = performance.now();
    if (rms > 0.018) {
      speechMs += frameMs;
      lastLoud = now;
    } else if (speechMs >= 220 && !pauseFired && o.onPause && now - lastLoud > pauseMs) {
      pauseFired = true;
      o.onPause();
    }
  };

  const release = () => {
    if (released) return;
    released = true;
    cancelAnimationFrame(raf);
    node.port.onmessage = null;
    source.disconnect();
    analyser.disconnect();
    node.disconnect();
    ctx.close().catch(() => {});
    stream.getTracks().forEach((tr) => tr.stop());
    o.onLevel?.(0);
    o.onSpectrum?.(ZERO_BARS);
  };

  const stopRecorder = (): Promise<Blob | null> =>
    new Promise((resolve) => {
      if (!recorder) return resolve(null);
      if (recorder.state === "inactive") return resolve(new Blob(blobChunks, { type: recorder.mimeType }));
      recorder.onstop = () => resolve(new Blob(blobChunks, { type: recorder.mimeType }));
      recorder.stop();
    });

  return {
    async stop() {
      release();
      const blob = await stopRecorder();

      if (useLocal) {
        const pcm = concatInt16(pcmChunks);
        // Mindestens ~0,25 s Aufnahme und spürbare Sprache
        if (pcm.length < 4000) return "";
        try {
          const text = await transcribeLocal(pcm);
          if (text) o.onText?.(text);
          return text;
        } catch (err) {
          // Falls Parakeet noch nicht fertig geladen ist und ein OpenAI-Schlüssel da ist → sanfter Ersatz
          if (o.settings.openaiKey.trim() && blob) {
            return transcribe(o.settings, blob, o.lang, o.onText);
          }
          throw err;
        }
      }

      if (!blob) return "";
      return transcribe(o.settings, blob, o.lang, o.onText);
    },
    cancel() {
      release();
      if (recorder && recorder.state !== "inactive") recorder.stop();
    },
  };
}
