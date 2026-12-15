import { useState } from "react";
import type { AppData } from "../types";
import type { Updater } from "../store";
import { LANGUAGES } from "../languages";
import SettingsForm from "./SettingsForm";
import OpenAIKey from "./OpenAIKey";
import Logo from "./Logo";

export default function Welcome({ data, update }: { data: AppData; update: Updater }) {
  const [step, setStep] = useState(0);
  const [advanced, setAdvanced] = useState(false);
  const [draft, setDraft] = useState(data.settings);
  const [keyOk, setKeyOk] = useState(false);

  const finish = () => update((d) => ({ ...d, settings: { ...draft, setupDone: true } }));
  const ready = advanced || keyOk;

  if (step === 0) {
    return (
      <div className="welcome">
        <div className="welcome-card">
          <Logo size={72} />
          <h1>Sprachinseln</h1>
          <p className="lead">
            Lerne eine Sprache mit Sätzen, die <em>nur von dir</em> handeln.
          </p>
          <ol className="steps">
            <li>
              <b>Interview</b> – die KI lernt dich in einem kurzen Gespräch kennen.
            </li>
            <li>
              <b>200 Sätze</b> – über dein Leben, deine Arbeit, deine Pläne. In der neuen Sprache, mit Übersetzung und Aussprache.
            </li>
            <li>
              <b>Sprechen</b> – du lernst genau das, was du in echten Gesprächen über dich sagen willst.
            </li>
          </ol>
          <button className="btn big" onClick={() => setStep(1)}>
            Los geht’s
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="welcome">
      <div className="welcome-card wide">
        <h2>{advanced ? "Verbinde deine KI" : "Verbinde OpenAI"}</h2>
        {advanced ? (
          <SettingsForm value={draft} onChange={setDraft} />
        ) : (
          <div className="settings-form">
            <p className="hint">
              Sprachinseln nutzt deinen eigenen OpenAI API-Schlüssel – für das Interview, deine Sätze, den Sprachlehrer und die Aussprache.
              Abgerechnet wird direkt über dein OpenAI-Konto.
            </p>
            <OpenAIKey
              value={draft}
              onChange={(s) => setDraft({ ...s, provider: "openai-api", tts: "openai" })}
              onStatus={setKeyOk}
            />
            <label>
              Deine Muttersprache
              <select
                value={draft.nativeCode}
                onChange={(e) => {
                  const l = LANGUAGES.find((x) => x.code === e.target.value)!;
                  setDraft({ ...draft, nativeCode: l.code, nativeLanguage: l.name });
                }}
              >
                {LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.name} · {l.endonym}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        <div className="welcome-actions">
          <button className="link" onClick={() => setAdvanced((a) => !a)}>
            {advanced ? "Zurück zu OpenAI" : "Andere KI verwenden (Claude, Abo …)"}
          </button>
          <button className="btn big" disabled={!ready} onClick={finish}>
            Weiter
          </button>
        </div>
      </div>
    </div>
  );
}
