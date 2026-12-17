import { useEffect, useRef, useState } from "react";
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

const SWIPE_ACTIVATE = 16;
const SWIPE_THRESHOLD = 68;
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
  const [settling, setSettling] = useState(false);
  const [dismissing, setDismissing] = useState(false);

  const startRef = useRef<{ x: number; y: number; scrollY: number; t: number; id: number; locked: "h" | "v" | null } | null>(null);
  const dxRef = useRef(0);
  const lastDirRef = useRef<-1 | 1>(-1);
  const swipedRecentlyRef = useRef(false);
  const settleTimerRef = useRef<number | null>(null);
  const dismissTimerRef = useRef<number | null>(null);
  const swipedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current);
      if (dismissTimerRef.current) window.clearTimeout(dismissTimerRef.current);
      if (swipedTimerRef.current) window.clearTimeout(swipedTimerRef.current);
    };
  }, []);

  const clearSettleTimer = () => {
    if (settleTimerRef.current) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
  };

  const snapBack = () => {
    const hadOffset = dxRef.current !== 0;
    dxRef.current = 0;
    setDragging(false);
    setDx(0);
    clearSettleTimer();
    if (hadOffset) {
      setSettling(true);
      settleTimerRef.current = window.setTimeout(() => {
        setSettling(false);
        settleTimerRef.current = null;
      }, 240);
    } else {
      setSettling(false);
    }
  };

  const commitSwipe = (dir: -1 | 1) => {
    clearSettleTimer();
    lastDirRef.current = dir;
    dxRef.current = dir * 260;
    setSettling(false);
    setDismissing(true);
    setDragging(false);
    setDx(dir * 260);
    dismissTimerRef.current = window.setTimeout(() => {
      onToggleArchive();
    }, 170);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dismissing) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, a, input, select")) return;
    startRef.current = { x: e.clientX, y: e.clientY, scrollY: window.scrollY, t: performance.now(), id: e.pointerId, locked: null };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = startRef.current;
    if (!st || st.id !== e.pointerId || st.locked === "v") return;

    const deltaX = e.clientX - st.x;
    const deltaY = e.clientY - st.y;

    if (!st.locked) {
      if (Math.abs(window.scrollY - st.scrollY) > 2) {
        st.locked = "v";
        return;
      }
      if (Math.abs(deltaY) > 8 && Math.abs(deltaY) >= Math.abs(deltaX) * 0.75) {
        st.locked = "v";
        return;
      }
      // Aktiv: nach links wischen -> Archiv; im Archiv: nach rechts ODER links wischen -> Zurückholen
      const horizontalTrigger = archivedMode ? Math.abs(deltaX) > SWIPE_ACTIVATE : deltaX < -SWIPE_ACTIVATE;
      if (horizontalTrigger && Math.abs(deltaX) > Math.abs(deltaY) * 1.8) {
        st.locked = "h";
        st.x = e.clientX - Math.sign(deltaX) * 2;
        st.t = performance.now();
        clearSettleTimer();
        setSettling(false);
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

    const dragX = e.clientX - st.x;
    const clamped = archivedMode
      ? Math.max(-MAX_PULL, Math.min(MAX_PULL, dragX))
      : Math.max(-MAX_PULL, Math.min(0, dragX));
    if (clamped !== 0) lastDirRef.current = clamped > 0 ? 1 : -1;
    dxRef.current = clamped;
    setDx(clamped);
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    const st = startRef.current;
    if (!st || st.id !== e.pointerId) return;
    startRef.current = null;

    if (st.locked !== "h") return;

    swipedRecentlyRef.current = true;
    if (swipedTimerRef.current) window.clearTimeout(swipedTimerRef.current);
    swipedTimerRef.current = window.setTimeout(() => {
      swipedRecentlyRef.current = false;
      swipedTimerRef.current = null;
    }, 180);

    if (cancelled) {
      snapBack();
      return;
    }

    const dragX = e.clientX - st.x;
    const dt = Math.max(1, performance.now() - st.t);
    const dist = archivedMode ? Math.abs(dragX) : -dragX;
    const velocity = dist / dt; // px / ms

    if (dist >= SWIPE_THRESHOLD || (dist >= 40 && velocity > 0.42)) {
      commitSwipe(dragX >= 0 ? 1 : -1);
    } else {
      snapBack();
    }
  };

  const showSwipeBg = dragging || dx !== 0 || settling || dismissing;
  const readyToTrigger = archivedMode ? Math.abs(dx) >= SWIPE_THRESHOLD : dx <= -SWIPE_THRESHOLD;
  const swipingRight = dx !== 0 ? dx > 0 : lastDirRef.current > 0;

  return (
    <div className={`swipe-row ${dismissing ? "dismissing" : ""}`}>
      {showSwipeBg && (
        <div
          className={`swipe-bg ${archivedMode ? "restore" : "archive"} ${swipingRight ? "from-left" : "from-right"} ${readyToTrigger ? "armed" : ""}`}
          aria-hidden="true"
        >
          <span className="swipe-bg-inner">
            {archivedMode ? <RestoreIcon /> : <ArchiveIcon />}
            <span>{archivedMode ? tr.restoreAction : tr.archiveShort}</span>
          </span>
        </div>
      )}

      <div
        id={`row-${s.id}`}
        className={`sentence-row ${isCurrent ? "current" : ""} r${s.rating} ${dragging ? "dragging" : ""} ${showSwipeBg ? "swiping" : ""}`}
        style={showSwipeBg ? { transform: `translate3d(${dx}px, 0, 0)` } : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => finishDrag(e, false)}
        onPointerCancel={(e) => finishDrag(e, true)}
        onTransitionEnd={(e) => {
          if (settling && e.target === e.currentTarget && e.propertyName === "transform") {
            clearSettleTimer();
            setSettling(false);
          }
        }}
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
