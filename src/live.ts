/**
 * Live-Mitschrift: Während die Person spricht, erscheint der Text sofort.
 *
 * Weg 1 (bevorzugt): OpenAI Realtime-Transkription mit `gpt-live-transcribe`
 *   1. kurzlebigen Schlüssel holen   POST /v1/realtime/client_secrets
 *   2. WebSocket öffnen              wss://api.openai.com/v1/realtime?intent=transcription
 *   3. Mikrofon als PCM16 / 24 kHz in kleinen Stücken senden (input_audio_buffer.append)
 *   4. Text-Stücke kommen als conversation.item.input_audio_transcription.delta zurück
 *
 * Weg 2 (Ersatz, falls die Live-Verbindung nicht klappt): Die Aufnahme läuft parallel mit
 * und wird am Ende mit `gpt-transcribe` (gestreamt) in Text umgewandelt.
 */
import type { Settings } from "./types";
import { authHeader } from "./llm";
import { bufferToBase64, isTauri, osName } from "./platform";
import { invoke } from "@tauri-apps/api/core";
import { transcribe } from "./speech";
import { t } from "./i18n";

const RATE = 24000; // Realtime erwartet PCM16 mit 24 kHz
const LIVE_MODEL = "gpt-live-transcribe";

export interface LiveSession {
  /** Aufnahme beenden und den endgültigen Text liefern */
  stop: () => Promise<string>;
  /** Ohne Ergebnis abbrechen */
  cancel: () => void;
}

export interface LiveOptions {
  settings: Settings;
  /** Sprache als ISO-Code (verbessert die Erkennung), leer = automatisch */
  lang?: string;
  /** Wird bei jedem neuen Textstück mit dem bisherigen Gesamttext aufgerufen */
  onText: (text: string) => void;
  /** Lautstärke 0–1 für die Anzeige */
  onLevel?: (level: number) => void;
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

/** Kurzlebigen Schlüssel für die Live-Verbindung holen (der echte Schlüssel verlässt den Rechner nicht im WebSocket) */
async function clientSecret(s: Settings, lang?: string): Promise<string> {
  const transcription: Record<string, unknown> = { model: LIVE_MODEL };
  if (lang) transcription.languages = [lang];
  const bodies = [
    {
      expires_after: { anchor: "created_at", seconds: 600 },
      session: {
        type: "transcription",
        audio: { input: { format: { type: "audio/pcm", rate: RATE }, transcription, noise_reduction: { type: "near_field" }, turn_detection: null } },
      },
    },
    // Minimalform laut Anleitung, falls die ausführliche abgelehnt wird
    { session: { type: "transcription", audio: { input: { transcription: { model: LIVE_MODEL } } } } },
  ];
  let last = "";
  for (const body of bodies) {
    const res = await fetch("https://api.openai.com/v1/realtime/client_secrets", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeader(s.openaiKey) },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) {
      const value = json.value ?? json.client_secret?.value;
      if (value) return value;
    }
    last = json?.error?.message ?? `HTTP ${res.status}`;
  }
  throw new Error(last);
}

/** Float32-Samples (beliebige Rate) → PCM16 mit 24 kHz */
function toPcm16(samples: Float32Array, fromRate: number): Int16Array {
  const ratio = fromRate / RATE;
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

export async function startLive(o: LiveOptions): Promise<LiveSession> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error(t().micUnsupported);
  // Schlüssel parallel zum Mikrofon anfordern, damit es schneller losgeht
  const secretPromise = clientSecret(o.settings, o.lang).catch((e) => {
    console.warn("Live-Transkription nicht verfügbar:", e);
    return null;
  });

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
  } catch {
    // In der Mac-App gleich die Mikrofon-Seite der Systemeinstellungen öffnen
    if (isTauri && (await osName()) === "macos") {
      await invoke("open_mic_settings").catch(() => {});
      throw new Error(t().micDeniedMac);
    }
    throw new Error(t().micDenied);
  }

  // --- Ersatz-Aufnahme läuft immer mit
  const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((m) => MediaRecorder.isTypeSupported?.(m));
  const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  recorder.start(250);

  // --- Mikrofon → PCM
  const ctx = new AudioContext();
  const workletUrl = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
  await ctx.audioWorklet.addModule(workletUrl);
  URL.revokeObjectURL(workletUrl);
  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, "si-capture");
  source.connect(node);

  // --- Live-Verbindung
  let ws: WebSocket | null = null;
  let liveFailed = false;
  const pending: string[] = []; // Audio, das vor dem Verbindungsaufbau anfiel
  const texts = new Map<string, string>();
  const order: string[] = [];
  const done = new Set<string>();
  let finishWait: (() => void) | null = null;

  const fullText = () =>
    order
      .map((id) => texts.get(id) ?? "")
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();

  const handle = (ev: MessageEvent) => {
    let msg: { type?: string; item_id?: string; delta?: string; transcript?: string; error?: { message?: string } };
    try {
      msg = JSON.parse(String(ev.data));
    } catch {
      return;
    }
    const id = msg.item_id ?? "_";
    if (msg.type === "conversation.item.input_audio_transcription.delta" && msg.delta) {
      if (!texts.has(id)) order.push(id);
      texts.set(id, (texts.get(id) ?? "") + msg.delta);
      o.onText(fullText());
    } else if (msg.type === "conversation.item.input_audio_transcription.completed") {
      if (!texts.has(id)) order.push(id);
      texts.set(id, msg.transcript ?? texts.get(id) ?? "");
      done.add(id);
      o.onText(fullText());
      finishWait?.();
    } else if (msg.type === "error" || msg.type === "conversation.item.input_audio_transcription.failed") {
      console.warn("Live-Transkription:", msg.error?.message);
      if (!fullText()) liveFailed = true;
      finishWait?.();
    }
  };

  secretPromise.then((secret) => {
    if (!secret) {
      liveFailed = true;
      return;
    }
    const socket = new WebSocket("wss://api.openai.com/v1/realtime?intent=transcription", [
      "realtime",
      `openai-insecure-api-key.${secret.trim()}`,
    ]);
    socket.onopen = () => {
      const transcription: Record<string, unknown> = { model: LIVE_MODEL };
      if (o.lang) transcription.languages = [o.lang];
      socket.send(
        JSON.stringify({
          type: "session.update",
          session: { type: "transcription", audio: { input: { format: { type: "audio/pcm", rate: RATE }, transcription, turn_detection: null } } },
        }),
      );
      for (const a of pending.splice(0)) socket.send(a);
    };
    socket.onmessage = handle;
    socket.onerror = () => {
      if (!fullText()) liveFailed = true;
      finishWait?.();
    };
    socket.onclose = () => finishWait?.();
    ws = socket;
  });

  // --- Audio in ~100-ms-Stücken senden, Lautstärke und Pausen messen
  let buf: Float32Array[] = [];
  let bufLen = 0;
  const chunkSamples = Math.round(ctx.sampleRate / 10);
  let heardSpeech = false;
  let lastLoud = performance.now();
  let pauseFired = false;
  const pauseMs = o.pauseMs ?? 1600;

  node.port.onmessage = (e: MessageEvent<Float32Array>) => {
    const frame = e.data;
    let sum = 0;
    for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
    const rms = Math.sqrt(sum / frame.length);
    o.onLevel?.(Math.min(1, rms * 8));
    const now = performance.now();
    if (rms > 0.02) {
      heardSpeech = true;
      lastLoud = now;
    } else if (heardSpeech && !pauseFired && o.onPause && now - lastLoud > pauseMs) {
      pauseFired = true;
      o.onPause();
    }

    buf.push(frame);
    bufLen += frame.length;
    if (bufLen < chunkSamples) return;
    const joined = new Float32Array(bufLen);
    let off = 0;
    for (const f of buf) {
      joined.set(f, off);
      off += f.length;
    }
    buf = [];
    bufLen = 0;
    const pcm = toPcm16(joined, ctx.sampleRate);
    const msg = JSON.stringify({ type: "input_audio_buffer.append", audio: bufferToBase64(pcm.buffer as ArrayBuffer) });
    if (ws?.readyState === WebSocket.OPEN) ws.send(msg);
    else if (!liveFailed && pending.length < 600) pending.push(msg);
  };

  const release = () => {
    node.port.onmessage = null;
    source.disconnect();
    node.disconnect();
    ctx.close().catch(() => {});
    stream.getTracks().forEach((tr) => tr.stop());
  };

  const stopRecorder = () =>
    new Promise<Blob>((resolve) => {
      if (recorder.state === "inactive") return resolve(new Blob(chunks, { type: recorder.mimeType }));
      recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType }));
      recorder.stop();
    });

  return {
    async stop() {
      release();
      const blob = await stopRecorder();
      // Live-Weg: Rest abschließen und auf den letzten Text warten
      const socket = ws as WebSocket | null;
      if (!liveFailed && socket?.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: "input_audio_buffer.commit" }));
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 4000);
          finishWait = () => {
            // Fertig, sobald alle angefangenen Abschnitte abgeschlossen sind
            if (order.length && order.every((id) => done.has(id))) {
              clearTimeout(timer);
              resolve();
            }
          };
          finishWait();
        });
        socket.close();
      }
      const live = fullText();
      if (live && !liveFailed) return live;
      // Ersatz-Weg: Aufnahme als Datei umwandeln (Text erscheint gestreamt)
      return transcribe(o.settings, blob, o.lang, o.onText);
    },
    cancel() {
      release();
      if (recorder.state !== "inactive") recorder.stop();
      (ws as WebSocket | null)?.close();
    },
  };
}
