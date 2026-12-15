import type { AppData } from "../types";
import { allSentences } from "../store";
import { langByCode } from "../languages";
import Logo from "./Logo";

/** Kleine Insel-Illustration, je Sprache leicht anders platziert */
function IslandArt({ seed }: { seed: string }) {
  const h = [...seed].reduce((a, c) => a + c.charCodeAt(0), 0);
  const cx = 120 + (h % 160);
  const flip = h % 2 ? 1 : -1;
  return (
    <svg className="island-art" viewBox="0 0 400 170" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <circle cx={cx + 120 * flip > 360 ? 60 : 330} cy="42" r="18" fill="var(--sand)" opacity="0.7" />
      <path d="M0 118 C60 108 110 126 170 116 S290 106 400 118 V170 H0Z" fill="var(--sea-soft)" />
      <ellipse cx={cx} cy="118" rx="78" ry="16" fill="var(--sand)" />
      <path d={`M${cx - 4} 114 C${cx - 6} 90 ${cx} 70 ${cx + 10 * flip} 52`} stroke="#7a5532" strokeWidth="6" fill="none" strokeLinecap="round" />
      <g fill="var(--palm)" transform={`translate(${cx + 10 * flip} 52) scale(${flip} 1)`}>
        <path d="M0 0 C-16 -9 -32 -5 -42 8 C-26 2 -13 3 0 0Z" />
        <path d="M0 0 C13 -12 32 -11 42 0 C28 -3 14 -2 0 0Z" />
        <path d="M0 0 C-2 -16 6 -27 18 -31 C10 -20 6 -11 0 0Z" />
        <path d="M0 0 C-11 -14 -24 -17 -35 -13 C-21 -11 -10 -7 0 0Z" />
      </g>
      <path d="M30 140 C70 134 100 146 140 140 M250 146 C290 140 320 152 370 144" stroke="var(--sea)" strokeWidth="3" fill="none" strokeLinecap="round" opacity="0.5" />
    </svg>
  );
}

export default function Home({
  data,
  onOpen,
  onNew,
  onSettings,
  scoring,
  rateProgress,
}: {
  data: AppData;
  onOpen: (id: string) => void;
  onNew: () => void;
  onSettings: () => void;
  scoring: Record<string, boolean>;
  rateProgress: (id: string) => void;
}) {
  return (
    <div className="home">
      <header className="topbar">
        <div className="brand">
          <Logo size={44} />
          <div>
            <h1>Sprachinseln</h1>
            <p>Deine Sätze. Deine Sprache.</p>
          </div>
        </div>
        <button className="icon-btn" onClick={onSettings} title="Einstellungen" aria-label="Einstellungen">
          ⚙
        </button>
      </header>

      <main className="islands">
        {data.sheets.map((sh) => {
          const all = allSentences(sh);
          const counts = [0, 0, 0, 0];
          all.forEach((s) => counts[s.rating]++);
          const pct = (n: number) => (all.length ? (n / all.length) * 100 : 0);
          const score = sh.score?.value ?? 0;
          return (
            <article key={sh.id} className="island-wrap">
              <button className="island-sheet" onClick={() => onOpen(sh.id)}>
                <IslandArt seed={sh.langCode} />
                <span className="endonym">{langByCode(sh.langCode)?.endonym ?? sh.language}</span>
                <span className="lang-name">{sh.language}</span>
                <span className="sheet-meta">
                  {all.length} Sätze · {sh.sections.length} {sh.sections.length === 1 ? "Abschnitt" : "Abschnitte"}
                </span>
                <span className="mini-ampel" title="Deine Ampel-Bewertungen">
                  <i className="g" style={{ width: `${pct(counts[3])}%` }} />
                  <i className="y" style={{ width: `${pct(counts[2])}%` }} />
                  <i className="r" style={{ width: `${pct(counts[1])}%` }} />
                </span>
              </button>
              <div className="skill">
                <div className="skill-head">
                  <span>So gut bist du schon</span>
                  <strong>{sh.score ? `${score} %` : "–"}</strong>
                </div>
                <div className="skill-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={score}>
                  <div style={{ width: `${score}%` }} />
                </div>
                <div className="skill-foot">
                  <span className="skill-comment">
                    {scoring[sh.id]
                      ? "Deine KI schätzt gerade ein …"
                      : sh.score?.comment || "Bewerte deine Sätze mit der Ampel – dann schätzt die KI deinen Stand ein."}
                  </span>
                  <button className="link" disabled={scoring[sh.id]} onClick={() => rateProgress(sh.id)}>
                    neu einschätzen
                  </button>
                </div>
              </div>
            </article>
          );
        })}

        <article className="island-wrap">
          <button className="island-sheet new" onClick={onNew}>
            <span className="plus">+</span>
            <span className="lang-name">Neue Sprache lernen</span>
            <span className="sheet-meta">Kurzes Interview · 200 persönliche Sätze</span>
          </button>
        </article>
      </main>
    </div>
  );
}
