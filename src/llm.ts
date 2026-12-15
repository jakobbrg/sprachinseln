/**
 * Einheitliche KI-Schnittstelle für vier Wege:
 *  - claude-cli   → Claude Code CLI (nutzt das Claude Pro/Max-Abo)
 *  - codex-cli    → OpenAI Codex CLI (nutzt das ChatGPT Plus/Pro-Abo)
 *  - anthropic-api→ Anthropic API-Schlüssel
 *  - openai-api   → OpenAI API-Schlüssel
 */
import Anthropic from "@anthropic-ai/sdk";
import type { ChatMsg, Settings } from "./types";
import { runCli } from "./platform";

export const PROVIDERS: { id: Settings["provider"]; title: string; sub: string; desktopOnly?: boolean }[] = [
  { id: "openai-api", title: "OpenAI API-Schlüssel", sub: "empfohlen · bezahlt pro Nutzung" },
  { id: "anthropic-api", title: "Anthropic API-Schlüssel", sub: "bezahlt pro Nutzung" },
  { id: "claude-cli", title: "Claude-Abo", sub: "über Claude Code (claude)", desktopOnly: true },
  { id: "codex-cli", title: "ChatGPT-Abo", sub: "über Codex (codex)", desktopOnly: true },
];

const OPENAI = "https://api.openai.com/v1";

/** Verständliche Fehlermeldung für typische OpenAI-Antworten */
export async function openaiError(res: Response): Promise<Error> {
  let msg = "";
  try {
    msg = (await res.json())?.error?.message ?? "";
  } catch {
    /* kein JSON */
  }
  if (res.status === 401) return new Error("Der OpenAI API-Schlüssel ist ungültig. Bitte prüfe ihn in den Einstellungen.");
  if (res.status === 429)
    return new Error(
      /quota|billing|credit/i.test(msg)
        ? "Dein OpenAI-Konto hat kein Guthaben mehr. Lade unter platform.openai.com → Billing Guthaben auf."
        : "OpenAI meldet zu viele Anfragen gleichzeitig. Bitte kurz warten und erneut versuchen.",
    );
  if (res.status === 404 && /model/i.test(msg))
    return new Error(`Das Modell ist für deinen Schlüssel nicht verfügbar. Wähle in den Einstellungen ein anderes. (${msg})`);
  return new Error(msg || `OpenAI-Fehler ${res.status}`);
}

/** Modelle, die sich zum Schreiben eignen, in Reihenfolge der Empfehlung */
const PREFERRED = [/^gpt-5\.\d+$/, /^gpt-5$/, /^gpt-5\.\d+-mini$/, /^gpt-5-mini$/, /^gpt-4\.1$/, /^gpt-4o$/];

export function isChatModel(id: string): boolean {
  return /^(gpt-|o\d|chatgpt-)/.test(id) && !/(audio|realtime|tts|transcribe|image|search|embedding|instruct|codex|-\d{4}-\d{2}-\d{2}$)/.test(id);
}

/** Prüft den Schlüssel und liefert die nutzbaren Modelle (beste zuerst). */
export async function openaiModels(key: string): Promise<string[]> {
  const res = await fetch(`${OPENAI}/models`, { headers: { Authorization: `Bearer ${key.trim()}` } });
  if (!res.ok) throw await openaiError(res);
  const ids: string[] = ((await res.json()).data ?? []).map((m: { id: string }) => m.id).filter(isChatModel);
  const rank = (id: string) => {
    const i = PREFERRED.findIndex((r) => r.test(id));
    return i < 0 ? 99 : i;
  };
  // Innerhalb gleicher Stufe die neueste Version zuerst (z. B. gpt-5.2 vor gpt-5.1)
  return ids.sort((a, b) => rank(a) - rank(b) || b.localeCompare(a, "en", { numeric: true }));
}

/** Gesprächsverlauf als Text für CLIs, die nur einen einzelnen Prompt annehmen */
function transcript(messages: ChatMsg[]): string {
  if (messages.length === 1 && messages[0].role === "user") return messages[0].content;
  const lines = messages.map((m) => `${m.role === "user" ? "LERNENDE PERSON" : "DU"}: ${m.content}`);
  return `Bisheriger Gesprächsverlauf:\n\n${lines.join("\n\n")}\n\nSchreibe jetzt deine nächste Nachricht (nur den Text, ohne „DU:“).`;
}

export async function complete(s: Settings, system: string, messages: ChatMsg[]): Promise<string> {
  switch (s.provider) {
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
  if (res.stop_reason === "refusal") throw new Error("Die KI hat diese Anfrage abgelehnt.");
  return res.content
    .map((b) => (b.type === "text" ? b.text : ""))
    .join("")
    .trim();
}

async function openai(s: Settings, system: string, messages: ChatMsg[]): Promise<string> {
  if (!s.openaiKey) throw new Error("Bitte in den Einstellungen einen OpenAI API-Schlüssel eintragen.");
  const res = await fetch(`${OPENAI}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${s.openaiKey.trim()}` },
    body: JSON.stringify({
      model: s.openaiModel || "gpt-5",
      messages: [{ role: "system", content: system }, ...messages],
    }),
  });
  if (!res.ok) throw await openaiError(res);
  const json = await res.json();
  const choice = json.choices?.[0];
  if (choice?.message?.refusal) throw new Error("Die KI hat diese Anfrage abgelehnt.");
  const text = String(choice?.message?.content ?? "").trim();
  if (!text) throw new Error("OpenAI hat eine leere Antwort geschickt. Bitte erneut versuchen.");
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
