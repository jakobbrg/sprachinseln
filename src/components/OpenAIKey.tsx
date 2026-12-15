import { useEffect, useState } from "react";
import type { Settings } from "../types";
import { openaiModels } from "../llm";

/** Eingabe für den OpenAI API-Schlüssel mit Prüfung und Modellauswahl */
export default function OpenAIKey({
  value,
  onChange,
  onStatus,
}: {
  value: Settings;
  onChange: (s: Settings) => void;
  /** Meldet, ob der Schlüssel zuletzt erfolgreich geprüft wurde */
  onStatus?: (ok: boolean) => void;
}) {
  const [models, setModels] = useState<string[]>([]);
  const [state, setState] = useState<{ busy: boolean; ok?: boolean; msg?: string }>({ busy: false });

  const check = async (key = value.openaiKey) => {
    if (!key.trim()) return;
    setState({ busy: true });
    try {
      const list = await openaiModels(key);
      setModels(list);
      // Gewähltes Modell behalten, sonst das empfohlene nehmen
      const model = list.includes(value.openaiModel) ? value.openaiModel : (list[0] ?? value.openaiModel);
      onChange({ ...value, openaiKey: key.trim(), openaiModel: model });
      setState({ busy: false, ok: true, msg: "Schlüssel funktioniert." });
      onStatus?.(true);
    } catch (e) {
      setModels([]);
      onStatus?.(false);
      setState({ busy: false, ok: false, msg: String(e).replace(/^Error: /, "") });
    }
  };

  // Beim Öffnen mit vorhandenem Schlüssel die Modelle laden
  useEffect(() => {
    if (value.openaiKey) check(value.openaiKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="openai-key">
      <label>
        OpenAI API-Schlüssel
        <div className="row">
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={value.openaiKey}
            onChange={(e) => {
              onChange({ ...value, openaiKey: e.target.value });
              setState({ busy: false });
              onStatus?.(false);
            }}
            onBlur={(e) => e.target.value.trim() && !state.ok && check(e.target.value)}
            placeholder="sk-…"
          />
          <button type="button" className="btn ghost" disabled={state.busy || !value.openaiKey.trim()} onClick={() => check()}>
            {state.busy ? "Prüfe …" : "Prüfen"}
          </button>
        </div>
      </label>
      {state.msg && <p className={`status ${state.ok ? "ok" : "bad"}`}>{state.ok ? "✓ " : ""}{state.msg}</p>}
      {!state.msg && (
        <p className="hint small">
          Einen Schlüssel erstellst du unter platform.openai.com → API keys. Er bleibt nur auf diesem Computer gespeichert.
        </p>
      )}
      {models.length > 0 && (
        <label>
          Modell
          <select value={value.openaiModel} onChange={(e) => onChange({ ...value, openaiModel: e.target.value })}>
            {models.map((m, i) => (
              <option key={m} value={m}>
                {m}
                {i === 0 ? " (empfohlen)" : ""}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
