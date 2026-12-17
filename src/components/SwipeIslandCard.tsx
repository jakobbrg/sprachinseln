import { useEffect, useRef, useState, type ReactNode } from "react";
import { t } from "../i18n";

const ACTION_WIDTH = 104;
const OPEN_THRESHOLD = 46;
const MAX_OVERPULL = 26;

function TrashIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 6h18" />
      <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
    </svg>
  );
}

export default function SwipeIslandCard({
  sheetId,
  langName,
  isOpen,
  onSwipeOpen,
  onSwipeClose,
  onRequestDelete,
  children,
}: {
  sheetId: string;
  langName: string;
  isOpen: boolean;
  onSwipeOpen: () => void;
  onSwipeClose: () => void;
  onRequestDelete: () => void;
  children: ReactNode;
}) {
  const tr = t();
  const [dragDx, setDragDx] = useState<number | null>(null);
  const dragging = dragDx !== null;

  const startRef = useRef<{
    x: number;
    y: number;
    t: number;
    id: number;
    baseDx: number;
    locked: "h" | "v" | null;
  } | null>(null);
  const swipedRecentlyRef = useRef(false);
  const swipeTimerRef = useRef<number | null>(null);
  const wheelAccRef = useRef(0);
  const wheelTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (swipeTimerRef.current) window.clearTimeout(swipeTimerRef.current);
      if (wheelTimerRef.current) window.clearTimeout(wheelTimerRef.current);
    };
  }, []);

  const dx = dragDx ?? (isOpen ? -ACTION_WIDTH : 0);
  const revealRatio = Math.min(1, Math.max(0, -dx / ACTION_WIDTH));

  const markSwipedRecently = () => {
    swipedRecentlyRef.current = true;
    if (swipeTimerRef.current) window.clearTimeout(swipeTimerRef.current);
    swipeTimerRef.current = window.setTimeout(() => {
      swipedRecentlyRef.current = false;
    }, 240);
  };

  const clampDrag = (raw: number) => {
    if (raw >= 0) return 0;
    if (raw >= -ACTION_WIDTH) return raw;
    const extra = -raw - ACTION_WIDTH;
    return -ACTION_WIDTH - Math.min(MAX_OVERPULL, extra * 0.28);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    startRef.current = {
      x: e.clientX,
      y: e.clientY,
      t: performance.now(),
      id: e.pointerId,
      baseDx: isOpen ? -ACTION_WIDTH : 0,
      locked: null,
    };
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
      const horizontalTrigger = isOpen ? Math.abs(deltaX) > 10 : deltaX < -10;
      if (horizontalTrigger && Math.abs(deltaX) > Math.abs(deltaY) * 1.15) {
        st.locked = "h";
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* ignorieren */
        }
      } else {
        return;
      }
    }

    setDragDx(clampDrag(st.baseDx + deltaX));
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = startRef.current;
    if (!st || st.id !== e.pointerId) return;
    startRef.current = null;

    if (st.locked !== "h") {
      setDragDx(null);
      return;
    }

    markSwipedRecently();

    const deltaX = e.clientX - st.x;
    const dt = Math.max(1, performance.now() - st.t);
    const velocityX = deltaX / dt; // negativ = nach links, positiv = nach rechts
    const finalDx = clampDrag(st.baseDx + deltaX);

    setDragDx(null);

    if (isOpen) {
      if (finalDx > -(ACTION_WIDTH - 34) || (deltaX > 24 && velocityX > 0.35)) {
        onSwipeClose();
      } else {
        onSwipeOpen();
      }
    } else {
      if (-finalDx >= OPEN_THRESHOLD || (-deltaX >= 28 && velocityX < -0.35)) {
        onSwipeOpen();
      } else {
        onSwipeClose();
      }
    }
  };

  const cancelDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = startRef.current;
    if (!st || st.id !== e.pointerId) return;
    startRef.current = null;
    setDragDx(null);
  };

  // Zwei-Finger-Wischen nach links/rechts auf macOS-Trackpads
  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) * 1.2 || Math.abs(e.deltaX) < 3) return;
    if (wheelAccRef.current !== 0 && Math.sign(wheelAccRef.current) !== Math.sign(e.deltaX)) {
      wheelAccRef.current = 0;
    }
    wheelAccRef.current += e.deltaX;
    if (wheelTimerRef.current) window.clearTimeout(wheelTimerRef.current);
    wheelTimerRef.current = window.setTimeout(() => {
      wheelAccRef.current = 0;
    }, 180);

    if (!isOpen && wheelAccRef.current >= 36) {
      wheelAccRef.current = 0;
      onSwipeOpen();
    } else if (isOpen && wheelAccRef.current <= -36) {
      wheelAccRef.current = 0;
      onSwipeClose();
    }
  };

  const handleContentClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (swipedRecentlyRef.current) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (isOpen) {
      e.preventDefault();
      e.stopPropagation();
      onSwipeClose();
    }
  };

  return (
    <div
      className={`island-swipe ${isOpen ? "revealed" : ""} ${dragging ? "swiping" : ""}`}
      data-swipe-island={sheetId}
    >
      <div
        className="island-swipe-actions"
        style={dragging ? { opacity: Math.min(1, revealRatio * 1.4) } : undefined}
        aria-hidden={!isOpen}
      >
        <button
          type="button"
          className="island-delete-btn"
          onClick={onRequestDelete}
          tabIndex={isOpen ? 0 : -1}
          aria-label={`${tr.deleteIsland}: ${langName}`}
          title={tr.deleteIsland}
        >
          <TrashIcon />
          <span>{tr.deleteShort}</span>
        </button>
      </div>

      <div
        className="island-swipe-content"
        style={dx !== 0 ? { transform: `translate3d(${dx}px, 0, 0)` } : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={cancelDrag}
        onWheel={onWheel}
        onClickCapture={handleContentClickCapture}
      >
        {children}
      </div>
    </div>
  );
}
