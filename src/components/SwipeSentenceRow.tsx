import { useRef, useState } from "react";
import type { Rating, Sentence } from "../types";
import { t } from "../i18n";

function ArchiveIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="4" rx="1" />
      <path d="M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8" />
      <path d="M10 12h4" />
    </svg>
  );
}

function RestoreIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 14 4 9l5-5" />
      <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
    </svg>
  );
}

const SWIPE_THRESHOLD = 78;
const MAX_PULL = 148;

export default function SwipeSentenceRow({
  sentence: s,
  rowNo,
  langCode,
  isCurrent,
  audioPending,
  hiddenNative,
  archivedMode,
  ratingLabels,
  onPlay,
  onReveal,
  onRate,
  onAsk,
  onToggleArchive,
}: {
  sentence: Sentence;
  rowNo: number;
  langCode: string;
  isCurrent: boolean;
  audioPending: boolean;
  hiddenNative: boolean;
  archivedMode: boolean;
  ratingLabels: string[];
  onPlay: () => void;
  onReveal: () => void;
  onRate: (r: Rating) => void;
  onAsk: () => void;
  onToggleArchive: () => void;
}) {
  const tr = t();
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [dismissing, setDismissing] = useState(false);

  const startRef = useRef<{ x: number; y: number; t: number; id: number; locked: "h" | "v" | null } | null>(null);
  const swipedRecentlyRef = useRef(false);

  const commitSwipe = (dir: -1 | 1) => {
    setDismissing(true);
    setDragging(false);
    setDx(dir * 260);
    window.setTimeout(() => {
      onToggleArchive();
    }, 170);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dismissing) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, a, input, select")) return;
    startRef.current = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, locked: null };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = startRef.current;
    if (!st || st.id !== e.pointerId || st.locked === "v") return;

    const deltaX = e.clientX - st.x;
    const deltaY = e.clientY - st.y;

    if (!st.locked) {
      if (Math.abs(deltaY) > 10 && Math.abs(deltaY) > Math.abs(deltaX)) {
        st.locked = "v";
        return;
      }
      // Aktiv: nach links wischen -> Archiv; im Archiv: nach rechts ODER links wischen -> Zurückholen
      const horizontalTrigger = archivedMode ? Math.abs(deltaX) > 10 : deltaX < -10;
      if (horizontalTrigger && Math.abs(deltaX) > Math.abs(deltaY) * 1.15) {
        st.locked = "h";
        setDragging(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* ignorieren */
        }
      } else {
        return;
      }
    }

    const clamped = archivedMode
      ? Math.max(-MAX_PULL, Math.min(MAX_PULL, deltaX))
      : Math.max(-MAX_PULL, Math.min(0, deltaX));
    setDx(clamped);
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = startRef.current;
    if (!st || st.id !== e.pointerId) return;
    startRef.current = null;

    if (st.locked !== "h") {
      setDragging(false);
      setDx(0);
      return;
    }

    swipedRecentlyRef.current = true;
    window.setTimeout(() => {
      swipedRecentlyRef.current = false;
    }, 180);

    const deltaX = e.clientX - st.x;
    const dt = Math.max(1, performance.now() - st.t);
    const dist = archivedMode ? Math.abs(deltaX) : -deltaX;
    const velocity = dist / dt; // px / ms

    if (dist >= SWIPE_THRESHOLD || (dist >= 44 && velocity > 0.42)) {
      commitSwipe(deltaX >= 0 ? 1 : -1);
    } else {
      setDragging(false);
      setDx(0);
    }
  };

  const readyToTrigger = archivedMode ? Math.abs(dx) >= SWIPE_THRESHOLD : dx <= -SWIPE_THRESHOLD;
  const swipingRight = dx > 0;

  return (
    <div className={`swipe-row ${dismissing ? "dismissing" : ""}`}>
      <div
        className={`swipe-bg ${archivedMode ? "restore" : "archive"} ${swipingRight ? "from-left" : "from-right"} ${readyToTrigger ? "armed" : ""}`}
        aria-hidden="true"
      >
        <span className="swipe-bg-inner">
          {archivedMode ? <RestoreIcon /> : <ArchiveIcon />}
          <span>{archivedMode ? tr.restoreAction : tr.archiveShort}</span>
        </span>
      </div>

      <div
        id={`row-${s.id}`}
        className={`sentence-row ${isCurrent ? "current" : ""} r${s.rating} ${dragging ? "dragging" : ""}`}
        style={dx !== 0 || dismissing ? { transform: `translate3d(${dx}px, 0, 0)` } : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
      >
        <div className="cell no td-no">{rowNo}</div>

        <div className="cell td-audio">
          <button
            type="button"
            className={`audio-btn ${isCurrent ? "on" : ""} ${audioPending ? "pending" : ""}`}
            onClick={onPlay}
            aria-label={tr.listenAria}
            title={!audioPending ? tr.listen : tr.listenLater}
          >
            {isCurrent ? "❚❚" : "▶"}
          </button>
        </div>

        <div className="cell target td-target" lang={langCode}>
          {s.target}
          {s.romanized && <small className="roman">{s.romanized}</small>}
        </div>

        <div
          className={`cell native td-native ${hiddenNative ? "veiled" : ""}`}
          onClick={() => !swipedRecentlyRef.current && hiddenNative && onReveal()}
          title={hiddenNative ? tr.reveal : undefined}
        >
          {s.native}
        </div>

        <div className="cell td-ampel">
          <div className="ampel" role="radiogroup" aria-label={tr.ratingGroup}>
            {([1, 2, 3] as Rating[]).map((r) => (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={s.rating === r}
                className={`light l${r} ${s.rating === r ? "on" : ""}`}
                onClick={() => onRate(r)}
                title={ratingLabels[r]}
                aria-label={ratingLabels[r]}
              />
            ))}
          </div>
        </div>

        <div className="cell td-ask">
          <div className="row-actions">
            <button
              type="button"
              className={`ask-btn archive-hover-btn ${archivedMode ? "restore-btn" : ""}`}
              title={archivedMode ? tr.restoreAction : tr.archiveAction}
              aria-label={archivedMode ? tr.restoreAction : tr.archiveAction}
              onClick={onToggleArchive}
            >
              {archivedMode ? <RestoreIcon /> : <ArchiveIcon />}
            </button>
            <button
              type="button"
              className="ask-btn"
              title={tr.askTutor}
              aria-label={tr.askTutor}
              onClick={onAsk}
            >
              ?
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
