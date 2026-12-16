/**
 * Stufen & echter Fortschritt.
 *
 * Jeder Satz gehört zu einer Stufe (1–8). Neue Sätze werden auf der Stufe erzeugt,
 * die die Person mit ihren Ampel-Bewertungen tatsächlich erreicht hat – nicht nach Lehrbuch.
 * Der Fortschritt in % entsteht nur aus den Bewertungen: Grün zählt voll, Gelb halb.
 */
import { LEVELS } from "./languages";
import type { Sentence, Sheet } from "./types";
import { allSentences } from "./store";

export interface StageDef {
  /** Satzlänge in Wörtern (für die KI) */
  words: [number, number];
  /** Grobe Einordnung, nur zur Orientierung */
  cefr: string;
  /** So viele „sitzende“ Sätze braucht die Stufe, um voll zu zählen */
  target: number;
  /** Anweisung an die KI (deutsch, wie alle Prompts) */
  prompt: string;
}

export const STAGES: StageDef[] = [
  {
    words: [3, 7],
    cefr: "A1",
    target: 25,
    prompt:
      "Knappe, direkte Sätze und Reaktionen, wie Muttersprachler sie im echten Leben sofort sagen. Alle nötigen Zeitformen und echte Grammatik dürfen schon vorkommen – nichts künstlich zurückhalten, nur kompakt halten.",
  },
  {
    words: [5, 10],
    cefr: "A1+",
    target: 35,
    prompt:
      "Lebendige Alltagssätze und Fragen über das eigene Leben. Gegenwart, Vergangenheit und Zukunft frei gemischt, mit typischen Gesprächsfloskeln, Füllwörtern und echten Verkürzungen.",
  },
  {
    words: [7, 13],
    cefr: "A2",
    target: 45,
    prompt:
      "Aus dem Alltag erzählen: Sätze mit weil/aber/wenn/obwohl verbinden, Erlebnisse, Pläne und Gewohnheiten mit natürlicher Grammatik, beliebigen Zeitformen und echtem Sprechrhythmus.",
  },
  {
    words: [9, 16],
    cefr: "A2+/B1",
    target: 55,
    prompt:
      "Echte Gespräche: Meinungen, Gefühle, Nachfragen, Widersprechen, Smalltalk und klare Begründungen. Natürliche Redewendungen, verschiedene Zeiten und Modi ohne Vereinfachung.",
  },
  {
    words: [12, 21],
    cefr: "B1",
    target: 65,
    prompt:
      "Längere Geschichten und Erklärungen: echte Nebensätze, Relativsätze, Bedingungen (Konjunktiv/Konditional), indirekte Rede und Anekdoten im natürlichen Erzählfluss mit Übergängen.",
  },
  {
    words: [15, 26],
    cefr: "B2",
    target: 75,
    prompt:
      "Komplex und natürlich klingen: mehrteilige Sätze mit Nebensätzen, Redewendungen, Ironie, Abschwächungen, Füllwörtern und schnellen umgangssprachlichen Formen wie in Serien, Podcasts und unter Freunden.",
  },
  {
    words: [18, 32],
    cefr: "C1",
    target: 85,
    prompt:
      "Anspruchsvoll diskutieren und differenzieren: lange, flüssig verbundene Sätze, hypothetische Szenarien, feine Nuancen, Einschränkungen, Argumentationen und wechselnde Register (locker vs. präzise).",
  },
  {
    words: [22, 40],
    cefr: "C2",
    target: 95,
    prompt:
      "Wie ein Muttersprachler auf vollem Niveau: lange, mehrteilige und stilistisch reiche gesprochene Sätze, feine Bedeutungsnuancen, Humor, kulturelle Anspielungen und komplexe Gedankengänge.",
  },
];

export const MAX_STAGE = STAGES.length;
/** Anteil, der auf einer Stufe sitzen muss (Grün voll, Gelb halb), damit die nächste beginnt */
export const UNLOCK_SHARE = 0.7;
/** Mindestens so viele Sätze müssen auf einer Stufe bewertet sein, um sie abzuschließen */
const UNLOCK_MIN = 15;

/** Startstufe aus der Selbsteinschätzung beim Anlegen */
export function stageFromLevel(level: string): number {
  const i = LEVELS.indexOf(level);
  return [1, 1, 2, 3, 5][i] ?? 1;
}

const segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter(undefined, { granularity: "word" }) : null;

/** Wörter eines Satzes (funktioniert auch für Sprachen ohne Leerzeichen) */
export function words(text: string): string[] {
  if (segmenter) {
    return [...segmenter.segment(text)].filter((s) => s.isWordLike).map((s) => s.segment.toLocaleLowerCase());
  }
  return text.toLocaleLowerCase().split(/[^\p{L}\p{N}']+/u).filter(Boolean);
}

/** Stufe eines Satzes; ältere Sätze ohne Stufe werden über die Länge eingeordnet */
export function stageOf(s: Sentence): number {
  if (s.stage) return s.stage;
  const n = words(s.target).length;
  let k = 1;
  STAGES.forEach((st, i) => {
    if (n >= st.words[0] + 1) k = i + 1;
  });
  return Math.min(k, MAX_STAGE);
}

const credit = (s: Sentence) => (s.rating === 3 ? 1 : s.rating === 2 ? 0.5 : 0);

export interface StageStat {
  stage: number;
  total: number;
  green: number;
  yellow: number;
  red: number;
  /** Grün + halb Gelb */
  solid: number;
  /** solid / total */
  share: number;
  /** unterhalb der Einstiegsstufe – gilt durch die Selbsteinschätzung als gekonnt */
  assumed: boolean;
  done: boolean;
}

export interface Progress {
  stages: StageStat[];
  /** Stufe, auf der die Person gerade lernt */
  current: number;
  base: number;
  /** 0–100, nur aus Bewertungen */
  percent: number;
  /** verschiedene Wörter in grünen Sätzen */
  activeWords: number;
  greens: number;
  /** Wie viele „sitzende“ Sätze auf der aktuellen Stufe noch fehlen */
  toNext: number;
  /** Auf der aktuellen Stufe gibt es zu wenige Sätze – neue holen */
  needsSentences: boolean;
}

export function computeProgress(sheet: Sheet): Progress {
  const base = sheet.baseStage ?? stageFromLevel(sheet.level);
  const all = allSentences(sheet);
  const stages: StageStat[] = STAGES.map((_, i) => ({
    stage: i + 1,
    total: 0,
    green: 0,
    yellow: 0,
    red: 0,
    solid: 0,
    share: 0,
    assumed: i + 1 < base,
    done: false,
  }));
  const vocab = new Set<string>();
  let greens = 0;
  for (const s of all) {
    const st = stages[stageOf(s) - 1];
    st.total++;
    if (s.rating === 3) {
      st.green++;
      greens++;
      words(s.target).forEach((w) => vocab.add(w));
    } else if (s.rating === 2) st.yellow++;
    else if (s.rating === 1) st.red++;
    st.solid += credit(s);
  }
  for (const st of stages) {
    st.share = st.total ? st.solid / st.total : 0;
    st.done = st.assumed || (st.solid >= UNLOCK_MIN && st.share >= UNLOCK_SHARE);
  }

  let current = base;
  while (current < MAX_STAGE && stages[current - 1].done) current++;

  // Jede Stufe zählt gleich viel; voll zählt sie erst mit genug sitzenden Sätzen.
  // Eingestufte Stufen zählen mit, damit Fortgeschrittene nicht bei 0 starten.
  const per = 100 / MAX_STAGE;
  const raw = stages.reduce((sum, st) => {
    if (st.assumed) return sum + per;
    return sum + per * Math.min(1, st.solid / STAGES[st.stage - 1].target);
  }, 0);

  const cur = stages[current - 1];
  const needSolid = Math.max(UNLOCK_MIN, Math.ceil(cur.total * UNLOCK_SHARE));
  const toNext = cur.done ? 0 : Math.max(0, Math.ceil(needSolid - cur.solid));

  return {
    stages,
    current,
    base,
    percent: Math.min(100, Math.round(raw)),
    activeWords: vocab.size,
    greens,
    toNext,
    // Unter UNLOCK_MIN Sätzen lässt sich die Stufe selbst mit lauter Grün nicht abschließen
    needsSentences: !cur.done && cur.total < UNLOCK_MIN,
  };
}

/**
 * Mindeststufe aus der bereits gelernten Satzmenge:
 * Auch wenn jemand nicht jedes Mal jede Ampel anklickt, werden Sätze ab 200 → 500 → 800 Sätzen
 * spürbar länger und komplexer, damit echtes Eintauchen entsteht.
 */
export function volumeStage(existingCount: number): number {
  if (existingCount >= 800) return 7;
  if (existingCount >= 650) return 6;
  if (existingCount >= 500) return 5;
  if (existingCount >= 350) return 4;
  if (existingCount >= 200) return 3;
  return 1;
}

/** Stufen für die Teile eines neuen Abschnitts: aktuelle Stufe (oder Volumen-Stufe) festigen, dann darüber strecken */
export function stagesForBatches(current: number, parts: number, existingCount = 0): number[] {
  const start = Math.min(MAX_STAGE, Math.max(current, volumeStage(existingCount)));
  if (parts <= 1) return [start];
  const up = Math.min(MAX_STAGE, start + 1);
  const half = Math.ceil(parts / 2);
  return Array.from({ length: parts }, (_, i) => (i < half ? start : up));
}

const today = () => new Date().toISOString().slice(0, 10);

/** Tagesstand in den Verlauf schreiben (ein Eintrag pro Tag) */
export function withHistory(sheet: Sheet): Sheet {
  const p = computeProgress(sheet);
  const entry = { d: today(), p: p.percent, g: p.greens, w: p.activeWords, s: p.current };
  const hist = (sheet.history ?? []).filter((h) => h.d !== entry.d);
  return { ...sheet, history: [...hist, entry].slice(-365) };
}

/** Wie viele grüne Sätze kamen in den letzten n Tagen dazu (realer Zuwachs, kann auch negativ sein) */
export function gainSince(sheet: Sheet, days: number): number {
  const hist = sheet.history ?? [];
  if (!hist.length) return 0;
  const cut = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const before = [...hist].reverse().find((h) => h.d < cut);
  const now = hist[hist.length - 1];
  return now.g - (before?.g ?? 0);
}

/** Tage in Folge (bis heute oder gestern), an denen bewertet wurde */
export function streak(sheet: Sheet): number {
  const days = new Set((sheet.history ?? []).map((h) => h.d));
  const d = new Date();
  if (!days.has(d.toISOString().slice(0, 10))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (days.has(d.toISOString().slice(0, 10))) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}
