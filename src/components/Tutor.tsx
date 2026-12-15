import { useEffect, useRef, useState } from "react";
import type { AppData, ChatMsg, Sheet } from "../types";
import { mapSheet, type Updater } from "../store";
import { complete } from "../llm";
import { tutorSystem } from "../prompts";
import Markdown from "./Markdown";

const SIZE = 64;

/** Verschiebbare Sprechblase → kleiner Sprachlehrer-Chat */
export default function Tutor({
  data,
  sheet,
  update,
  question,
  onQuestionTaken,
}: {
  data: AppData;
  sheet: Sheet;
  update: Updater;
  question: string | null;
  onQuestionTaken: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pos, setPos] = useState(() => data.settings.bubblePos ?? { x: window.innerWidth - SIZE - 28, y: window.innerHeight - SIZE - 28 });
  const drag = useRef<{ dx: number; dy: number; moved: boolean } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;

  // Im Fenster halten
  const clamp = (p: { x: number; y: number }) => ({
    x: Math.min(Math.max(8, p.x), window.innerWidth - SIZE - 8),
    y: Math.min(Math.max(8, p.y), window.innerHeight - SIZE - 8),
  });
  useEffect(() => {
    const onResize = () => setPos((p) => clamp(p));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [sheet.tutor.length, busy, open]);

  const send = async (text: string) => {
    const content = text.trim();
    if (!content || busy) return;
    setInput("");
    setError("");
    const history: ChatMsg[] = [...sheetRef.current.tutor, { role: "user", content }];
    update((d) => mapSheet(d, sheet.id, (sh) => ({ ...sh, tutor: history })));
    setBusy(true);
    try {
      const reply = await complete(data.settings, tutorSystem(sheetRef.current, data.settings.nativeLanguage, data.profile), history.slice(-20));
      update((d) => mapSheet(d, sheet.id, (sh) => ({ ...sh, tutor: [...sh.tutor, { role: "assistant", content: reply }] })));
    } catch (e) {
      setError(String(e).replace(/^Error: /, ""));
    } finally {
      setBusy(false);
    }
  };

  // Frage aus einer Tabellenzeile übernehmen
  useEffect(() => {
    if (question) {
      setOpen(true);
      send(question);
      onQuestionTaken();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question]);

  const onPointerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const next = clamp({ x: e.clientX - d.dx, y: e.clientY - d.dy });
    if (Math.abs(next.x - pos.x) + Math.abs(next.y - pos.y) > 3) d.moved = true;
    if (d.moved) setPos(next);
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.moved) update((x) => ({ ...x, settings: { ...x.settings, bubblePos: pos } }));
    else setOpen((o) => !o);
  };

  // Panel je nach Position der Blase links/rechts bzw. oben/unten öffnen
  const panelW = Math.min(420, window.innerWidth - 32);
  const panelH = Math.min(560, window.innerHeight - 120);
  const left = pos.x + SIZE / 2 > window.innerWidth / 2 ? pos.x + SIZE - panelW : pos.x;
  const top = pos.y > window.innerHeight / 2 ? pos.y - panelH - 12 : pos.y + SIZE + 12;

  return (
    <>
      {open && (
        <section
          className="tutor-panel"
          style={{
            width: panelW,
            height: panelH,
            left: Math.min(Math.max(16, left), window.innerWidth - panelW - 16),
            top: Math.min(Math.max(16, top), window.innerHeight - panelH - 16),
          }}
        >
          <header>
            <div>
              <strong>Dein Sprachlehrer</strong>
              <span>{sheet.language} · Grammatik, Wörter, Aussprache</span>
            </div>
            <div className="tutor-actions">
              {sheet.tutor.length > 0 && (
                <button
                  className="link"
                  onClick={() => update((d) => mapSheet(d, sheet.id, (sh) => ({ ...sh, tutor: [] })))}
                  title="Gespräch leeren"
                >
                  leeren
                </button>
              )}
              <button className="icon-btn small" onClick={() => setOpen(false)} aria-label="Schließen">
                ✕
              </button>
            </div>
          </header>
          <div className="tutor-list" ref={listRef}>
            {sheet.tutor.length === 0 && (
              <div className="tutor-empty">
                <p>Frag mich alles zu {sheet.language}:</p>
                {[
                  "Erklär mir die wichtigste Grammatik in meinen ersten Sätzen.",
                  "Welche 10 Wörter aus meinen Sätzen sind am nützlichsten?",
                  `Lass uns ein kurzes Gespräch auf ${sheet.language} üben.`,
                ].map((q) => (
                  <button key={q} className="chip" onClick={() => send(q)}>
                    {q}
                  </button>
                ))}
              </div>
            )}
            {sheet.tutor.map((m, i) => (
              <div key={i} className={`bubble ${m.role}`}>
                {m.role === "assistant" ? <Markdown text={m.content} /> : m.content}
              </div>
            ))}
            {busy && <div className="bubble assistant typing">…</div>}
            {error && <div className="error-box">{error}</div>}
          </div>
          <div className="chat-input">
            <textarea
              rows={2}
              value={input}
              placeholder="Frage stellen …"
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send(input);
                }
              }}
            />
            <button className="btn" onClick={() => send(input)} disabled={busy || !input.trim()}>
              Fragen
            </button>
          </div>
        </section>
      )}
      <button
        className={`tutor-bubble ${open ? "open" : ""}`}
        style={{ left: pos.x, top: pos.y, width: SIZE, height: SIZE }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        title="Sprachlehrer fragen (verschiebbar)"
        aria-label="Sprachlehrer öffnen"
      >
        <svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true">
          <path d="M8 10h32a4 4 0 0 1 4 4v16a4 4 0 0 1-4 4H22l-9 8v-8H8a4 4 0 0 1-4-4V14a4 4 0 0 1 4-4z" fill="currentColor" />
          <circle cx="16" cy="22" r="2.6" fill="var(--bubble-dots)" />
          <circle cx="24" cy="22" r="2.6" fill="var(--bubble-dots)" />
          <circle cx="32" cy="22" r="2.6" fill="var(--bubble-dots)" />
        </svg>
      </button>
    </>
  );
}
