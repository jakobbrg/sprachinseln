import { useEffect, useRef, useState } from "react";
import type { AppData, ChatMsg, Section, Sentence, Sheet } from "../types";
import { mapSheet, uid, allSentences, type Updater } from "../store";
import { complete, extractJson } from "../llm";
import {
  DONE_MARK,
  batchThemes,
  interviewerSystem,
  profilePrompt,
  profileSystem,
  sentencesPrompt,
  sentencesSystem,
} from "../prompts";
import { LANGUAGES, LEVELS, langByCode, langLabel, levelLabel } from "../languages";
import { t, getUiLang } from "../i18n";
import { computeProgress, stageFromLevel, stagesForBatches } from "../progress";
import { canTalk, speakText, stopSpeaking } from "../speech";
import MicButton from "./MicButton";

export type InterviewMode = { kind: "language" } | { kind: "section"; sheetId: string };

const KICKOFF: ChatMsg = {
  role: "user",
  content: "(Start: Sag kurz Hallo und stell sofort deine erste Frage. Keine Erklärung der App.)",
};
const BATCH = 50;

export default function Interview({
  data,
  mode,
  update,
  onClose,
  onDone,
}: {
  data: AppData;
  mode: InterviewMode;
  update: Updater;
  onClose: () => void;
  onDone: (sheetId: string) => void;
}) {
  const s = data.settings;
  const existing = mode.kind === "section" ? data.sheets.find((x) => x.id === mode.sheetId) : undefined;
  const [phase, setPhase] = useState<"setup" | "chat" | "generating">("setup");
  const [langCode, setLangCode] = useState(existing?.langCode ?? "");
  const [level, setLevel] = useState(existing?.level ?? LEVELS[0]);
  const [count, setCount] = useState(200);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [finished, setFinished] = useState(false);
  const finishedRef = useRef(false);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState({ done: 0, total: 0, label: "" });
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const lang = langByCode(langCode);
  const language = existing?.language ?? lang?.name ?? "";
  const taken = new Set(data.sheets.map((x) => x.langCode));

  const system = () =>
    interviewerSystem({
      native: s.nativeLanguage,
      language,
      level,
      count,
      profile: data.profile,
      existingTopics: existing?.sections.map((x) => x.title),
    });

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
    if (!busy) inputRef.current?.focus();
  }, [messages, busy]);

  // ---- Sprechen
  const talk = canTalk(s);
  const [voice, setVoice] = useState(s.voiceInterview && talk);
  const voiceRef = useRef(voice);
  voiceRef.current = voice;
  const [mic, setMic] = useState<{ msg: string; bad?: boolean }>({ msg: "" });
  useEffect(() => () => stopSpeaking(), []);
  const readAloud = (text: string) =>
    speakText(s, text, s.nativeCode, s.nativeLanguage).catch((e) => setMic({ msg: String(e).replace(/^Error: /, ""), bad: true }));
  // Live-Mitschrift: Text, der vor dem Sprechen schon im Feld stand, bleibt erhalten
  const baseRef = useRef("");
  const inputValRef = useRef("");
  inputValRef.current = input;
  const [micState, setMicState] = useState<"idle" | "recording" | "finishing">("idle");
  const join = (a: string, b: string) => (a.trim() && b ? `${a.trim()} ${b}` : a.trim() || b);
  // Gesprächsmodus: wer per Sprache antwortet, kann freihändig weitersprechen
  const spokenRef = useRef(false);
  const [listen, setListen] = useState(0);
  const toggleVoice = (on: boolean) => {
    setVoice(on);
    if (!on) stopSpeaking();
    update((d) => ({ ...d, settings: { ...d.settings, voiceInterview: on } }));
  };

  const ask = async (history: ChatMsg[]) => {
    setBusy(true);
    setError("");
    try {
      let reply = await complete(s, system(), [KICKOFF, ...history]);
      if (reply.includes(DONE_MARK)) {
        reply = reply.replace(DONE_MARK, "").trim();
        setFinished(true);
        finishedRef.current = true;
      }
      setMessages([...history, { role: "assistant", content: reply }]);
      const done = finishedRef.current;
      if (voiceRef.current)
        readAloud(reply).then(() => {
          // Nach dem Vorlesen gleich wieder zuhören – wie in einem echten Gespräch
          if (voiceRef.current && spokenRef.current && !done) setListen((n) => n + 1);
        });
    } catch (e) {
      setError(String(e).replace(/^Error: /, ""));
    } finally {
      setBusy(false);
    }
  };

  const start = () => {
    setPhase("chat");
    ask([]);
  };

  const send = (spoken?: string) => {
    spokenRef.current = spoken !== undefined;
    const text = (spoken ?? input).trim();
    if (!text || busy) return;
    stopSpeaking();
    const next = [...messages, { role: "user" as const, content: text }];
    setMessages(next);
    setInput("");
    ask(next);
  };

  const answers = messages.filter((m) => m.role === "user").length;

  const generate = async () => {
    stopSpeaking();
    setPhase("generating");
    setError("");
    const parts = Math.ceil(count / BATCH);
    setProgress({ done: 0, total: parts + 1, label: t().summarizing });
    try {
      const transcript = messages
        .map((m) => `${m.role === "user" ? "Lernende Person" : "Interviewer"}: ${m.content}`)
        .join("\n");
      const sectionNo = (existing?.sections.length ?? 0) + 1;
      const prof = extractJson<{ profile: string; focus: string; title: string }>(
        await complete(s, profileSystem(s.nativeLanguage), [
          { role: "user", content: profilePrompt(data.profile, transcript, language, sectionNo) },
        ]),
      );
      let done = 1;
      setProgress({ done, total: parts + 1, label: t().writing(0, parts) });

      const avoid = existing ? allSentences(existing).map((x) => x.target) : [];
      const themes = batchThemes(language, !existing, parts);
      // Schwierigkeit folgt dem, was die Person wirklich kann: aktuelle Stufe festigen, dann eine darüber
      const baseStage = existing?.baseStage ?? stageFromLevel(level);
      const startStage = existing ? computeProgress(existing).current : baseStage;
      const stages = stagesForBatches(startStage, parts);
      const runBatch = async (i: number): Promise<Sentence[]> => {
        const size = Math.min(BATCH, count - i * BATCH);
        const prompt = sentencesPrompt({
          language,
          native: s.nativeLanguage,
          level,
          profile: prof.profile,
          focus: prof.focus,
          theme: themes[i],
          stage: stages[i],
          count: size,
          avoid,
          nonLatin: !!(lang ?? langByCode(existing?.langCode ?? ""))?.nonLatin,
        });
        let lastErr: unknown;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const raw = extractJson<{ t: string; n: string; r?: string }[]>(
              await complete(s, sentencesSystem(language, s.nativeLanguage), [{ role: "user", content: prompt }]),
            );
            const out = raw
              .filter((x) => x && typeof x.t === "string" && typeof x.n === "string" && x.t.trim())
              .map((x) => ({
                id: uid(),
                target: x.t.trim(),
                native: x.n.trim(),
                romanized: x.r?.trim() || undefined,
                rating: 0 as const,
                stage: stages[i],
              }));
            done++;
            setProgress({ done, total: parts + 1, label: t().writing(done - 1, parts) });
            return out;
          } catch (e) {
            lastErr = e;
          }
        }
        throw lastErr;
      };
      const batches = await Promise.all(Array.from({ length: parts }, (_, i) => runBatch(i)));

      // Doppelte Sätze entfernen
      const seen = new Set(avoid.map(norm));
      const sentences = batches.flat().filter((x) => {
        const k = norm(x.target);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      const section: Section = {
        id: uid(),
        title: t().sectionTitle(sectionNo, prof.title || t().aboutMe),
        createdAt: new Date().toISOString(),
        sentences,
      };

      let sheetId = existing?.id ?? "";
      if (existing) {
        update((d) => ({
          ...mapSheet(d, existing.id, (sh) => ({ ...sh, sections: [...sh.sections, section] })),
          profile: prof.profile || d.profile,
        }));
      } else {
        const sheet: Sheet = {
          id: uid(),
          language,
          langCode,
          level,
          createdAt: new Date().toISOString(),
          sections: [section],
          tutor: [],
          baseStage,
          stageSeen: baseStage,
        };
        sheetId = sheet.id;
        update((d) => ({ ...d, sheets: [...d.sheets, sheet], profile: prof.profile || d.profile }));
      }
      onDone(sheetId);
    } catch (e) {
      setError(String(e).replace(/^Error: /, ""));
      setPhase("chat");
    }
  };

  return (
    <div className="modal-backdrop">
      <div className={`modal interview ${phase}`}>
        <header className="modal-head">
          <h2>{existing ? t().newSentencesFor(langLabel(existing.langCode, existing.language)) : t().newIsland}</h2>
          {phase !== "generating" && (
            <button className="icon-btn" onClick={onClose} aria-label={t().close}>
              ✕
            </button>
          )}
        </header>

        {phase === "setup" && (
          <div className="modal-body">
            {!existing && (
              <>
                <h3>{t().whichLanguage}</h3>
                <div className="lang-grid">
                  {LANGUAGES.filter((l) => l.code !== s.nativeCode).map((l) => (
                    <button
                      key={l.code}
                      disabled={taken.has(l.code)}
                      className={`lang-pick ${langCode === l.code ? "active" : ""}`}
                      onClick={() => setLangCode(l.code)}
                    >
                      <b>{l.endonym}</b>
                      <span>{getUiLang() === "en" ? l.en : l.name}</span>
                    </button>
                  ))}
                </div>
                <h3>{t().howWell}</h3>
                <div className="chips">
                  {LEVELS.map((l) => (
                    <button key={l} className={`chip ${level === l ? "active" : ""}`} onClick={() => setLevel(l)}>
                      {levelLabel(l)}
                    </button>
                  ))}
                </div>
              </>
            )}
            {existing && (
              <p className="lead">{t().sectionIntro}</p>
            )}
            <h3>{t().howMany}</h3>
            <div className="chips">
              {[50, 100, 200].map((n) => (
                <button key={n} className={`chip ${count === n ? "active" : ""}`} onClick={() => setCount(n)}>
                  {n}
                </button>
              ))}
            </div>
            <footer className="modal-foot inline">
              <button className="btn big" disabled={!existing && !langCode} onClick={start}>
                {t().startInterview}
              </button>
            </footer>
          </div>
        )}

        {phase === "chat" && (
          <>
            <div className="chat-list" ref={listRef}>
              {messages.map((m, i) => (
                <div key={i} className={`bubble ${m.role}`}>
                  {m.content}
                  {talk && m.role === "assistant" && (
                    <button className="replay" onClick={() => readAloud(m.content)} title={t().replay} aria-label={t().replay}>
                      ▶
                    </button>
                  )}
                </div>
              ))}
              {busy && <div className="bubble assistant typing">…</div>}
              {error && (
                <div className="error-box">
                  {error}
                  <button className="btn ghost small" onClick={() => (messages.length && messages.at(-1)!.role === "assistant" ? generate() : ask(messages))}>
                    {t().retry}
                  </button>
                </div>
              )}
            </div>
            <div className="chat-input">
              <textarea
                ref={inputRef}
                rows={2}
                className={micState === "recording" ? "live" : ""}
                value={input}
                placeholder={finished ? t().addMore : t().yourAnswer}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    send();
                  }
                }}
                disabled={busy}
              />
              {talk && (
                <MicButton
                  settings={s}
                  lang={s.nativeCode}
                  disabled={busy}
                  autoSend={voice}
                  listenSignal={listen}
                  onState={(st) => {
                    if (st === "recording") baseRef.current = inputValRef.current;
                    setMicState(st);
                  }}
                  onStatus={(msg, bad) => setMic({ msg, bad })}
                  onLive={(text) => setInput(join(baseRef.current, text))}
                  onText={(text) => {
                    const full = join(baseRef.current, text);
                    if (voiceRef.current) send(full);
                    else setInput(full);
                  }}
                />
              )}
              <button className="btn" onClick={() => send()} disabled={busy || !input.trim()}>
                {t().send}
              </button>
            </div>
            <div className={`mic-hint ${mic.bad ? "bad" : ""}`}>{talk ? mic.msg : t().micNeedsKey}</div>
            <div className="chat-finish">
              <div>
                <span className="hint">{finished ? t().knowsEnough : t().answersSoFar(answers)}</span>
                {talk && (
                  <label className="voice-toggle">
                    <input type="checkbox" checked={voice} onChange={(e) => toggleVoice(e.target.checked)} />
                    {t().voiceMode}
                  </label>
                )}
              </div>
              <button className={`btn ${finished ? "pulse" : "ghost"}`} disabled={busy || answers < 3} onClick={generate}>
                {t().createN(count)}
              </button>
            </div>
          </>
        )}

        {phase === "generating" && (
          <div className="modal-body generating">
            <div className="wave" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
            <p className="lead">{progress.label}</p>
            <div className="skill-bar big">
              <div style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} />
            </div>
            <p className="hint">{t().takesMinutes}</p>
          </div>
        )}
      </div>
    </div>
  );
}

const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
