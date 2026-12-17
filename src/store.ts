import type { AppData, Sentence, Sheet } from "./types";

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export type Updater = (fn: (d: AppData) => AppData) => void;

export function mapSheet(d: AppData, id: string, fn: (s: Sheet) => Sheet): AppData {
  return { ...d, sheets: d.sheets.map((s) => (s.id === id ? fn(s) : s)) };
}

export function mapSentence(d: AppData, sheetId: string, sentenceId: string, fn: (s: Sentence) => Sentence): AppData {
  return mapSheet(d, sheetId, (sh) => ({
    ...sh,
    sections: sh.sections.map((sec) =>
      sec.sentences.some((x) => x.id === sentenceId)
        ? { ...sec, sentences: sec.sentences.map((x) => (x.id === sentenceId ? fn(x) : x)) }
        : sec,
    ),
  }));
}

export const allSentences = (sh: Sheet) => sh.sections.flatMap((s) => s.sentences);
