import { useEffect, useState } from "react";
import type { Settings } from "../types";
import { PROVIDERS, complete } from "../llm";
import { LANGUAGES } from "../languages";
import { checkCli, dataLocation, isTauri, osName } from "../platform";
import { t, getUiLang } from "../i18n";
import OpenAIKey from "./OpenAIKey";
import UiLangSwitch from "./UiLangSwitch";

export const OPENAI_VOICES = ["coral", "alloy", "ash", "ballad", "echo", "fable", "nova", "onyx", "sage", "shimmer", "verse"];

const PROVIDER_DE: Record<string, [string, string]> = {
  "openai-api": ["OpenAI API-Schlüssel", "empfohlen · bezahlt pro Nutzung"],
  "anthropic-api": ["Anthropic API-Schlüssel", "bezahlt pro Nutzung"],
  "claude-cli": ["Claude-Abo", "über Claude Code (claude)"],
  "codex-cli": ["ChatGPT-Abo", "über Codex (codex)"],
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
      const answer = await complete(value, "Reply with exactly one word: Hello", [{ role: "user", content: "Test" }]);
      setTest({ busy: false, ok: true, msg: `${tr.connected}${version ? ` (${version})` : ""} – ${tr.answer}: “${answer.slice(0, 60)}”` });
    } catch (e) {
      setTest({ busy: false, ok: false, msg: String(e).replace(/^Error: /, "") });
    }
  };

  const macSystem = isTauri && os === "macos";
  const de = getUiLang() === "de";

  return (
    <div className="settings-form">
      <section>
        <h3>{tr.uiLanguage}</h3>
        <UiLangSwitch value={value} onChange={onChange} />
      </section>

      <section>
        <h3>{tr.yourAI}</h3>
        <p className="hint">{tr.yourAIHint}</p>
        <div className="provider-grid">
          {PROVIDERS.filter((p) => isTauri || !p.desktopOnly).map((p) => {
            const disabled = p.desktopOnly && !isTauri;
            const [title, sub] = de ? PROVIDER_DE[p.id] : [p.title, p.sub];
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
                <strong>{title}</strong>
                <span>{disabled ? tr.desktopOnly : sub}</span>
              </button>
            );
          })}
        </div>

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
        {(value.provider === "claude-cli" || value.provider === "codex-cli") && (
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
        <div className="radio-list">
          <label>
            <input type="radio" checked={value.tts === "openai"} onChange={() => set("tts", "openai")} />
            <span>
              <b>{tr.ttsOpenAI}</b> {tr.ttsOpenAIText}
            </span>
          </label>
          {isTauri && (
            <label className={!macSystem ? "muted" : ""}>
              <input type="radio" checked={value.tts === "system"} disabled={!macSystem} onChange={() => set("tts", "system")} />
              <span>
                <b>{tr.ttsSystem}</b> {tr.ttsSystemText}
                <small> {tr.ttsSystemTip}</small>
              </span>
            </label>
          )}
          <label>
            <input type="radio" checked={value.tts === "browser"} onChange={() => set("tts", "browser")} />
            <span>
              <b>{tr.ttsBrowser}</b> {tr.ttsBrowserText}
            </span>
          </label>
        </div>
        {value.tts === "openai" && (
          <div className="row">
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
