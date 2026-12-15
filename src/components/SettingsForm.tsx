import { useEffect, useState } from "react";
import type { Settings } from "../types";
import { PROVIDERS, complete } from "../llm";
import { LANGUAGES } from "../languages";
import { checkCli, dataLocation, isTauri, osName } from "../platform";

const OPENAI_VOICES = ["coral", "alloy", "ash", "ballad", "echo", "fable", "nova", "onyx", "sage", "shimmer", "verse"];

export default function SettingsForm({
  value,
  onChange,
}: {
  value: Settings;
  onChange: (s: Settings) => void;
}) {
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => onChange({ ...value, [k]: v });
  const [test, setTest] = useState<{ busy: boolean; msg?: string; ok?: boolean }>({ busy: false });
  const [os, setOs] = useState("browser");
  const [where, setWhere] = useState("");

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
      const answer = await complete(value, "Antworte nur mit dem Wort: Hallo", [{ role: "user", content: "Test" }]);
      setTest({ busy: false, ok: true, msg: `Verbunden${version ? ` (${version})` : ""} – Antwort: „${answer.slice(0, 60)}“` });
    } catch (e) {
      setTest({ busy: false, ok: false, msg: String(e).replace(/^Error: /, "") });
    }
  };

  const macSystem = isTauri && os === "macos";

  return (
    <div className="settings-form">
      <section>
        <h3>Deine KI</h3>
        <p className="hint">Mit der KI führst du das Interview, sie schreibt deine Sätze, erklärt Grammatik und schätzt deinen Fortschritt ein.</p>
        <div className="provider-grid">
          {PROVIDERS.map((p) => {
            const disabled = p.desktopOnly && !isTauri;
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
                <strong>{p.title}</strong>
                <span>{disabled ? "nur in der Desktop-App" : p.sub}</span>
              </button>
            );
          })}
        </div>

        {value.provider === "claude-cli" && (
          <div className="provider-help">
            <p>
              Sprachinseln nutzt dein <b>Claude Pro- oder Max-Abo</b> über <b>Claude Code</b>. Einmalig im Terminal installieren und anmelden:
            </p>
            <pre>npm install -g @anthropic-ai/claude-code{"\n"}claude</pre>
            <label>
              Pfad zu „claude“ (leer lassen = automatisch suchen)
              <input value={value.claudeBin} onChange={(e) => set("claudeBin", e.target.value)} placeholder="claude" />
            </label>
          </div>
        )}
        {value.provider === "codex-cli" && (
          <div className="provider-help">
            <p>
              Sprachinseln nutzt dein <b>ChatGPT Plus- oder Pro-Abo</b> über die <b>Codex CLI</b>. Einmalig installieren und mit ChatGPT anmelden:
            </p>
            <pre>npm install -g @openai/codex{"\n"}codex login</pre>
            <label>
              Pfad zu „codex“ (leer lassen = automatisch suchen)
              <input value={value.codexBin} onChange={(e) => set("codexBin", e.target.value)} placeholder="codex" />
            </label>
          </div>
        )}
        {(value.provider === "claude-cli" || value.provider === "codex-cli") && (
          <label>
            Modell (optional, z. B. „opus“, „sonnet“ oder „gpt-5“)
            <input value={value.cliModel} onChange={(e) => set("cliModel", e.target.value)} placeholder="Standard des Abos" />
          </label>
        )}
        {value.provider === "anthropic-api" && (
          <div className="provider-help">
            <label>
              Anthropic API-Schlüssel
              <input type="password" value={value.anthropicKey} onChange={(e) => set("anthropicKey", e.target.value)} placeholder="sk-ant-…" />
            </label>
            <label>
              Modell
              <input value={value.anthropicModel} onChange={(e) => set("anthropicModel", e.target.value)} />
            </label>
          </div>
        )}
        {value.provider === "openai-api" && (
          <div className="provider-help">
            <label>
              OpenAI API-Schlüssel
              <input type="password" value={value.openaiKey} onChange={(e) => set("openaiKey", e.target.value)} placeholder="sk-…" />
            </label>
            <label>
              Modell
              <input value={value.openaiModel} onChange={(e) => set("openaiModel", e.target.value)} />
            </label>
          </div>
        )}
        <div className="test-row">
          <button type="button" className="btn ghost" onClick={runTest} disabled={test.busy}>
            {test.busy ? "Teste Verbindung …" : "Verbindung testen"}
          </button>
          {test.msg && <span className={test.ok ? "ok" : "bad"}>{test.msg}</span>}
        </div>
      </section>

      <section>
        <h3>Deine Muttersprache</h3>
        <select
          value={value.nativeCode}
          onChange={(e) => {
            const l = LANGUAGES.find((x) => x.code === e.target.value)!;
            onChange({ ...value, nativeCode: l.code, nativeLanguage: l.name });
          }}
        >
          {LANGUAGES.map((l) => (
            <option key={l.code} value={l.code}>
              {l.name} · {l.endonym}
            </option>
          ))}
        </select>
      </section>

      <section>
        <h3>Aussprache</h3>
        <div className="radio-list">
          <label className={!macSystem ? "muted" : ""}>
            <input type="radio" checked={value.tts === "system"} disabled={!macSystem} onChange={() => set("tts", "system")} />
            <span>
              <b>Systemstimmen von macOS</b> – kostenlos, offline, als Audiodatei gespeichert.
              <small> Tipp: Unter Systemeinstellungen → Bedienungshilfen → Gesprochene Inhalte → Systemstimme → Stimmen verwalten „Premium“-Stimmen laden – die klingen fast menschlich.</small>
            </span>
          </label>
          <label>
            <input type="radio" checked={value.tts === "openai"} onChange={() => set("tts", "openai")} />
            <span>
              <b>OpenAI-Stimmen</b> – sehr natürlich, als MP3 gespeichert, braucht einen OpenAI API-Schlüssel (wenige Cent pro Insel).
            </span>
          </label>
          <label>
            <input type="radio" checked={value.tts === "browser"} onChange={() => set("tts", "browser")} />
            <span>
              <b>Eingebaute Sprachausgabe</b> – live vorgelesen, ohne Dateien.
            </span>
          </label>
        </div>
        {value.tts === "openai" && (
          <div className="row">
            {value.provider !== "openai-api" && (
              <label>
                OpenAI API-Schlüssel
                <input type="password" value={value.openaiKey} onChange={(e) => set("openaiKey", e.target.value)} placeholder="sk-…" />
              </label>
            )}
            <label>
              Stimme
              <select value={value.openaiVoice} onChange={(e) => set("openaiVoice", e.target.value)}>
                {OPENAI_VOICES.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
          </div>
        )}
      </section>

      {where && <p className="hint small">Deine Daten liegen nur lokal: {where}</p>}
    </div>
  );
}
