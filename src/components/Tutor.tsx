import { useEffect, useRef, useState } from "react";
import type { AppData, ChatMsg, Sheet } from "../types";
import { mapSheet, type Updater } from "../store";
import { complete } from "../llm";
import { tutorSystem } from "../prompts";
import Markdown from "./Markdown";
import { t } from "../i18n";
import { canTalk } from "../speech";
import MicButton from "./MicButton";
import { langLabel } from "../languages";

const bubbleSize = () => (typeof window !== "undefined" && window.innerWidth <= 700 ? 54 : 64);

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
  const [mic, setMic] = useState<{ msg: string; bad?: boolean }>({ msg: "" });
  // Text, der vor dem Sprechen schon im Feld stand
  const baseRef = useRef("");
  const inputRef = useRef("");
  inputRef.current = input;
  const [size, setSize] = useState(bubbleSize);
  const [pos, setPos] = useState(() => {
    const s = bubbleSize();
    return data.settings.bubblePos ?? { x: window.innerWidth - s - 20, y: window.innerHeight - s - 24 };
  });
  const drag = useRef<{ dx: number; dy: number; moved: boolean } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;

  // Im Fenster halten
  const clamp = (p: { x: number; y: number }, s = size) => ({
    x: Math.min(Math.max(8, p.x), window.innerWidth - s - 8),
    y: Math.min(Math.max(8, p.y), window.innerHeight - s - 16),
  });
  useEffect(() => {
    const onResize = () => {
      const s = bubbleSize();
      setSize(s);
      setPos((p) => clamp(p, s));
    };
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

  // Panel je nach Position der Blase links/rechts bzw. oben/unten öffnen (auf Mobil Vollbild über CSS)
  const panelW = Math.min(420, window.innerWidth - 32);
  const panelH = Math.min(560, window.innerHeight - 120);
  const left = pos.x + size / 2 > window.innerWidth / 2 ? pos.x + size - panelW : pos.x;
  const top = pos.y > window.innerHeight / 2 ? pos.y - panelH - 12 : pos.y + size + 12;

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
              <strong>{t().tutorTitle}</strong>
              <span>{t().tutorSub(langLabel(sheet.langCode, sheet.language))}</span>
            </div>
            <div className="tutor-actions">
              {sheet.tutor.length > 0 && (
                <button
                  className="link"
                  onClick={() => update((d) => mapSheet(d, sheet.id, (sh) => ({ ...sh, tutor: [] })))}
                  title={t().clearTitle}
                >
                  {t().clear}
                </button>
              )}
              <button className="icon-btn small" onClick={() => setOpen(false)} aria-label={t().close}>
                ✕
              </button>
            </div>
          </header>
          <div className="tutor-list" ref={listRef}>
            {sheet.tutor.length === 0 && (
              <div className="tutor-empty">
                <p>{t().askMe(langLabel(sheet.langCode, sheet.language))}</p>
                {[
                  t().tutorQ1,
                  t().tutorQ2,
                  t().tutorQ3(langLabel(sheet.langCode, sheet.language)),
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
              placeholder={t().askPlaceholder}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send(input);
                }
              }}
            />
            {canTalk(data.settings) && (
              <MicButton
                settings={data.settings}
                disabled={busy}
                onState={(st) => {
                  if (st === "recording") baseRef.current = inputRef.current;
                }}
                onStatus={(msg, bad) => setMic({ msg, bad })}
                onLive={(text) => setInput(baseRef.current.trim() ? `${baseRef.current.trim()} ${text}` : text)}
                onText={(text) => setInput(baseRef.current.trim() ? `${baseRef.current.trim()} ${text}` : text)}
              />
            )}
            <button className="btn" onClick={() => send(input)} disabled={busy || !input.trim()}>
              {t().ask}
            </button>
          </div>
          {mic.msg && <div className={`mic-hint ${mic.bad ? "bad" : ""}`}>{mic.msg}</div>}
        </section>
      )}
      <button
        className={`tutor-bubble ${open ? "open" : ""}`}
        style={{ left: pos.x, top: pos.y, width: size, height: size }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        title={t().tutorBubble}
        aria-label={t().tutorOpen}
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
