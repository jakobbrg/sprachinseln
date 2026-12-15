/**
 * Brücke zur lokalen Spracherkennung (NVIDIA Parakeet TDT 0.6B v3, INT8 ONNX) im Rust-Backend.
 * Das Modell wird in der Desktop-App automatisch einmalig in den App-Datenordner geladen.
 */
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { bufferToBase64, isTauri } from "./platform";

export type SttState = "missing" | "downloading" | "loading" | "ready" | "error" | "unsupported";

export interface SttStatus {
  state: SttState;
  progress: number;
  downloadedBytes: number;
  totalBytes: number;
  error?: string | null;
}

/** 25 europäische Sprachen, die NVIDIA Parakeet TDT 0.6B v3 nativ beherrscht */
const PARAKEET_LANGS = new Set([
  "bg",
  "hr",
  "cs",
  "da",
  "nl",
  "en",
  "et",
  "fi",
  "fr",
  "de",
  "el",
  "hu",
  "it",
  "lv",
  "lt",
  "mt",
  "pl",
  "pt",
  "ro",
  "ru",
  "sk",
  "sl",
  "es",
  "sv",
  "uk",
]);

export function supportsParakeet(lang?: string): boolean {
  if (!isTauri) return false;
  if (!lang) return true;
  const base = lang.toLowerCase().split(/[-_]/)[0];
  return PARAKEET_LANGS.has(base);
}

const MISSING: SttStatus = { state: "missing", progress: 0, downloadedBytes: 0, totalBytes: 0 };

export async function getSttStatus(): Promise<SttStatus> {
  if (!isTauri) return MISSING;
  return invoke<SttStatus>("stt_status");
}

export async function ensureSttModel(preload = false): Promise<SttStatus> {
  if (!isTauri) return MISSING;
  return invoke<SttStatus>("stt_ensure_model", { preload });
}

export async function onSttStatus(cb: (status: SttStatus) => void): Promise<() => void> {
  if (!isTauri) return () => {};
  return listen<SttStatus>("stt-status", (ev) => cb(ev.payload));
}

export async function transcribeLocal(pcm16k: Int16Array): Promise<string> {
  if (!isTauri) throw new Error("Lokale Spracherkennung ist nur in der Desktop-App verfügbar.");
  const bytes = new Uint8Array(pcm16k.buffer, pcm16k.byteOffset, pcm16k.byteLength);
  // Kopie als eigener ArrayBuffer für saubere Base64-Kodierung
  const copy = bytes.slice().buffer;
  return invoke<string>("stt_transcribe", { pcmBase64: bufferToBase64(copy) });
}

/** Rechnet Float32-Samples beliebiger Abtastrate auf 16 kHz PCM16 herunter. */
export function downsampleTo16k(samples: Float32Array, fromRate: number): Int16Array {
  const targetRate = 16000;
  if (fromRate === targetRate) {
    const out = new Int16Array(samples.length);
    for (let i = 0; i < samples.length; i++) {
      const c = Math.max(-1, Math.min(1, samples[i]));
      out[i] = c < 0 ? c * 0x8000 : c * 0x7fff;
    }
    return out;
  }
  const ratio = fromRate / targetRate;
  const n = Math.floor(samples.length / ratio);
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const pos = i * ratio;
    const a = Math.floor(pos);
    const b = Math.min(a + 1, samples.length - 1);
    const v = samples[a] + (samples[b] - samples[a]) * (pos - a);
    const c = Math.max(-1, Math.min(1, v));
    out[i] = c < 0 ? c * 0x8000 : c * 0x7fff;
  }
  return out;
}

export function concatInt16(chunks: Int16Array[]): Int16Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Int16Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

/** Liest 5 symmetrische Frequenzbänder (0–1) aus einem Web-Audio-AnalyserNode für die Kreis-Visualisierung. */
export function readVoiceBars(analyser: AnalyserNode, freqBuf: Uint8Array<ArrayBuffer>, gain = 1.35): { level: number; bars: number[] } {
  analyser.getByteFrequencyData(freqBuf);
  // Stimmrelevante Bins (ca. 150 Hz – 4 kHz) in 5 organische Bänder gruppieren
  const ranges: [number, number][] = [
    [1, 3],
    [3, 6],
    [6, 11],
    [11, 18],
    [18, 28],
  ];
  const raw = ranges.map(([a, b]) => {
    let sum = 0;
    const end = Math.min(b, freqBuf.length);
    for (let i = a; i < end; i++) sum += freqBuf[i];
    const avg = sum / Math.max(1, end - a) / 255;
    return Math.min(1, Math.pow(avg * gain, 0.85));
  });
  // Mitte am kräftigsten, außen etwas weicher (symmetrische Sprachwellen-Anmutung)
  const bars = [
    raw[3] * 0.78 + raw[0] * 0.22,
    raw[1] * 0.65 + raw[2] * 0.35,
    raw[2] * 0.6 + raw[0] * 0.4,
    raw[1] * 0.55 + raw[3] * 0.45,
    raw[4] * 0.75 + raw[0] * 0.25,
  ].map((v) => Math.min(1, v));
  const level = Math.min(1, (raw[0] + raw[1] + raw[2]) / 3);
  return { level, bars };
}
