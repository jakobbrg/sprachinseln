import { useEffect, useState } from "react";
import type { AppData, Sheet } from "../types";
import { allSentences } from "../store";
import { langByCode, langLabel } from "../languages";
import { t } from "../i18n";
import { isTauri } from "../platform";
import Logo from "./Logo";
import ProgressPanel from "./ProgressPanel";
import SwipeIslandCard from "./SwipeIslandCard";
import ConfirmDialog from "./ConfirmDialog";
import { GearIcon } from "./ConversationDock";

function shouldShowIosInstall(): boolean {
  if (isTauri || typeof window === "undefined") return false;
  if (localStorage.getItem("si-ios-hint-dismissed") === "1") return false;
  const ua = navigator.userAgent;
  const isIos = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone =
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;
  return isIos && !standalone;
}

/** Ruhige Linienzeichnung einer Insel, je Sprache leicht anders platziert */
function IslandArt({ seed }: { seed: string }) {
  const h = [...seed].reduce((a, c) => a + c.charCodeAt(0), 0);
  const cx = 130 + (h % 140);
  const f = h % 2 ? 1 : -1; // Neigung der Palme
  const far = cx > 200 ? 70 : 330; // kleine Insel am Horizont
  const top = { x: cx + 14 * f, y: 66 };
  return (
    <svg className="island-art" viewBox="0 0 400 170" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="1.2">
        <line x1="0" y1="124" x2="400" y2="124" opacity="0.45" />
        <path d={`M${far - 22} 124 C${far - 10} 117 ${far + 8} 117 ${far + 22} 124`} opacity="0.35" fill="var(--fill)" />
        <path d={`M${cx - 74} 124 C${cx - 40} 104 ${cx + 30} 101 ${cx + 78} 124`} fill="var(--fill)" />
        <path d={`M${cx - 6 * f} 112 C${cx - 2 * f} 96 ${cx + 6 * f} 80 ${top.x} ${top.y}`} />
        <g transform={`translate(${top.x} ${top.y}) scale(${f} 1)`}>
          <path d="M0 0 C-12 -6 -26 -2 -34 9" />
          <path d="M0 0 C-14 -14 -30 -14 -38 -6" />
          <path d="M0 0 C-2 -14 6 -24 16 -27" />
          <path d="M0 0 C12 -10 28 -9 36 0" />
          <path d="M0 0 C12 -2 24 6 28 16" />
        </g>
        <g opacity="0.3">
          <line x1={cx - 110} y1="138" x2={cx - 80} y2="138" />
          <line x1={cx + 70} y1="146" x2={cx + 110} y2="146" />
          <line x1={cx - 30} y1="154" x2={cx + 4} y2="154" />
        </g>
      </g>
    </svg>
  );
}

export default function Home({
  data,
  onOpen,
  onNew,
  onDelete,
  onSettings,
}: {
  data: AppData;
  onOpen: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => Promise<void> | void;
  onSettings: () => void;
}) {
  const [showIosHint, setShowIosHint] = useState(shouldShowIosInstall);
  const [openSwipeId, setOpenSwipeId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Sheet | null>(null);
  const [deleting, setDeleting] = useState(false);

  const dismissIosHint = () => {
    localStorage.setItem("si-ios-hint-dismissed", "1");
    setShowIosHint(false);
  };

  // Geöffnete Swipe-Karte schließen, wenn außerhalb getippt/geklickt oder Escape gedrückt wird
  useEffect(() => {
    if (!openSwipeId || pendingDelete) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      const host = target?.closest("[data-swipe-island]");
      if (host?.getAttribute("data-swipe-island") === openSwipeId) return;
      setOpenSwipeId(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenSwipeId(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [openSwipeId, pendingDelete]);

  const confirmDelete = async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    try {
      await onDelete(pendingDelete.id);
      setPendingDelete(null);
      setOpenSwipeId(null);
    } finally {
      setDeleting(false);
    }
  };

  const tr = t();

  return (
    <div className="home">
      <header className="topbar">
        <div className="brand">
          <Logo size={44} />
          <div>
            <h1>Sprachinseln</h1>
            <p>{t().tagline}</p>
          </div>
        </div>
        <button className="icon-btn" onClick={onSettings} title={t().settings} aria-label={t().settings}>
          <GearIcon />
        </button>
      </header>

      {showIosHint && (
        <div className="ios-banner" role="note">
          <div>
            <strong>{t().iosInstallTitle}</strong>
            <span>{t().iosInstallText}</span>
          </div>
          <button className="icon-btn small" onClick={dismissIosHint} aria-label={t().close}>
            ✕
          </button>
        </div>
      )}

      <main className="islands">
        {data.sheets.map((sh) => {
          const all = allSentences(sh);
          const counts = [0, 0, 0, 0];
          all.forEach((s) => counts[s.rating]++);
          const pct = (n: number) => (all.length ? (n / all.length) * 100 : 0);
          const langName = langLabel(sh.langCode, sh.language);
          return (
            <article key={sh.id} className="island-wrap">
              <SwipeIslandCard
                sheetId={sh.id}
                langName={langName}
                isOpen={openSwipeId === sh.id}
                onSwipeOpen={() => setOpenSwipeId(sh.id)}
                onSwipeClose={() => setOpenSwipeId((cur) => (cur === sh.id ? null : cur))}
                onRequestDelete={() => setPendingDelete(sh)}
              >
                <button type="button" className="island-sheet" onClick={() => onOpen(sh.id)}>
                  <IslandArt seed={sh.langCode} />
                  <span className="endonym">{langByCode(sh.langCode)?.endonym ?? sh.language}</span>
                  <span className="lang-name">{langName}</span>
                  <span className="sheet-meta">
                    {all.length} {tr.sentences}
                  </span>
                  <span className="mini-ampel" title={tr.ampelTitle}>
                    <i className="g" style={{ width: `${pct(counts[3])}%` }} />
                    <i className="y" style={{ width: `${pct(counts[2])}%` }} />
                    <i className="r" style={{ width: `${pct(counts[1])}%` }} />
                  </span>
                </button>
              </SwipeIslandCard>
              <ProgressPanel sheet={sh} />
            </article>
          );
        })}

        <article className="island-wrap">
          <button type="button" className="island-sheet new" onClick={onNew}>
            <span className="plus">+</span>
            <span className="lang-name">{tr.newLanguage}</span>
            <span className="sheet-meta">{tr.newLanguageSub}</span>
          </button>
        </article>
      </main>

      {pendingDelete && (
        <ConfirmDialog
          title={tr.deleteIslandTitle}
          message={tr.confirmDelete(langLabel(pendingDelete.langCode, pendingDelete.language), allSentences(pendingDelete).length)}
          confirmLabel={tr.deleteIsland}
          danger
          busy={deleting}
          onConfirm={confirmDelete}
          onCancel={() => {
            setPendingDelete(null);
            setOpenSwipeId(null);
          }}
        />
      )}
    </div>
  );
}
