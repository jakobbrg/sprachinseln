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
import { openMicStream, pickRecorderMime, transcribe } from "./speech";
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

  // Ersatz-Recorder für Browser / iPhone / nicht-europäische Sprachen / Fallback falls Modell noch lädt
  const canRecordBlob = typeof MediaRecorder !== "undefined";
  const mime = pickRecorderMime();
  const recorder = canRecordBlob ? new MediaRecorder(stream, mime ? { mimeType: mime } : undefined) : null;
  const isSafari = typeof navigator !== "undefined" && /Safari/.test(navigator.userAgent) && !/Chrome|Chromium/.test(navigator.userAgent);
  const blobChunks: Blob[] = [];
  if (recorder) {
    recorder.ondataavailable = (e) => e.data.size && blobChunks.push(e.data);
    recorder.start(250);
  }

  // Mikrofon → AnalyserNode (Echtzeit-Spektrum & VAD); AudioWorklet nur in der Desktop-App für lokales Parakeet nötig
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctor();
  if (ctx.state === "suspended") await ctx.resume().catch(() => {});

  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 128;
  analyser.smoothingTimeConstant = 0.68;
  source.connect(analyser);

  let node: AudioWorkletNode | null = null;
  const pcmChunks: Int16Array[] = [];
  let speechMs = 0;
  let lastLoud = performance.now();
  let lastTick = performance.now();
  let pauseFired = false;
  const pauseMs = o.pauseMs ?? 1350;

  const updateVad = (rms: number, dtMs: number) => {
    const now = performance.now();
    if (rms > 0.018) {
      speechMs += dtMs;
      lastLoud = now;
    } else if (speechMs >= 220 && !pauseFired && o.onPause && now - lastLoud > pauseMs) {
      pauseFired = true;
      o.onPause();
    }
  };

  if (useLocal && ctx.audioWorklet) {
    const workletUrl = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
    await ctx.audioWorklet.addModule(workletUrl);
    URL.revokeObjectURL(workletUrl);
    node = new AudioWorkletNode(ctx, "si-capture");
    source.connect(node);
    node.port.onmessage = (e: MessageEvent<Float32Array>) => {
      const frame = e.data;
      pcmChunks.push(downsampleTo16k(frame, ctx.sampleRate));
      let sum = 0;
      for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
      updateVad(Math.sqrt(sum / frame.length), (frame.length / ctx.sampleRate) * 1000);
    };
  }

  let released = false;
  let raf = 0;
  const freqBuf = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
  const timeBuf = new Uint8Array(new ArrayBuffer(analyser.fftSize));

  if (o.onSpectrum || o.onLevel || (!node && o.onPause)) {
    const tick = () => {
      if (released) return;
      if (o.onSpectrum || o.onLevel) {
        const { level, bars } = readVoiceBars(analyser, freqBuf, 1.45);
        o.onLevel?.(level);
        o.onSpectrum?.(bars);
      }
      if (!node && o.onPause) {
        const now = performance.now();
        const dt = Math.min(100, now - lastTick);
        lastTick = now;
        analyser.getByteTimeDomainData(timeBuf);
        let sum = 0;
        for (let i = 0; i < timeBuf.length; i++) {
          const v = (timeBuf[i] - 128) / 128;
          sum += v * v;
        }
        updateVad(Math.sqrt(sum / timeBuf.length), dt);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }

  const release = () => {
    if (released) return;
    released = true;
    cancelAnimationFrame(raf);
    if (node) {
      node.port.onmessage = null;
      node.disconnect();
    }
    source.disconnect();
    analyser.disconnect();
    ctx.close().catch(() => {});
    stream.getTracks().forEach((tr) => tr.stop());
    o.onLevel?.(0);
    o.onSpectrum?.(ZERO_BARS);
  };

  const stopRecorder = (): Promise<Blob | null> =>
    new Promise((resolve) => {
      if (!recorder) return resolve(null);
      const blobType = recorder.mimeType || mime || (isSafari ? "audio/mp4" : "audio/webm");
      if (recorder.state === "inactive") return resolve(new Blob(blobChunks, { type: blobType }));
      recorder.onstop = () => resolve(new Blob(blobChunks, { type: blobType }));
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
          // Falls Parakeet noch nicht fertig geladen ist und ein API-Schlüssel da ist → sanfter Ersatz
          if ((o.settings.openaiKey.trim() || o.settings.geminiKey.trim()) && blob) {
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
