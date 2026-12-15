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
  { id: "claude-cli", title: "Claude-Abo", sub: "über die Claude Code App (claude)", desktopOnly: true },
  { id: "codex-cli", title: "ChatGPT-Abo", sub: "über die Codex App (codex)", desktopOnly: true },
  { id: "anthropic-api", title: "Anthropic API-Schlüssel", sub: "bezahlt pro Nutzung" },
  { id: "openai-api", title: "OpenAI API-Schlüssel", sub: "bezahlt pro Nutzung" },
];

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
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${s.openaiKey}` },
    body: JSON.stringify({
      model: s.openaiModel || "gpt-5",
      messages: [{ role: "system", content: system }, ...messages],
    }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json?.error?.message ?? `OpenAI-Fehler ${res.status}`);
  return String(json.choices?.[0]?.message?.content ?? "").trim();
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
