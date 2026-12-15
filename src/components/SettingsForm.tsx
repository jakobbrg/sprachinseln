import { useEffect, useState } from "react";
import type { ProviderId, Settings, TtsEngine } from "../types";
import { GEMINI_MODELS, PROVIDERS, cleanGeminiKey, complete } from "../llm";
import { GEMINI_VOICES } from "../audio";
import { LANGUAGES } from "../languages";
import { checkCli, dataLocation, isTauri, osName } from "../platform";
import { t, getUiLang } from "../i18n";
import OpenAIKey from "./OpenAIKey";
import UiLangSwitch from "./UiLangSwitch";

export const OPENAI_VOICES = ["coral", "alloy", "ash", "ballad", "echo", "fable", "nova", "onyx", "sage", "shimmer", "verse"];

interface ProviderMeta {
  title: string;
  quality: string;
  price: string;
  note: string;
  badge?: "recommended" | "free";
}

const PROVIDER_META_DE: Record<ProviderId, ProviderMeta> = {
  "gemini-api": {
    title: "Google Gemini API",
    quality: "★★★★★ Sehr gut · Text & 130+ Audio-Sprachen",
    price: "Free Tier: 0 € · Paid: ca. 0,05–0,20 € / Insel",
    note: "Ein Schlüssel für alles, sehr günstig",
    badge: "recommended",
  },
  "openai-api": {
    title: "OpenAI API",
    quality: "★★★★★ Sehr gut · Text & Audio",
    price: "ca. 0,10–0,30 € / Insel (Pay-as-you-go)",
    note: "Bewährt, ein Schlüssel für alles",
  },
  "anthropic-api": {
    title: "Anthropic API (Claude)",
    quality: "★★★★★ Exzellent bei Stil & Natürlichkeit",
    price: "ca. 0,25–0,60 € / Insel (nur Text)",
    note: "Kein eigenes Audio – mit Gratis-Stimme kombinierbar",
  },
  "agy-cli": {
    title: "Antigravity-Abo",
    quality: "★★★★★ Sehr gut (über agy CLI)",
    price: "0 € extra · im Google-/Antigravity-Abo",
    note: "Nur Text – Audio kostenlos oder über API-Key",
    badge: "free",
  },
  "claude-cli": {
    title: "Claude-Abo",
    quality: "★★★★★ Exzellent (über Claude Code)",
    price: "0 € extra · im Claude Pro/Max-Abo",
    note: "Nur Text – Audio kostenlos oder über API-Key",
    badge: "free",
  },
  "codex-cli": {
    title: "ChatGPT-Abo",
    quality: "★★★★★ Sehr gut (über Codex CLI)",
    price: "0 € extra · im ChatGPT Plus/Pro-Abo",
    note: "Nur Text – Audio kostenlos oder über API-Key",
    badge: "free",
  },
};

const PROVIDER_META_EN: Record<ProviderId, ProviderMeta> = {
  "gemini-api": {
    title: "Google Gemini API",
    quality: "★★★★★ Great · Text & 130+ audio languages",
    price: "Free tier: $0 · Paid: ~$0.05–$0.20 / island",
    note: "One key for everything, very affordable",
    badge: "recommended",
  },
  "openai-api": {
    title: "OpenAI API",
    quality: "★★★★★ Great · Text & Audio",
    price: "~$0.10–$0.30 / island (pay as you go)",
    note: "Proven all-in-one key",
  },
  "anthropic-api": {
    title: "Anthropic API (Claude)",
    quality: "★★★★★ Top natural phrasing",
    price: "~$0.25–$0.60 / island (text only)",
    note: "No built-in audio — pair with free voices",
  },
  "agy-cli": {
    title: "Antigravity subscription",
    quality: "★★★★★ Great (via agy CLI)",
    price: "$0 extra · included in your plan",
    note: "Text only — use free audio or optional API key",
    badge: "free",
  },
  "claude-cli": {
    title: "Claude subscription",
    quality: "★★★★★ Top quality (via Claude Code)",
    price: "$0 extra · in Claude Pro/Max",
    note: "Text only — use free audio or optional API key",
    badge: "free",
  },
  "codex-cli": {
    title: "ChatGPT subscription",
    quality: "★★★★★ Great (via Codex CLI)",
    price: "$0 extra · in ChatGPT Plus/Pro",
    note: "Text only — use free audio or optional API key",
    badge: "free",
  },
};

const GEMINI_MODEL_LABELS: Record<string, { de: string; en: string }> = {
  "gemini-4-hydrogen": { de: "gemini-4-hydrogen (empfohlen · schnell & günstig)", en: "gemini-4-hydrogen (recommended · fast & affordable)" },
  "gemini-4-neon": { de: "gemini-4-neon (sehr stark · höhere Kosten)", en: "gemini-4-neon (very strong · higher cost)" },
  "gemini-4-carbon": { de: "gemini-4-carbon (Flaggschiff · höchste Kosten)", en: "gemini-4-carbon (flagship · highest cost)" },
  "gemini-3.5-flash-lite": { de: "gemini-3.5-flash-lite (sehr günstig & blitzschnell)", en: "gemini-3.5-flash-lite (ultra-cheap & fast)" },
};

/** Muttersprache wählen – Namen in der Sprache der Oberfläche */
export function NativeLanguageSelect({ value, onChange }: { value: Settings; onChange: (s: Settings) => void }) {
  const en = getUiLang() === "en";
  return (
    <select
      value={value.nativeCode}
      onChange={(e) => {
        const l = LANGUAGES.find((x) => x.code === e.target.value)!;
        onChange({ ...value, nativeCode: l.code, nativeLanguage: l.name });
      }}
    >
      {[...LANGUAGES]
        .sort((a, b) => (en ? a.en : a.name).localeCompare(en ? b.en : b.name))
        .map((l) => (
          <option key={l.code} value={l.code}>
            {en ? l.en : l.name} · {l.endonym}
          </option>
        ))}
    </select>
  );
}

export default function SettingsForm({ value, onChange }: { value: Settings; onChange: (s: Settings) => void }) {
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => onChange({ ...value, [k]: v });
  const [test, setTest] = useState<{ busy: boolean; msg?: string; ok?: boolean }>({ busy: false });
  const [os, setOs] = useState("browser");
  const [where, setWhere] = useState("");
  const tr = t();

  useEffect(() => {
    osName().then(setOs);
    dataLocation().then(setWhere);
  }, []);

  const runTest = async () => {
    setTest({ busy: true });
    try {
      let version = "";
      if (value.provider === "claude-cli") version = await checkCli("claude", value.claudeBin);
      if (value.provider === "codex-cli") version = await checkCli("codex", value.codexBin);
      if (value.provider === "agy-cli") version = await checkCli("agy", value.agyBin);
      const answer = await complete(value, "Reply with exactly one word: Hello", [{ role: "user", content: "Test" }]);
      setTest({ busy: false, ok: true, msg: `${tr.connected}${version ? ` (${version})` : ""} – ${tr.answer}: “${answer.slice(0, 60)}”` });
    } catch (e) {
      setTest({ busy: false, ok: false, msg: String(e).replace(/^Error: /, "") });
    }
  };

  const macSystem = isTauri && os === "macos";
  const de = getUiLang() === "de";
  const providerMeta = (id: ProviderId) => (de ? PROVIDER_META_DE[id] : PROVIDER_META_EN[id]);
  const activeTextMeta = providerMeta(value.provider);

  const ttsOptions: {
    id: TtsEngine;
    title: string;
    quality: string;
    price: string;
    desc: string;
    tip?: string;
    badge: "free" | "recommended" | "paid";
    disabled?: boolean;
    hidden?: boolean;
  }[] = [
    {
      id: "gemini",
      title: tr.ttsGemini,
      quality: tr.ttsGeminiQuality,
      price: tr.ttsGeminiPrice,
      desc: tr.ttsGeminiText,
      badge: "recommended",
    },
    {
      id: "openai",
      title: tr.ttsOpenAI,
      quality: tr.ttsOpenAIQuality,
      price: tr.ttsOpenAIPrice,
      desc: tr.ttsOpenAIText,
      badge: "paid",
    },
    {
      id: "system",
      title: tr.ttsSystem,
      quality: tr.ttsSystemQuality,
      price: tr.ttsSystemPrice,
      desc: tr.ttsSystemText,
      tip: tr.ttsSystemTip,
      badge: "free",
      disabled: !macSystem,
      hidden: !isTauri,
    },
    {
      id: "browser",
      title: tr.ttsBrowser,
      quality: tr.ttsBrowserQuality,
      price: tr.ttsBrowserPrice,
      desc: tr.ttsBrowserText,
      badge: "free",
    },
  ];

  const activeTtsMeta = ttsOptions.find((x) => x.id === value.tts) ?? ttsOptions[ttsOptions.length - 1];
  const hasAnyPaidKey = !!(value.openaiKey.trim() || cleanGeminiKey(value.geminiKey) || value.anthropicKey.trim());
  const isFreeAudioSelected = value.tts === "system" || value.tts === "browser";
  const paidAudioMissingKey =
    (value.tts === "gemini" && !cleanGeminiKey(value.geminiKey)) ||
    (value.tts === "openai" && !value.openaiKey.trim());

  return (
    <div className="settings-form">
      <section>
        <h3>{tr.uiLanguage}</h3>
        <UiLangSwitch value={value} onChange={onChange} />
      </section>

      <section className="setup-summary">
        <div className="setup-summary-title">{tr.setupSummaryTitle}</div>
        <div className="setup-summary-rows">
          <div>
            <strong>{tr.setupTextLabel}</strong> {activeTextMeta.title} · <span className="meta-price">{activeTextMeta.price}</span>
          </div>
          <div>
            <strong>{tr.setupAudioLabel}</strong> {activeTtsMeta.title} · <span className="meta-price">{activeTtsMeta.price}</span>
          </div>
        </div>
        {isFreeAudioSelected && hasAnyPaidKey && <p className="status ok small">{tr.freeAudioLockedNote}</p>}
        {paidAudioMissingKey && <p className="status bad small">{tr.paidAudioMissingKey}</p>}
      </section>

      <section>
        <h3>{tr.yourAI}</h3>
        <p className="hint">{tr.yourAIHint}</p>
        <div className="provider-grid">
          {PROVIDERS.filter((p) => isTauri || !p.desktopOnly).map((p) => {
            const disabled = p.desktopOnly && !isTauri;
            const meta = providerMeta(p.id);
            return (
              <button
                key={p.id}
                type="button"
                disabled={disabled}
                className={`provider ${value.provider === p.id ? "active" : ""}`}
                onClick={() => {
                  set("provider", p.id);
                  setTest({ busy: false });
                }}
              >
                <div className="card-head">
                  <strong>{meta.title}</strong>
                  {meta.badge === "recommended" && <span className="pill rec">{tr.recommendedTag}</span>}
                  {meta.badge === "free" && <span className="pill free">{tr.freeTag}</span>}
                </div>
                <span className="card-quality">{disabled ? tr.desktopOnly : meta.quality}</span>
                <span className="card-price">{meta.price}</span>
                <span className="card-note">{meta.note}</span>
              </button>
            );
          })}
        </div>

        {value.provider === "gemini-api" && (
          <div className="provider-help">
            <label>
              {tr.geminiKey}
              <input
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={value.geminiKey}
                onChange={(e) => set("geminiKey", e.target.value)}
                onBlur={(e) => set("geminiKey", cleanGeminiKey(e.target.value))}
                placeholder="AIza…"
              />
            </label>
            <p className="hint small">{tr.geminiKeyHint}</p>
            <label>
              {tr.model}
              <select value={value.geminiModel || "gemini-4-hydrogen"} onChange={(e) => set("geminiModel", e.target.value)}>
                {GEMINI_MODELS.map((m) => (
                  <option key={m} value={m}>
                    {de ? GEMINI_MODEL_LABELS[m].de : GEMINI_MODEL_LABELS[m].en}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {value.provider === "agy-cli" && (
          <div className="provider-help">
            <p>{tr.agyHelp}</p>
            <pre>agy</pre>
            <label>
              {tr.pathAgy}
              <input value={value.agyBin} onChange={(e) => set("agyBin", e.target.value)} placeholder="agy" />
            </label>
          </div>
        )}

        {value.provider === "claude-cli" && (
          <div className="provider-help">
            <p>{tr.claudeHelp}</p>
            <pre>npm install -g @anthropic-ai/claude-code{"\n"}claude</pre>
            <label>
              {tr.pathClaude}
              <input value={value.claudeBin} onChange={(e) => set("claudeBin", e.target.value)} placeholder="claude" />
            </label>
          </div>
        )}
        {value.provider === "codex-cli" && (
          <div className="provider-help">
            <p>{tr.codexHelp}</p>
            <pre>npm install -g @openai/codex{"\n"}codex login</pre>
            <label>
              {tr.pathCodex}
              <input value={value.codexBin} onChange={(e) => set("codexBin", e.target.value)} placeholder="codex" />
            </label>
          </div>
        )}
        {(value.provider === "claude-cli" || value.provider === "codex-cli" || value.provider === "agy-cli") && (
          <label>
            {tr.cliModel}
            <input value={value.cliModel} onChange={(e) => set("cliModel", e.target.value)} placeholder={tr.cliModelPh} />
          </label>
        )}
        {value.provider === "anthropic-api" && (
          <div className="provider-help">
            <label>
              {tr.anthropicKey}
              <input type="password" value={value.anthropicKey} onChange={(e) => set("anthropicKey", e.target.value)} placeholder="sk-ant-…" />
            </label>
            <p className="hint small">{tr.anthropicKeyHint}</p>
            <label>
              {tr.model}
              <input value={value.anthropicModel} onChange={(e) => set("anthropicModel", e.target.value)} />
            </label>
          </div>
        )}
        {value.provider === "openai-api" && (
          <div className="provider-help">
            <OpenAIKey value={value} onChange={onChange} />
          </div>
        )}
        {value.provider !== "openai-api" && (
          <div className="test-row">
            <button type="button" className="btn ghost" onClick={runTest} disabled={test.busy}>
              {test.busy ? tr.testing : tr.testConnection}
            </button>
            {test.msg && <span className={test.ok ? "ok" : "bad"}>{test.msg}</span>}
          </div>
        )}
      </section>

      <section>
        <h3>{tr.nativeLanguage}</h3>
        <NativeLanguageSelect value={value} onChange={onChange} />
      </section>

      <section>
        <h3>{tr.pronunciation}</h3>
        <p className="hint">{tr.pronunciationHint}</p>
        <div className="tts-list">
          {ttsOptions
            .filter((o) => !o.hidden)
            .map((o) => {
              const active = value.tts === o.id;
              return (
                <label key={o.id} className={`tts-card ${active ? "active" : ""} ${o.disabled ? "muted" : ""}`}>
                  <input
                    type="radio"
                    name="tts-engine"
                    checked={active}
                    disabled={o.disabled}
                    onChange={() => set("tts", o.id)}
                  />
                  <div className="tts-card-body">
                    <div className="card-head">
                      <strong>{o.title}</strong>
                      {o.badge === "free" && <span className="pill free">{tr.freeTag}</span>}
                      {o.badge === "recommended" && <span className="pill rec">{tr.recommendedTag}</span>}
                    </div>
                    <div className="card-quality">{o.quality}</div>
                    <div className="card-price">{o.price}</div>
                    <div className="card-note">{o.desc}</div>
                    {o.tip && <small className="card-tip">{o.tip}</small>}
                  </div>
                </label>
              );
            })}
        </div>

        {value.tts === "gemini" && (
          <div className="row tts-config">
            {value.provider !== "gemini-api" && (
              <label>
                {tr.geminiKey}
                <input
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  value={value.geminiKey}
                  onChange={(e) => set("geminiKey", e.target.value)}
                  onBlur={(e) => set("geminiKey", cleanGeminiKey(e.target.value))}
                  placeholder="AIza…"
                />
              </label>
            )}
            <label>
              {tr.voice}
              <select value={value.geminiVoice || "Kore"} onChange={(e) => set("geminiVoice", e.target.value)}>
                {GEMINI_VOICES.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {value.tts === "openai" && (
          <div className="row tts-config">
            {value.provider !== "openai-api" && (
              <label>
                {tr.openaiKey}
                <input type="password" value={value.openaiKey} onChange={(e) => set("openaiKey", e.target.value)} placeholder="sk-…" />
              </label>
            )}
            <label>
              {tr.voice}
              <select value={value.openaiVoice} onChange={(e) => set("openaiVoice", e.target.value)}>
                {OPENAI_VOICES.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
          </div>
        )}
      </section>

      {where && (
        <p className="hint small">
          {tr.dataLocal} {where}
        </p>
      )}
    </div>
  );
}
