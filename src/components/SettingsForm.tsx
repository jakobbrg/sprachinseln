import { useEffect, useState } from "react";
import type { ProviderId, Settings, TtsEngine } from "../types";
import { GEMINI_MODELS, PROVIDERS, cleanGeminiKey, complete } from "../llm";
import { GEMINI_VOICES } from "../audio";
import { LANGUAGES } from "../languages";
import { checkCli, isTauri, osName } from "../platform";
import { t, getUiLang } from "../i18n";
import OpenAIKey from "./OpenAIKey";
import UiLangSwitch from "./UiLangSwitch";

export const OPENAI_VOICES = ["coral", "alloy", "ash", "ballad", "echo", "fable", "nova", "onyx", "sage", "shimmer", "verse"];

interface ProviderMeta {
  title: string;
  short: string;
  meta: string;
  priceShort: string;
  badge?: "recommended" | "free";
}

const PROVIDER_META_DE: Record<ProviderId, ProviderMeta> = {
  "gemini-api": { title: "Google Gemini", short: "Gemini", meta: "★★★★★ · Free / ~0,25 €", priceShort: "~0,25 €", badge: "recommended" },
  "openai-api": { title: "OpenAI", short: "OpenAI", meta: "★★★★★ · ~0,50 €", priceShort: "~0,50 €" },
  "anthropic-api": { title: "Claude (API)", short: "Claude", meta: "★★★★★ · ~1,30 €", priceShort: "~1,30 €" },
  "agy-cli": { title: "Antigravity-Abo", short: "Antigravity", meta: "★★★★★ · 0 € extra", priceShort: "0 €", badge: "free" },
  "claude-cli": { title: "Claude-Abo", short: "Claude-Abo", meta: "★★★★★ · 0 € extra", priceShort: "0 €", badge: "free" },
  "codex-cli": { title: "ChatGPT-Abo", short: "ChatGPT-Abo", meta: "★★★★★ · 0 € extra", priceShort: "0 €", badge: "free" },
};

const PROVIDER_META_EN: Record<ProviderId, ProviderMeta> = {
  "gemini-api": { title: "Google Gemini", short: "Gemini", meta: "★★★★★ · Free / ~$0.25", priceShort: "~$0.25", badge: "recommended" },
  "openai-api": { title: "OpenAI", short: "OpenAI", meta: "★★★★★ · ~$0.50", priceShort: "~$0.50" },
  "anthropic-api": { title: "Claude (API)", short: "Claude", meta: "★★★★★ · ~$1.30", priceShort: "~$1.30" },
  "agy-cli": { title: "Antigravity plan", short: "Antigravity", meta: "★★★★★ · $0 extra", priceShort: "$0", badge: "free" },
  "claude-cli": { title: "Claude plan", short: "Claude plan", meta: "★★★★★ · $0 extra", priceShort: "$0", badge: "free" },
  "codex-cli": { title: "ChatGPT plan", short: "ChatGPT plan", meta: "★★★★★ · $0 extra", priceShort: "$0", badge: "free" },
};

const GEMINI_MODEL_LABELS: Record<string, { de: string; en: string }> = {
  "gemini-4-hydrogen": { de: "gemini-4-hydrogen (empfohlen)", en: "gemini-4-hydrogen (recommended)" },
  "gemini-4-neon": { de: "gemini-4-neon", en: "gemini-4-neon" },
  "gemini-4-carbon": { de: "gemini-4-carbon", en: "gemini-4-carbon" },
  "gemini-3.5-flash-lite": { de: "gemini-3.5-flash-lite (günstig)", en: "gemini-3.5-flash-lite (budget)" },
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
  const tr = t();

  useEffect(() => {
    osName().then(setOs);
  }, []);

  const runTest = async () => {
    setTest({ busy: true });
    try {
      let version = "";
      if (value.provider === "claude-cli") version = await checkCli("claude", value.claudeBin);
      if (value.provider === "codex-cli") version = await checkCli("codex", value.codexBin);
      if (value.provider === "agy-cli") version = await checkCli("agy", value.agyBin);
      const answer = await complete(value, "Reply with exactly one word: Hello", [{ role: "user", content: "Test" }]);
      setTest({ busy: false, ok: true, msg: `${tr.connected}${version ? ` (${version})` : ""} – “${answer.slice(0, 40)}”` });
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
    short: string;
    meta: string;
    price: string;
    tip?: string;
    badge?: "free" | "recommended";
    disabled?: boolean;
    hidden?: boolean;
  }[] = [
    { id: "gemini", title: tr.ttsGemini, short: tr.ttsGemini, meta: `${tr.ttsGeminiQuality} · ${tr.ttsGeminiPrice}`, price: de ? "~0,60 €" : "~$0.60", badge: "recommended" },
    { id: "openai", title: tr.ttsOpenAI, short: tr.ttsOpenAI, meta: `${tr.ttsOpenAIQuality} · ${tr.ttsOpenAIPrice}`, price: tr.ttsOpenAIPrice },
    {
      id: "system",
      title: tr.ttsSystem,
      short: "macOS",
      meta: `${tr.ttsSystemQuality} · ${tr.ttsSystemPrice}`,
      price: tr.ttsSystemPrice,
      tip: tr.ttsSystemTip,
      badge: "free",
      disabled: !macSystem,
      hidden: !isTauri,
    },
    { id: "browser", title: tr.ttsBrowser, short: tr.ttsBrowser, meta: `${tr.ttsBrowserQuality} · ${tr.ttsBrowserPrice}`, price: tr.ttsBrowserPrice, badge: "free" },
  ];

  const activeTtsMeta = ttsOptions.find((x) => x.id === value.tts) ?? ttsOptions[ttsOptions.length - 1];
  const hasAnyPaidKey = !!(value.openaiKey.trim() || cleanGeminiKey(value.geminiKey) || value.anthropicKey.trim());
  const isFreeAudioSelected = value.tts === "system" || value.tts === "browser";
  const paidAudioMissingKey =
    (value.tts === "gemini" && !cleanGeminiKey(value.geminiKey)) ||
    (value.tts === "openai" && !value.openaiKey.trim());

  return (
    <div className="settings-form">
      <div className="settings-top-row">
        <div>
          <h3>{tr.uiLanguage}</h3>
          <UiLangSwitch value={value} onChange={onChange} />
        </div>
        <div>
          <h3>{tr.nativeLanguage}</h3>
          <NativeLanguageSelect value={value} onChange={onChange} />
        </div>
      </div>

      <div className="setup-bar">
        <div className="setup-line">
          <span className="setup-item">
            <strong>{activeTextMeta.short}</strong> ({activeTextMeta.priceShort})
          </span>
          <span className="setup-sep">·</span>
          <span className="setup-item">
            <strong>{activeTtsMeta.short}</strong> ({activeTtsMeta.price})
          </span>
        </div>
        {isFreeAudioSelected && hasAnyPaidKey && <span className="setup-tag ok">{tr.freeAudioLockedNote}</span>}
        {paidAudioMissingKey && <span className="setup-tag bad">{tr.paidAudioMissingKey}</span>}
      </div>

      <section>
        <div className="settings-sec-head">
          <h3>{tr.yourAI}</h3>
          <span className="settings-unit">{tr.per1000Text}</span>
        </div>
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
                <span className="card-meta">{disabled ? tr.desktopOnly : meta.meta}</span>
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
            {!value.geminiKey.trim() && <p className="hint small">{tr.geminiKeyHint}</p>}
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
            <p className="hint small">{tr.agyHelp}</p>
            <pre>agy</pre>
            <label>
              {tr.pathAgy}
              <input value={value.agyBin} onChange={(e) => set("agyBin", e.target.value)} placeholder="agy" />
            </label>
          </div>
        )}

        {value.provider === "claude-cli" && (
          <div className="provider-help">
            <p className="hint small">{tr.claudeHelp}</p>
            <pre>npm install -g @anthropic-ai/claude-code{"\n"}claude</pre>
            <label>
              {tr.pathClaude}
              <input value={value.claudeBin} onChange={(e) => set("claudeBin", e.target.value)} placeholder="claude" />
            </label>
          </div>
        )}

        {value.provider === "codex-cli" && (
          <div className="provider-help">
            <p className="hint small">{tr.codexHelp}</p>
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
            <button type="button" className="btn ghost small" onClick={runTest} disabled={test.busy}>
              {test.busy ? tr.testing : tr.testConnection}
            </button>
            {test.msg && <span className={test.ok ? "ok" : "bad"}>{test.msg}</span>}
          </div>
        )}
      </section>

      <section>
        <div className="settings-sec-head">
          <h3>{tr.pronunciation}</h3>
          <span className="settings-unit">{tr.per1000Audio}</span>
        </div>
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
                    <span className="card-meta">{o.meta}</span>
                    {active && o.tip && <small className="card-tip">{o.tip}</small>}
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
    </div>
  );
}
