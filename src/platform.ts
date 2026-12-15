/**
 * Plattform-Schicht: In der Desktop-App (Tauri) laufen Speicher, Audio und die
 * KI-CLIs über das Rust-Backend. Im normalen Browser (npm run dev) wird auf
 * localStorage + IndexedDB ausgewichen; dort gehen nur API-Schlüssel.
 */
import { invoke } from "@tauri-apps/api/core";
import type { AppData } from "./types";
import { emptyData, defaultSettings } from "./types";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const LS_KEY = "sprachinseln-data";

export async function loadData(): Promise<AppData> {
  let raw: string | null = null;
  if (isTauri) raw = await invoke<string | null>("load_data");
  else raw = localStorage.getItem(LS_KEY);
  if (!raw) return emptyData();
  try {
    const parsed = JSON.parse(raw) as AppData;
    return { ...emptyData(), ...parsed, settings: { ...defaultSettings, ...parsed.settings } };
  } catch {
    return emptyData();
  }
}

export async function saveData(data: AppData): Promise<void> {
  const json = JSON.stringify(data);
  if (isTauri) await invoke("save_data", { json });
  else localStorage.setItem(LS_KEY, json);
}

export async function dataLocation(): Promise<string> {
  return isTauri ? invoke<string>("data_location") : "Browser-Speicher (localStorage)";
}

export async function osName(): Promise<string> {
  return isTauri ? invoke<string>("platform") : "browser";
}

// ------------------------------------------------------------ Audio-Ablage

function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("sprachinseln-audio", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("audio");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbOp<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const req = fn(db.transaction("audio", mode).objectStore("audio"));
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
  });
}

export function bufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

export async function storeAudio(name: string, data: ArrayBuffer): Promise<void> {
  if (isTauri) await invoke("save_audio", { name, base64: bufferToBase64(data) });
  else await idbOp("readwrite", (s) => s.put(data, name));
}

const urlCache = new Map<string, string>();

export async function audioUrl(name: string): Promise<string> {
  const cached = urlCache.get(name);
  if (cached) return cached;
  const buf: ArrayBuffer | undefined = isTauri
    ? await invoke<ArrayBuffer>("read_audio", { name })
    : await idbOp<ArrayBuffer | undefined>("readonly", (s) => s.get(name));
  if (!buf) throw new Error("Audiodatei fehlt");
  const type = name.endsWith(".mp3") ? "audio/mpeg" : name.endsWith(".wav") ? "audio/wav" : "audio/mp4";
  const url = URL.createObjectURL(new Blob([buf], { type }));
  urlCache.set(name, url);
  return url;
}

export async function deleteAudio(names: string[]): Promise<void> {
  names.forEach((n) => {
    const u = urlCache.get(n);
    if (u) URL.revokeObjectURL(u);
    urlCache.delete(n);
  });
  if (!names.length) return;
  if (isTauri) await invoke("delete_audio", { names });
  else for (const n of names) await idbOp("readwrite", (s) => s.delete(n));
}

// ------------------------------------------------------------ System-TTS

export interface SystemVoice {
  name: string;
  locale: string;
}

let voiceCache: SystemVoice[] | null = null;
export async function systemVoices(): Promise<SystemVoice[]> {
  if (!isTauri) return [];
  if (!voiceCache) voiceCache = await invoke<SystemVoice[]>("list_voices");
  return voiceCache;
}

export async function systemSay(text: string, voice: string, name: string): Promise<void> {
  await invoke("tts_say", { text, voice, name });
}

// ------------------------------------------------------------ KI-CLIs

export async function runCli(
  kind: "claude" | "codex" | "agy",
  bin: string,
  model: string,
  system: string,
  prompt: string,
): Promise<string> {
  if (!isTauri) throw new Error("Die Abo-Anbindung über die CLI funktioniert nur in der Desktop-App.");
  return invoke<string>("run_cli", { kind, bin: bin || null, model: model || null, system, prompt });
}

export async function checkCli(kind: "claude" | "codex" | "agy", bin: string): Promise<string> {
  if (!isTauri) throw new Error("Nur in der Desktop-App verfügbar.");
  return invoke<string>("check_cli", { kind, bin: bin || null });
}
