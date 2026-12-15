import { useState } from "react";
import type { AppData } from "../types";
import type { Updater } from "../store";
import { t } from "../i18n";
import SettingsForm, { NativeLanguageSelect } from "./SettingsForm";
import OpenAIKey from "./OpenAIKey";
import UiLangSwitch from "./UiLangSwitch";
import Logo from "./Logo";

export default function Welcome({ data, update }: { data: AppData; update: Updater }) {
  const [step, setStep] = useState(0);
  const [advanced, setAdvanced] = useState(false);
  const [draft, setDraft] = useState(data.settings);
  const [keyOk, setKeyOk] = useState(false);
  const tr = t();

  const finish = () => update((d) => ({ ...d, settings: { ...draft, setupDone: true } }));
  const ready = advanced || keyOk;

  // Sprachwahl sofort speichern, damit sie auch beim Neuladen der App gilt
  const langSwitch = (
    <div className="welcome-lang">
      <UiLangSwitch
        value={draft}
        onChange={(s) => {
          // Muttersprache mitziehen, solange sie noch der alten Oberflächensprache entspricht
          if (s.nativeCode === draft.uiLang && s.uiLang !== draft.uiLang) {
            s = { ...s, nativeCode: s.uiLang, nativeLanguage: s.uiLang === "de" ? "Deutsch" : "Englisch" };
          }
          setDraft(s);
          update((d) => ({ ...d, settings: { ...d.settings, uiLang: s.uiLang } }));
        }}
      />
    </div>
  );

  if (step === 0) {
    return (
      <div className="welcome">
        {langSwitch}
        <div className="welcome-card">
          <Logo size={72} />
          <h1>Sprachinseln</h1>
          <p className="lead">
            {tr.leadA} <em>{tr.leadEm}</em>
            {tr.leadB === "." ? "." : ` ${tr.leadB}`}
          </p>
          <ol className="steps">
            <li>
              <b>{tr.step1Title}</b> {tr.step1}
            </li>
            <li>
              <b>{tr.step2Title}</b> {tr.step2}
            </li>
            <li>
              <b>{tr.step3Title}</b> {tr.step3}
            </li>
          </ol>
          <button className="btn big" onClick={() => setStep(1)}>
            {tr.start}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="welcome">
      {langSwitch}
      <div className="welcome-card wide">
        <h2>{advanced ? tr.connectAI : tr.connectOpenAI}</h2>
        {advanced ? (
          <SettingsForm value={draft} onChange={setDraft} />
        ) : (
          <div className="settings-form">
            <p className="hint">{tr.openaiIntro}</p>
            <OpenAIKey
              value={draft}
              onChange={(s) => setDraft({ ...s, provider: "openai-api", tts: "openai" })}
              onStatus={setKeyOk}
            />
            <label>
              {tr.nativeLanguage}
              <NativeLanguageSelect value={draft} onChange={setDraft} />
            </label>
          </div>
        )}
        <div className="welcome-actions">
          <button className="link" onClick={() => setAdvanced((a) => !a)}>
            {advanced ? tr.backToOpenAI : tr.otherAI}
          </button>
          <button className="btn big" disabled={!ready} onClick={finish}>
            {tr.continue}
          </button>
        </div>
      </div>
    </div>
  );
}
