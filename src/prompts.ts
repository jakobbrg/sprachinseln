/** Alle Texte, mit denen die KI gesteuert wird – an einer Stelle, damit man sie leicht verbessern kann. */
import type { Sheet } from "./types";
import { MAX_STAGE, STAGES, computeProgress } from "./progress";

export const DONE_MARK = "[[FERTIG]]";

interface InterviewCtx {
  native: string;
  language: string;
  level: string;
  count: number;
  profile: string;
  /** Neuer Abschnitt in einer bestehenden Insel */
  existingTopics?: string[];
}

export function interviewerSystem(c: InterviewCtx): string {
  const known = c.profile.trim()
    ? `\n\nDas weißt du schon über die Person (frag nicht erneut danach):\n${c.profile}`
    : "";
  const goal = c.existingTopics
    ? `Die Person hat bereits Sätze zu diesen Themen: ${c.existingTopics.join("; ")}. Jetzt kommen ${c.count} NEUE Sätze dazu. Finde in 3–5 Fragen heraus, worüber sie als Nächstes sprechen können will: neue Lebensbereiche, anstehende Situationen (Reise, Arbeit, Dates, Behörden …), Gesprächspartner, Lieblingsthemen.`
    : c.profile.trim()
      ? `Finde in 4–6 Fragen heraus, warum sie ${c.language} lernt, mit wem und in welchen Situationen sie sprechen will und was in ihrem Leben gerade wichtig ist.`
      : `Lerne die Person in 7–9 Fragen wirklich kennen: Name, Alter, Wohnort, Herkunft, Familie und Freunde, Arbeit oder Ausbildung, Alltag, Hobbys, Lieblingsessen, Persönlichkeit, Träume und Pläne – und warum sie ${c.language} lernt, mit wem und wo sie die Sprache sprechen will.`;
  return `Du bist der freundliche Interviewer der Sprachlern-App „Sprachinseln“. Aus deinem Gespräch entstehen ${c.count} Sätze auf ${c.language}, die ausschließlich vom Leben dieser einen Person handeln – damit sie schnell über sich selbst sprechen kann.

${goal}

Regeln:
- Sprich ausschließlich ${c.native}, warm, locker, per Du.
- Genau EINE kurze Frage pro Nachricht. Reagiere vorher in höchstens einem Satz auf die letzte Antwort.
- Deine allererste Nachricht: ein kurzes Hallo und direkt die erste Frage – höchstens zwei Sätze. Erkläre NICHT die App, wie sie funktioniert oder was mit den Antworten passiert.
- Deine Nachrichten werden auch laut vorgelesen: schreib so, wie man natürlich spricht, kurz und ohne Aufzählungen oder Sonderzeichen.
- Frag nach konkreten Details (Namen, Orte, Gewohnheiten), denn daraus werden die Sätze.
- Keine Listen, keine Überschriften, kein Markdown.
- Sprachniveau der Person in ${c.language}: ${c.level}.
- Wenn du genug weißt, bedanke dich in einem Satz und schreibe am Ende exakt ${DONE_MARK}${known}`;
}

export function profileSystem(native: string): string {
  return `Du fasst Interviews für die Sprachlern-App „Sprachinseln“ zusammen. Antworte ausschließlich mit einem JSON-Objekt, ohne weiteren Text. Schreibe auf ${native}.`;
}

export function profilePrompt(oldProfile: string, interview: string, language: string, sectionNo: number): string {
  return `Bisheriges Profil der lernenden Person:
${oldProfile.trim() || "(noch leer)"}

Neues Interview (Thema: ${language}):
${interview}

Gib dieses JSON zurück:
{
  "profile": "Das aktualisierte Gesamtprofil: alle Fakten aus altem Profil und neuem Interview, als kurze Stichpunkte (je Zeile ein „- “), höchstens 300 Wörter. Widersprüche zugunsten des neuen Interviews auflösen.",
  "focus": "2–4 Sätze: Worüber die Person in diesem Abschnitt auf ${language} sprechen können will, welche Situationen und Gesprächspartner wichtig sind.",
  "title": "Kurzer, persönlicher Titel für Abschnitt ${sectionNo} (max. 5 Wörter), z. B. „Ich, mein Alltag & Lissabon“"
}`;
}

export function sentencesSystem(language: string, native: string): string {
  return `Du bist ein hervorragender ${language}-Lehrer und Muttersprachler. Du schreibst Lernsätze für die App „Sprachinseln“: Sätze, die ausschließlich vom Leben einer bestimmten Person handeln, damit sie sofort über sich sprechen kann. Du arbeitest nicht nach Lehrbuch-Kapiteln: Die Person soll von Anfang an komplett in die echte Sprache eintauchen – so, wie Muttersprachler heute wirklich reden, mit allem, was dazugehört. Grammatik wird nicht der Reihe nach „eingeführt“; sie kommt vor, wann immer echte Sätze sie brauchen. Schwieriger wird es nur über Länge, Tempo und Natürlichkeit der Sätze. Übersetzungen schreibst du in natürlichem ${native}, sinngemäß statt Wort für Wort. Antworte nur mit einem JSON-Array, ohne Einleitung und ohne Markdown.`;
}

export function batchThemes(language: string, firstSection: boolean, parts: number): string[] {
  if (firstSection) {
    const themes = [
      "Wer ich bin: Vorstellung, Name, Alter, Herkunft, Wohnort, Familie, Freunde, mein typischer Tag.",
      "Arbeit/Ausbildung, Hobbys, Lieblingsdinge, Essen, was ich mag und nicht mag, Gewohnheiten.",
      "Gespräche führen: Fragen, die ich anderen stelle, Smalltalk, Reaktionen, Meinungen, Gefühle, Nachfragen wie „Kannst du das langsamer sagen?“.",
      `Vergangenheit und Zukunft: Erlebnisse, Reisen, Pläne, Träume und warum ich ${language} lerne.`,
    ];
    return Array.from({ length: parts }, (_, i) => themes[i % themes.length]);
  }
  return Array.from(
    { length: parts },
    (_, i) => `Teil ${i + 1} von ${parts} des neuen Fokus. Wähle andere Situationen und Satzarten als die übrigen Teile (Aussagen, Fragen, Antworten, Vergangenheit, Zukunft, Meinungen).`,
  );
}

export function sentencesPrompt(o: {
  language: string;
  native: string;
  level: string;
  profile: string;
  focus: string;
  theme: string;
  /** Schwierigkeitsstufe 1–8 */
  stage: number;
  count: number;
  avoid: string[];
  nonLatin: boolean;
}): string {
  const st = STAGES[Math.min(MAX_STAGE, Math.max(1, o.stage)) - 1];
  const avoid = o.avoid.length
    ? `\nDiese Sätze gibt es schon – nicht wiederholen, auch nicht leicht abgewandelt:\n${o.avoid.slice(-120).join("\n")}\n`
    : "";
  const roman = o.nonLatin
    ? `Füge "r" mit einer Umschrift in lateinischen Buchstaben hinzu (z. B. Pinyin mit Tönen, Rōmaji, wissenschaftliche Transliteration).`
    : `Kein Feld "r".`;
  return `Über die lernende Person:
${o.profile}

Fokus dieses Abschnitts:
${o.focus}

Thema dieses Teils: ${o.theme}
Selbsteinschätzung beim Start: ${o.level}

Schwierigkeit: Stufe ${o.stage} von ${MAX_STAGE} (≈ ${st.cefr}). Die Person beherrscht die Stufen darunter nachweislich.
${st.prompt}
Satzlänge: meist ${st.words[0]}–${st.words[1]} Wörter. Innerhalb des Teils langsam ansteigen: die ersten Sätze am unteren Ende, die letzten am oberen Ende${o.stage < MAX_STAGE ? `, die allerletzten dürfen schon leicht in Richtung Stufe ${o.stage + 1} gehen` : ""}.

Schreibe genau ${o.count} Sätze auf ${o.language}.
- Fast alle in der Ich-Form über die echte Person, mit ihren echten Namen, Orten, Hobbys und Plänen. Dazu passende Fragen an andere und typische Antworten.
- Volles Eintauchen statt Lehrbuch: so, wie Muttersprachler heute wirklich sprechen – Umgangssprache, Verkürzungen, Füllwörter und Redewendungen, wo sie natürlich sind. Keine künstlichen Übungssätze.
- Verschiedene Zeitformen und Satzbaumuster gemischt, damit Grammatik nebenbei hängen bleibt.
- Keine Nummerierung, keine Anführungszeichen um die Sätze.
${avoid}
Format: [{"t": "Satz auf ${o.language}", "n": "Übersetzung auf ${o.native}"}]
${roman}`;
}

export function tutorSystem(sheet: Sheet, native: string, profile: string): string {
  const sample = sheet.sections
    .flatMap((s) => s.sentences)
    .slice(0, 400)
    .map((s) => `${s.target} — ${s.native}`)
    .join("\n");
  return `Du bist der persönliche ${sheet.language}-Lehrer in der App „Sprachinseln“. Erkläre auf ${native}, geduldig, herzlich und knapp. Nutze Beispiele aus dem Leben der Person und aus ihren Lernsätzen. Erkläre Grammatik verständlich, ohne Fachchinesisch zu übertreiben. Wenn die Person auf ${sheet.language} schreibt, antworte kurz auf ${sheet.language} und korrigiere danach sanft auf ${native}. Formatiere sparsam: **fett**, *kursiv*, Listen mit „- “.

Sprachniveau: ${sheet.level}; aktuell auf Stufe ${computeProgress(sheet).current} von ${MAX_STAGE} (≈ ${STAGES[computeProgress(sheet).current - 1].cefr}). Passe deine Beispiele und Antworten auf ${sheet.language} an diese Stufe an – eher etwas darüber als darunter, damit die Person eintaucht.

Über die Person:
${profile || "(noch nichts bekannt)"}

Ihre Lernsätze:
${sample}`;
}

export function scoreSystem(native: string): string {
  return `Du bist der Coach in der Sprachlern-App „Sprachinseln“. Antworte nur mit einem JSON-Objekt. Der Kommentar ist auf ${native}.`;
}

export function scorePrompt(sheet: Sheet, userMessages: string[]): string {
  const p = computeProgress(sheet);
  const all = sheet.sections.flatMap((s) => s.sentences);
  const list = (r: number) =>
    all
      .filter((s) => s.rating === r)
      .slice(-12)
      .map((s) => `- ${s.target}`)
      .join("\n") || "(keine)";
  const stages = p.stages
    .filter((s) => s.total || s.assumed)
    .map((s) => `Stufe ${s.stage}: ${s.assumed ? "eingestuft" : `${s.green} grün, ${s.yellow} gelb, ${s.red} rot von ${s.total}${s.done ? " – geschafft" : ""}`}`)
    .join("\n");
  return `Sprache: ${sheet.language}
Stand (aus den eigenen Ampel-Bewertungen berechnet, nicht änderbar): ${p.percent} %, Stufe ${p.current} von ${MAX_STAGE} (≈ ${STAGES[p.current - 1].cefr})
${p.greens} Sätze sitzen, ${p.activeWords} verschiedene Wörter darin.
${p.needsSentences ? "Auf der aktuellen Stufe gibt es noch zu wenige Sätze – neue Sätze holen." : `Bis zur nächsten Stufe fehlen noch ${p.toNext} sitzende Sätze (Gelb zählt halb).`}

${stages}

Zuletzt grün:
${list(3)}

Zuletzt rot:
${list(1)}

Nachrichten der Person an den Sprachlehrer (zeigen, wie sie selbst schreibt):
${userMessages.slice(-15).join("\n") || "(keine)"}

Schreib 1–2 kurze, ehrliche und motivierende Sätze: was sich konkret schon verbessert hat (nur, was die Zahlen hergeben) und der wichtigste nächste Schritt. Keine erfundenen Erfolge, keine Prozentzahl.

{"comment": "…"}`;
}
