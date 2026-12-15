import type { Settings } from "../types";
import { setUiLang, type UiLang } from "../i18n";

/** Umschalter Deutsch / English für die Oberfläche */
export default function UiLangSwitch({ value, onChange }: { value: Settings; onChange: (s: Settings) => void }) {
  const pick = (l: UiLang) => {
    setUiLang(l);
    onChange({ ...value, uiLang: l });
  };
  return (
    <div className="seg" role="radiogroup" aria-label="Language / Sprache">
      {(["en", "de"] as UiLang[]).map((l) => (
        <button key={l} type="button" role="radio" aria-checked={value.uiLang === l} className={value.uiLang === l ? "on" : ""} onClick={() => pick(l)}>
          {l === "en" ? "English" : "Deutsch"}
        </button>
      ))}
    </div>
  );
}
