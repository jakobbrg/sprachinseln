/**
 * Einheitliche KI-Schnittstelle für alle Wege:
 *  - gemini-api   → Google Gemini API-Schlüssel (Text + 130+ Sprachen TTS + STT)
 *  - openai-api   → OpenAI API-Schlüssel (Text + Audio + STT)
 *  - anthropic-api→ Anthropic API-Schlüssel (Text)
 *  - agy-cli      → Antigravity CLI (nutzt das Google-/Antigravity-Abo)
 *  - claude-cli   → Claude Code CLI (nutzt das Claude Pro/Max-Abo)
 *  - codex-cli    → OpenAI Codex CLI (nutzt das ChatGPT Plus/Pro-Abo)
 */
import Anthropic from "@anthropic-ai/sdk";
import type { ChatMsg, Settings } from "./types";
import { runCli } from "./platform";
import { t } from "./i18n";

export const PROVIDERS: { id: Settings["provider"]; title: string; sub: string; desktopOnly?: boolean }[] = [
  { id: "gemini-api", title: "Google Gemini API", sub: "Free Tier or pay per use · Text + Audio" },
  { id: "openai-api", title: "OpenAI API key", sub: "pay per use · Text + Audio" },
  { id: "anthropic-api", title: "Anthropic API key", sub: "pay per use · Text only" },
  { id: "agy-cli", title: "Antigravity subscription", sub: "via Antigravity CLI (agy)", desktopOnly: true },
  { id: "claude-cli", title: "Claude subscription", sub: "via Claude Code (claude)", desktopOnly: true },
  { id: "codex-cli", title: "ChatGPT subscription", sub: "via Codex (codex)", desktopOnly: true },
];

export const GEMINI_MODELS = [
  "gemini-4-hydrogen",
  "gemini-4-neon",
  "gemini-4-carbon",
  "gemini-3.5-flash-lite",
] as const;

const OPENAI = "https://api.openai.com/v1";
export const GEMINI_INTERACTIONS = "https://generativelanguage.googleapis.com/v1beta/interactions";
export const GEMINI_API_REVISION = "2026-05-20";

/** Gemini API-Schlüssel säubern (Zeilenumbrüche, Anführungszeichen, Präfix entfernen) */
export function cleanGeminiKey(raw: string): string {
  return raw
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, "")
    .replace(/^GEMINI_API_KEY\s*=\s*/i, "")
    .replace(/[\s"'`„“”‘’]/g, "");
}

/** Verständliche Fehlermeldung für typische Gemini-API-Antworten */
export async function geminiError(res: Response): Promise<Error> {
  let msg = "";
  try {
    const json = await res.json();
    msg = json?.error?.message ?? json?.message ?? "";
  } catch {
    /* kein JSON */
  }
  if (res.status === 400 && /api[_ ]?key/i.test(msg)) return new Error(t().errGeminiKey);
  if (res.status === 401 || res.status === 403) return new Error(msg ? `${t().errGeminiKey} (${msg})` : t().errGeminiKey);
  if (res.status === 429) return new Error(t().errGeminiQuota);
  return new Error(`Gemini ${res.status}: ${msg || res.statusText}`);
}

/**
 * Schlüssel säubern: Beim Kopieren landen oft Zeilenumbrüche, Leerzeichen, Anführungszeichen,
 * unsichtbare Zeichen oder ein Präfix wie „OPENAI_API_KEY=“ bzw. „Bearer “ mit im Feld.
 */
export function cleanKey(raw: string): string {
  let k = raw.replace(/[\u200B-\u200D\u2060\uFEFF]/g, "").replace(/[\s"'`„“”‘’]/g, "");
  const i = k.indexOf("sk-");
  if (i > 0) k = k.slice(i);
  return k;
}

const authHeader = (key: string) => ({ Authorization: `Bearer ${cleanKey(key)}` });

/** Fehler, weil der Schlüssel gültig ist, aber eingeschränkte Rechte hat */
const isScopeError = (status: number, msg: string) =>
  (status === 401 || status === 403) && /scope|permission|insufficient|not allowed|restricted/i.test(msg);

/** Verständliche Fehlermeldung für typische OpenAI-Antworten */
export async function openaiError(res: Response): Promise<Error> {
  let msg = "";
  let code = "";
  try {
    const err = (await res.json())?.error;
    msg = err?.message ?? "";
    code = err?.code ?? "";
  } catch {
    /* kein JSON */
  }
  if (isScopeError(res.status, msg)) return new Error(`${t().errScope}\n(OpenAI: ${msg})`);
  if (res.status === 401 && (code === "invalid_api_key" || /incorrect api key/i.test(msg))) return new Error(t().errKey);
  if (res.status === 429) return new Error(/quota|billing|credit/i.test(msg) ? t().errQuota : t().errRate);
  if (res.status === 404 && /model/i.test(msg)) return new Error(`${t().errModel} (${msg})`);
  // Alles andere wörtlich anzeigen, damit man die Ursache sieht
  return new Error(`OpenAI ${res.status}: ${msg || res.statusText}`);
}

/** Modelle, die sich zum Schreiben eignen, in Reihenfolge der Empfehlung */
const PREFERRED = [/^gpt-5\.\d+$/, /^gpt-5$/, /^gpt-5\.\d+-mini$/, /^gpt-5-mini$/, /^gpt-4\.1$/, /^gpt-4o$/];

export function isChatModel(id: string): boolean {
  return /^(gpt-|o\d|chatgpt-)/.test(id) && !/(audio|realtime|tts|transcribe|image|search|embedding|instruct|codex|-\d{4}-\d{2}-\d{2}$)/.test(id);
}

/** Bestes Sprachausgabe-Modell: gpt-…-tts oder gpt-audio-… vor tts-1-hd/tts-1 */
export function bestTtsModel(all: string[]): string {
  const gpt = all.filter((id) => /^gpt-.*tts/.test(id) && !/-\d{4}-\d{2}-\d{2}$/.test(id));
  gpt.sort((a, b) => Number(/mini/.test(a)) - Number(/mini/.test(b)) || b.localeCompare(a, "en", { numeric: true }));
  if (gpt[0]) return gpt[0];
  const audio = all.filter((id) => /^gpt-audio/.test(id) && !/-\d{4}-\d{2}-\d{2}$/.test(id));
  audio.sort((a, b) => Number(!/mini/.test(a)) - Number(!/mini/.test(b)) || b.localeCompare(a, "en", { numeric: true }));
  return audio[0] ?? (all.includes("tts-1-hd") ? "tts-1-hd" : all.includes("tts-1") ? "tts-1" : "gpt-audio-mini");
}

/** Beste Spracherkennung für fertige Aufnahmen: gpt-transcribe (aktuell), ältere nur als Ersatz */
export function bestSttModel(all: string[]): string {
  for (const m of ["gpt-transcribe", "gpt-4o-transcribe", "gpt-4o-mini-transcribe", "whisper-1"]) if (all.includes(m)) return m;
  return "gpt-transcribe";
}

/** Falls der Schlüssel die Modellliste nicht lesen darf: diese Modelle der Reihe nach direkt ausprobieren */
const FALLBACK_MODELS = ["gpt-5.2", "gpt-5.1", "gpt-5", "gpt-5-mini", "gpt-4.1", "gpt-4o", "gpt-4o-mini"];

async function probeChatModel(key: string): Promise<string[]> {
  for (let i = 0; i < FALLBACK_MODELS.length; i++) {
    const res = await fetch(`${OPENAI}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeader(key) },
      body: JSON.stringify({ model: FALLBACK_MODELS[i], messages: [{ role: "user", content: "Hi" }], max_completion_tokens: 16 }),
    });
    if (res.ok) return FALLBACK_MODELS.slice(i);
    const err = await openaiError(res.clone());
    // Modell nicht verfügbar → nächstes probieren; alles andere ist ein echter Fehler
    if (res.status === 404 || (res.status === 400 && /model/i.test(err.message))) continue;
    throw err;
  }
  throw new Error(t().errModel);
}

/** Prüft den Schlüssel und liefert die nutzbaren Modelle (beste zuerst) plus das beste Sprachmodell. */
export async function openaiModels(key: string): Promise<{ chat: string[]; tts: string; stt: string }> {
  const res = await fetch(`${OPENAI}/models`, { headers: authHeader(key) });
  if (!res.ok) {
    const err = await openaiError(res.clone());
    let msg = "";
    try {
      msg = (await res.json())?.error?.message ?? "";
    } catch {
      /* egal */
    }
    // Eingeschränkter Schlüssel: Modellliste gesperrt, Schreiben aber evtl. erlaubt
    if (isScopeError(res.status, msg)) return { chat: await probeChatModel(key), tts: "gpt-4o-mini-tts", stt: "gpt-transcribe" };
    throw err;
  }
  const all: string[] = ((await res.json()).data ?? []).map((m: { id: string }) => m.id);
  const ids = all.filter(isChatModel);
  const rank = (id: string) => {
    const i = PREFERRED.findIndex((r) => r.test(id));
    return i < 0 ? 99 : i;
  };
  // Innerhalb gleicher Stufe die neueste Version zuerst (z. B. gpt-5.2 vor gpt-5.1)
  const chat = ids.sort((a, b) => rank(a) - rank(b) || b.localeCompare(a, "en", { numeric: true }));
  return { chat, tts: bestTtsModel(all), stt: bestSttModel(all) };
}

/** Gesprächsverlauf als Text für CLIs, die nur einen einzelnen Prompt annehmen */
function transcript(messages: ChatMsg[]): string {
  if (messages.length === 1 && messages[0].role === "user") return messages[0].content;
  const lines = messages.map((m) => `${m.role === "user" ? "LERNENDE PERSON" : "DU"}: ${m.content}`);
  return `Bisheriger Gesprächsverlauf:\n\n${lines.join("\n\n")}\n\nSchreibe jetzt deine nächste Nachricht (nur den Text, ohne „DU:“).`;
}

export { authHeader };

export async function complete(s: Settings, system: string, messages: ChatMsg[]): Promise<string> {
  switch (s.provider) {
    case "gemini-api":
      return gemini(s, system, messages);
    case "agy-cli":
      return runCli("agy", s.agyBin, s.cliModel, system, transcript(messages));
    case "claude-cli":
      return runCli("claude", s.claudeBin, s.cliModel, system, transcript(messages));
    case "codex-cli":
      return runCli("codex", s.codexBin, s.cliModel, system, transcript(messages));
    case "anthropic-api":
      return anthropic(s, system, messages);
    case "openai-api":
      return openai(s, system, messages);
  }
}

async function gemini(s: Settings, system: string, messages: ChatMsg[]): Promise<string> {
  const key = cleanGeminiKey(s.geminiKey);
  if (!key) throw new Error(t().errNoGeminiKey);
  const input = messages.map((m) => ({
    type: m.role === "user" ? "user_input" : "model_output",
    content: [{ type: "text", text: m.content }],
  }));
  const res = await fetch(GEMINI_INTERACTIONS, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": key,
      "Api-Revision": GEMINI_API_REVISION,
    },
    body: JSON.stringify({
      model: s.geminiModel || "gemini-4-hydrogen",
      system_instruction: system,
      store: false,
      input,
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
  if (!text) throw new Error(t().errEmpty);
  return text;
}

async function anthropic(s: Settings, system: string, messages: ChatMsg[]): Promise<string> {
  if (!s.anthropicKey) throw new Error("Bitte in den Einstellungen einen Anthropic API-Schlüssel eintragen.");
  const client = new Anthropic({ apiKey: s.anthropicKey, dangerouslyAllowBrowser: true });
  const model = s.anthropicModel || "claude-opus-5-5";
  // Server-seitiger Fallback, falls ein Sicherheitsfilter fälschlich ablehnt
  const withFallback = /^claude-(opus-5|sonnet-5-5|fable-5)/.test(model);
  const params = {
    model,
    max_tokens: 16000,
    system,
    messages,
    output_config: { effort: "medium" },
    ...(withFallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } : {}),
  };
  // Neuere Parameter sind evtl. noch nicht im SDK-Typ enthalten
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const res = await client.beta.messages.create(params as any);
  if (res.stop_reason === "refusal") throw new Error(t().errRefused);
  return res.content
    .map((b) => (b.type === "text" ? b.text : ""))
    .join("")
    .trim();
}

async function openai(s: Settings, system: string, messages: ChatMsg[]): Promise<string> {
  if (!s.openaiKey) throw new Error(t().errNoKey);
  const res = await fetch(`${OPENAI}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeader(s.openaiKey) },
    body: JSON.stringify({
      model: s.openaiModel || "gpt-5",
      messages: [{ role: "system", content: system }, ...messages],
    }),
  });
  if (!res.ok) throw await openaiError(res);
  const json = await res.json();
  const choice = json.choices?.[0];
  if (choice?.message?.refusal) throw new Error(t().errRefused);
  const text = String(choice?.message?.content ?? "").trim();
  if (!text) throw new Error(t().errEmpty);
  return text;
}

/** Liest einen SSE-Stream zeilenweise und liefert jedes JSON-Objekt nach `data:`. */
async function readSse(res: Response, onEvent: (ev: unknown) => void, signal?: AbortSignal): Promise<void> {
  const reader = res.body?.getReader();
  if (!reader) return;
  const dec = new TextDecoder();
  let buf = "";
  try {
    for (;;) {
      if (signal?.aborted) break;
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const raw of lines) {
        const line = raw.trim();
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        try {
          onEvent(JSON.parse(payload));
        } catch {
          /* unvollständige Zeile */
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

/**
 * Streamt die KI-Antwort Wort für Wort (SSE für Gemini, OpenAI & Anthropic; CLI als Ganzes)
 * und unterstützt sofortigen Abbruch via AbortSignal (für flüssiges Unterbrechen).
 */
export async function completeStream(
  s: Settings,
  system: string,
  messages: ChatMsg[],
  onDelta: (delta: string, full: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  if (s.provider === "gemini-api") {
    const key = cleanGeminiKey(s.geminiKey);
    if (!key) throw new Error(t().errNoGeminiKey);
    const input = messages.map((m) => ({
      type: m.role === "user" ? "user_input" : "model_output",
      content: [{ type: "text", text: m.content }],
    }));
    const res = await fetch(GEMINI_INTERACTIONS, {
      method: "POST",
      signal,
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": key,
        "Api-Revision": GEMINI_API_REVISION,
      },
      body: JSON.stringify({
        model: s.geminiModel || "gemini-4-hydrogen",
        system_instruction: system,
        store: false,
        stream: true,
        input,
      }),
    });
    if (!res.ok) throw await geminiError(res);
    let full = "";
    await readSse(
      res,
      (ev) => {
        const e = ev as { event_type?: string; delta?: { type?: string; text?: string } };
        if (e.event_type === "step.delta" && e.delta?.type === "text" && e.delta.text) {
          full += e.delta.text;
          onDelta(e.delta.text, full);
        }
      },
      signal,
    );
    if (signal?.aborted) return full.trim();
    const out = full.trim();
    if (!out) throw new Error(t().errEmpty);
    return out;
  }

  if (s.provider === "openai-api") {
    if (!s.openaiKey) throw new Error(t().errNoKey);
    const res = await fetch(`${OPENAI}/chat/completions`, {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json", ...authHeader(s.openaiKey) },
      body: JSON.stringify({
        model: s.openaiModel || "gpt-5",
        stream: true,
        messages: [{ role: "system", content: system }, ...messages],
      }),
    });
    if (!res.ok) throw await openaiError(res);
    let full = "";
    await readSse(
      res,
      (ev) => {
        const e = ev as { choices?: { delta?: { content?: string; refusal?: string } }[] };
        const piece = e.choices?.[0]?.delta?.content;
        if (piece) {
          full += piece;
          onDelta(piece, full);
        }
      },
      signal,
    );
    if (signal?.aborted) return full.trim();
    const out = full.trim();
    if (!out) throw new Error(t().errEmpty);
    return out;
  }

  if (s.provider === "anthropic-api") {
    if (!s.anthropicKey) throw new Error("Bitte in den Einstellungen einen Anthropic API-Schlüssel eintragen.");
    const client = new Anthropic({ apiKey: s.anthropicKey, dangerouslyAllowBrowser: true });
    const model = s.anthropicModel || "claude-opus-5-5";
    const withFallback = /^claude-(opus-5|sonnet-5-5|fable-5)/.test(model);
    const params = {
      model,
      max_tokens: 4096,
      system,
      messages,
      stream: true,
      output_config: { effort: "low" },
      ...(withFallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } : {}),
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const stream = (await client.beta.messages.create(params as any, { signal })) as unknown as AsyncIterable<{
      type?: string;
      delta?: { type?: string; text?: string };
    }>;
    let full = "";
    for await (const ev of stream) {
      if (signal?.aborted) break;
      if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta" && ev.delta.text) {
        full += ev.delta.text;
        onDelta(ev.delta.text, full);
      }
    }
    if (signal?.aborted) return full.trim();
    const out = full.trim();
    if (!out) throw new Error(t().errEmpty);
    return out;
  }

  // CLI-Abos (claude / codex / agy): als Ganzes holen und in einem Rutsch liefern
  const text = await complete(s, system, messages);
  if (!signal?.aborted && text) onDelta(text, text);
  return text;
}

/** Holt das erste JSON-Objekt/-Array aus einer KI-Antwort (auch mit ```-Blöcken drumherum). */
export function extractJson<T>(text: string): T {
  const cleaned = text.replace(/```(?:json)?/g, "");
  const starts = [cleaned.indexOf("["), cleaned.indexOf("{")].filter((i) => i >= 0);
  if (!starts.length) throw new Error("Die KI-Antwort enthielt kein JSON.");
  const start = Math.min(...starts);
  const close = cleaned[start] === "[" ? "]" : "}";
  const end = cleaned.lastIndexOf(close);
  return JSON.parse(cleaned.slice(start, end + 1)) as T;
}
