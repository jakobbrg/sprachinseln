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
import { canTalk, speakText, stopSpeaking, unlockSpeechAudio } from "../speech";
import { startLive, type LiveSession } from "../live";
import { ensureSttModel, getSttStatus, onSttStatus, supportsParakeet, type SttStatus } from "../stt";
import MicButton from "./MicButton";
import VoiceStage, { type VoiceOrbState } from "./VoiceStage";

export type InterviewMode = { kind: "language" } | { kind: "section"; sheetId: string };

const KICKOFF: ChatMsg = {
  role: "user",
  content: "(Start: Sag kurz Hallo und stell sofort deine erste Frage. Keine Erklärung der App.)",
};
const BATCH = 50;
const ZERO_BARS = [0, 0, 0, 0, 0];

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
  const messagesRef = useRef<ChatMsg[]>([]);
  messagesRef.current = messages;
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  busyRef.current = busy;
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

  // ---- Sprechen & lokales Sprachmodell (Parakeet TDT 0.6B v3)
  const talk = canTalk(s);
  const [voice, setVoice] = useState(s.voiceInterview && talk);
  const voiceRef = useRef(voice);
  voiceRef.current = voice;
  const [mic, setMic] = useState<{ msg: string; bad?: boolean }>({ msg: "" });
  const [stt, setStt] = useState<SttStatus>({ state: "missing", progress: 0, downloadedBytes: 0, totalBytes: 0 });
  const sttRef = useRef(stt);
  sttRef.current = stt;

  // Textmodus-Mikrofon
  const baseRef = useRef("");
  const inputValRef = useRef("");
  inputValRef.current = input;
  const [micState, setMicState] = useState<"idle" | "recording" | "finishing">("idle");
  const join = (a: string, b: string) => (a.trim() && b ? `${a.trim()} ${b}` : a.trim() || b);

  // Sprechmodus-Zustand (weißer Kreis + Audio-Visualisierung)
  const [voiceActivity, setVoiceActivity] = useState<"idle" | "listening" | "transcribing" | "speaking">("idle");
  const [audioLevel, setAudioLevel] = useState(0);
  const [audioBars, setAudioBars] = useState<number[]>(ZERO_BARS);
  const liveRef = useRef<LiveSession | null>(null);
  const turnTokenRef = useRef(0);
  const mountedRef = useRef(true);
  const needsParakeet = supportsParakeet(s.nativeCode);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
    if (!busy && !voice) inputRef.current?.focus();
  }, [messages, busy, voice]);

  useEffect(() => {
    mountedRef.current = true;
    let unlisten: (() => void) | null = null;
    if (needsParakeet) {
      getSttStatus().then((st) => mountedRef.current && setStt(st)).catch(() => {});
      onSttStatus((st) => mountedRef.current && setStt(st)).then((fn) => {
        if (mountedRef.current) unlisten = fn;
        else fn();
      });
    }
    return () => {
      mountedRef.current = false;
      turnTokenRef.current++;
      unlisten?.();
      liveRef.current?.cancel();
      liveRef.current = null;
      stopSpeaking();
    };
  }, [needsParakeet]);

  const stopVoiceSession = () => {
    turnTokenRef.current++;
    liveRef.current?.cancel();
    liveRef.current = null;
    stopSpeaking();
    setVoiceActivity("idle");
    setAudioLevel(0);
    setAudioBars(ZERO_BARS);
  };

  const prepareModel = async (): Promise<boolean> => {
    if (!needsParakeet || sttRef.current.state === "unsupported") return true;
    try {
      const st = await ensureSttModel(true);
      if (mountedRef.current) setStt(st);
      if (st.state === "unsupported") return !!s.openaiKey.trim();
      return true;
    } catch (e) {
      if (s.openaiKey.trim()) return true;
      setMic({ msg: String(e).replace(/^Error: /, ""), bad: true });
      return false;
    }
  };

  const readAloud = async (text: string, onAudio?: (lvl: number, bars: number[]) => void) => {
    try {
      await speakText(s, text, s.nativeCode, s.nativeLanguage, onAudio);
    } catch (e) {
      setMic({ msg: String(e).replace(/^Error: /, ""), bad: true });
    }
  };

  const finishListening = async () => {
    const sess = liveRef.current;
    liveRef.current = null;
    if (!sess) return;
    const my = turnTokenRef.current;
    setVoiceActivity("transcribing");
    setAudioLevel(0);
    setAudioBars(ZERO_BARS);
    try {
      const text = (await sess.stop()).trim();
      if (!mountedRef.current || my !== turnTokenRef.current) return;
      if (!text) {
        setVoiceActivity("idle");
        setMic({ msg: t().micEmpty, bad: true });
        return;
      }
      setMic({ msg: "" });
      setVoiceActivity("idle");
      send(text);
    } catch (e) {
      if (!mountedRef.current || my !== turnTokenRef.current) return;
      setVoiceActivity("idle");
      setMic({ msg: String(e).replace(/^Error: /, ""), bad: true });
    }
  };

  const startListening = async () => {
    if (!voiceRef.current || busyRef.current) return;
    stopSpeaking();
    liveRef.current?.cancel();
    liveRef.current = null;
    const my = ++turnTokenRef.current;
    setMic({ msg: "" });
    setError("");

    const ok = await prepareModel();
    if (!ok || !mountedRef.current || my !== turnTokenRef.current || !voiceRef.current) return;

    setVoiceActivity("listening");
    try {
      const sess = await startLive({
        settings: s,
        lang: s.nativeCode,
        onLevel: (lvl) => {
          if (mountedRef.current && my === turnTokenRef.current) setAudioLevel(lvl);
        },
        onSpectrum: (bars) => {
          if (mountedRef.current && my === turnTokenRef.current) setAudioBars(bars);
        },
        onPause: () => {
          if (mountedRef.current && my === turnTokenRef.current) finishListening();
        },
      });
      if (!mountedRef.current || my !== turnTokenRef.current || !voiceRef.current) {
        sess.cancel();
        return;
      }
      liveRef.current = sess;
    } catch (e) {
      if (!mountedRef.current || my !== turnTokenRef.current) return;
      setVoiceActivity("idle");
      setMic({ msg: String(e).replace(/^Error: /, ""), bad: true });
    }
  };

  const ask = async (history: ChatMsg[]) => {
    const my = ++turnTokenRef.current;
    setBusy(true);
    setError("");
    setMic({ msg: "" });
    try {
      let reply = await complete(s, system(), [KICKOFF, ...history]);
      if (!mountedRef.current || my !== turnTokenRef.current) return;
      if (reply.includes(DONE_MARK)) {
        reply = reply.replace(DONE_MARK, "").trim();
        setFinished(true);
        finishedRef.current = true;
      }
      setMessages([...history, { role: "assistant", content: reply }]);
      setBusy(false);
      const done = finishedRef.current;
      if (voiceRef.current) {
        setVoiceActivity("speaking");
        await readAloud(reply, (lvl, bars) => {
          if (mountedRef.current && my === turnTokenRef.current) {
            setAudioLevel(lvl);
            setAudioBars(bars);
          }
        });
        if (!mountedRef.current || my !== turnTokenRef.current) return;
        setVoiceActivity("idle");
        setAudioLevel(0);
        setAudioBars(ZERO_BARS);
        // Nach dem Vorlesen automatisch zuhören – freihändig ab der ersten Frage
        if (voiceRef.current && !done) {
          startListening();
        }
      }
    } catch (e) {
      if (!mountedRef.current || my !== turnTokenRef.current) return;
      setError(String(e).replace(/^Error: /, ""));
      setBusy(false);
      setVoiceActivity("idle");
    }
  };

  const start = () => {
    unlockSpeechAudio();
    setPhase("chat");
    if (voiceRef.current && needsParakeet) {
      ensureSttModel(true).catch(() => {});
    }
    ask([]);
  };

  const send = (spoken?: string) => {
    const text = (spoken ?? input).trim();
    if (!text || busyRef.current) return;
    stopSpeaking();
    const next = [...messagesRef.current, { role: "user" as const, content: text }];
    setMessages(next);
    setInput("");
    ask(next);
  };

  const toggleVoice = (on: boolean) => {
    if (on) unlockSpeechAudio();
    stopVoiceSession();
    setVoice(on);
    voiceRef.current = on;
    setMic({ msg: "" });
    update((d) => ({ ...d, settings: { ...d.settings, voiceInterview: on } }));
    if (on && phase === "chat" && !busyRef.current && !finishedRef.current) {
      startListening();
    }
  };

  const answers = messages.filter((m) => m.role === "user").length;

  const generate = async () => {
    stopVoiceSession();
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

  // Zustand des weißen Kreises im Sprechmodus ableiten
  const orbState: VoiceOrbState =
    voiceActivity === "speaking" || voiceActivity === "listening" || voiceActivity === "transcribing"
      ? voiceActivity
      : busy
        ? "thinking"
        : needsParakeet && stt.state === "downloading"
          ? "downloading"
          : needsParakeet && stt.state === "loading"
            ? "loading"
            : "idle";

  const voiceError = error || (mic.bad ? mic.msg : "");

  const handleOrbClick = () => {
    unlockSpeechAudio();
    if (orbState === "listening") {
      finishListening();
    } else if (orbState === "speaking" || orbState === "idle") {
      startListening();
    }
  };

  const handleVoiceRetry = () => {
    if (error) {
      if (messages.length && messages.at(-1)!.role === "assistant") generate();
      else ask(messages);
    } else {
      startListening();
    }
  };

  return (
    <div className="modal-backdrop">
      <div className={`modal interview ${phase} ${phase === "chat" && voice ? "voice-only" : ""}`}>
        <header className="modal-head">
          <h2>{existing ? t().newSentencesFor(langLabel(existing.langCode, existing.language)) : t().newIsland}</h2>
          <div className="modal-head-actions">
            {phase === "chat" && talk && (
              <button
                type="button"
                className="btn ghost small"
                onClick={() => toggleVoice(!voice)}
              >
                {voice ? t().textSwitch : t().voiceSwitch}
              </button>
            )}
            {phase !== "generating" && (
              <button
                className="icon-btn"
                onClick={() => {
                  stopVoiceSession();
                  onClose();
                }}
                aria-label={t().close}
              >
                ✕
              </button>
            )}
          </div>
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
            {existing && <p className="lead">{t().sectionIntro}</p>}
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

        {phase === "chat" && voice && (
          <>
            <VoiceStage
              state={orbState}
              level={audioLevel}
              bars={audioBars}
              downloadProgress={stt.progress}
              finished={finished}
              error={voiceError}
              onOrbClick={handleOrbClick}
              onRetry={handleVoiceRetry}
            />
            <div className="chat-finish voice-foot">
              <span className="hint">{finished ? t().knowsEnough : t().answersSoFar(answers)}</span>
              <button className={`btn ${finished ? "pulse" : "ghost"}`} disabled={busy || answers < 3} onClick={generate}>
                {t().createN(count)}
              </button>
            </div>
          </>
        )}

        {phase === "chat" && !voice && (
          <>
            <div className="chat-list" ref={listRef}>
              {messages.map((m, i) => (
                <div key={i} className={`bubble ${m.role}`}>
                  {m.content}
                  {talk && m.role === "assistant" && (
                    <button className="replay" onClick={() => (unlockSpeechAudio(), readAloud(m.content))} title={t().replay} aria-label={t().replay}>
                      ▶
                    </button>
                  )}
                </div>
              ))}
              {busy && <div className="bubble assistant typing">…</div>}
              {error && (
                <div className="error-box">
                  {error}
                  <button
                    className="btn ghost small"
                    onClick={() => (messages.length && messages.at(-1)!.role === "assistant" ? generate() : ask(messages))}
                  >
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
                  onState={(st) => {
                    if (st === "recording") baseRef.current = inputValRef.current;
                    setMicState(st);
                  }}
                  onStatus={(msg, bad) => setMic({ msg, bad })}
                  onLive={(text) => setInput(join(baseRef.current, text))}
                  onText={(text) => setInput(join(baseRef.current, text))}
                />
              )}
              <button className="btn" onClick={() => send()} disabled={busy || !input.trim()}>
                {t().send}
              </button>
            </div>
            <div className={`mic-hint ${mic.bad ? "bad" : ""}`}>{talk ? mic.msg : t().micNeedsKey}</div>
            <div className="chat-finish">
              <span className="hint">{finished ? t().knowsEnough : t().answersSoFar(answers)}</span>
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
