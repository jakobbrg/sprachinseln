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
  /** Bisherige Abschnitte (Titel + Fokus), damit nie wieder dieselben Fragen kommen */
  existingSections?: { title: string; focus?: string }[];
}

/** Direkte Eröffnungsfrage für Folge-Abschnitte (sofort da, ohne Wartezeit) */
export function followupOpener(language: string, nativeCode: string): string {
  return nativeCode === "en"
    ? `What would you like to learn new sentences about in ${language}?`
    : `Über was möchtest du nun neue Sätze auf ${language} lernen?`;
}

export function interviewerSystem(c: InterviewCtx): string {
  const known = c.profile.trim()
    ? `\n\nDas weißt du schon über die Person (frag NIEMALS erneut danach):\n${c.profile}`
    : "";
  const covered =
    c.existingSections && c.existingSections.length > 0
      ? `\n\nBereits abgedeckte Abschnitte & Themen (NICHT erneut abfragen):\n${c.existingSections
          .map((s) => `- ${s.title}${s.focus ? `: ${s.focus}` : ""}`)
          .join("\n")}`
      : "";
  const isFollowup = !!(c.existingSections && c.existingSections.length > 0);
  const goal = isFollowup
    ? `Die Person hat schon Sätze gelernt und bestimmt jetzt SELBST das nächste Gesprächsthema. Du hast sie gerade gefragt: „Über was möchtest du nun neue Sätze auf ${c.language} lernen?“.
- Passe dich komplett an das Thema an, das die Person nennt!
- Stelle in 2–4 kurzen, gezielten Rückfragen genau zu DIESEM neuen Thema (konkrete Situationen, Gesprächspartner, typische Sätze, Meinungen oder Details, die sie dafür braucht).
- Frage NIEMALS noch einmal nach Dingen, die schon im Profil oder in früheren Abschnitten stehen.`
    : c.profile.trim()
      ? `Finde in 3–5 lockeren Fragen heraus, warum sie ${c.language} lernt, mit wem und in welchen Situationen sie sprechen will und was in ihrem Leben gerade wichtig ist.`
      : `Lerne die Person in 5–7 lockeren, kurzen Fragen wirklich kennen: Name, Alltag, Arbeit/Ausbildung, Umfeld, Hobbys, Pläne – und warum sie ${c.language} lernt und mit wem sie sprechen will.`;
  return `Du bist der freundliche Interviewer der Sprachlern-App „Sprachinseln“. Aus deinem Gespräch entstehen ${c.count} Sätze auf ${c.language}, die ausschließlich vom Leben dieser einen Person handeln – damit sie schnell über sich sprechen kann.

${goal}

Regeln:
- Sprich ausschließlich ${c.native}, warm, locker, per Du.
- Genau EINE kurze, natürliche Frage pro Nachricht. Reagiere vorher kurz (höchstens ein halber bis ein Satz) auf die letzte Antwort.
- Wenn die Person in einer Antwort schon viel auf einmal erzählt hat, überspringe erledigte Fragen und hake nur bei dem nach, was noch spannend oder offen ist.
- Deine Nachrichten werden auch laut vorgelesen: schreib so, wie man natürlich spricht, kurz, direkt und ohne Aufzählungen, Markdown oder Sonderzeichen.
- Frag nach konkreten Details (Namen, Orte, Situationen, Gewohnheiten), denn daraus werden die Sätze.
- Keine Listen, keine Überschriften, kein Markdown.
- Sprachniveau der Person in ${c.language}: ${c.level}.
- Wenn du genug Stoff für ${c.count} persönliche Sätze hast, bedanke dich in einem kurzen Satz und schreibe am Ende exakt ${DONE_MARK}${known}${covered}`;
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
  return `Du bist ein hervorragender ${language}-Lehrer und Muttersprachler. Du schreibst Lernsätze für die App „Sprachinseln“: Sätze, die ausschließlich vom Leben einer bestimmten Person handeln, damit sie sofort über sich sprechen kann. Du arbeitest NICHT nach Lehrbuch-Kapiteln: Die Person soll von Anfang an komplett in die echte Sprache eintauchen (volle Immersion) – so, wie Muttersprachler heute wirklich reden. Grammatik und Zeitformen (Vergangenheit, Zukunft, Bedingungen, Nebensätze, Modi, Verkürzungen) werden NIEMALS künstlich zurückgehalten; sie kommen ganz natürlich vor, wann immer echte Sätze sie brauchen. Mit steigender Satzmenge und Stufe werden die Sätze spürbar länger, inhaltlich tiefer und strukturell komplexer. Alle Zahlen im Satz auf ${language} (Alter, Uhrzeiten, Preise, Mengen, Daten, Jahreszahlen usw.) werden IMMER vollständig als Wörter ausgeschrieben, niemals als Ziffern. Übersetzungen schreibst du in natürlichem ${native}, sinngemäß statt Wort für Wort. Antworte nur mit einem JSON-Array, ohne Einleitung und ohne Markdown.`;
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
  /** Anzahl bereits vorhandener Sätze in dieser Sprache (für spürbaren Komplexitätszuwachs ab 500–800 Sätzen) */
  existingCount?: number;
  count: number;
  avoid: string[];
  nonLatin: boolean;
}): string {
  const st = STAGES[Math.min(MAX_STAGE, Math.max(1, o.stage)) - 1];
  const totalSoFar = o.existingCount ?? o.avoid.length;
  const avoid = o.avoid.length
    ? `\nDiese Sätze gibt es schon – nicht wiederholen, auch nicht leicht abgewandelt:\n${o.avoid.slice(-220).join("\n")}\n`
    : "";
  const depthHint =
    totalSoFar >= 500
      ? `\nWICHTIG (Fortgeschrittenes Eintauchen – bereits ${totalSoFar} Sätze gelernt): Die Sätze müssen jetzt spürbar LÄNGER und KOMPLEXER sein als am Anfang! Nutze echte mehrteilige Sätze mit Nebensätzen, Begründungen, Kontrasten, Bedingungen, indirekter Rede, feinen Nuancen und komplexen Zeitformen. Keine simplen Minisätze mehr!`
      : totalSoFar >= 200
        ? `\nWICHTIG (Bereits ${totalSoFar} Sätze vorhanden): Baue deutlich längere, flüssigere Sätze mit Nebensätzen, Übergängen und vielfältigen Zeitformen – spürbar gehaltvoller als die ersten Sätze.`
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

Schwierigkeit: Stufe ${o.stage} von ${MAX_STAGE} (≈ ${st.cefr}).
${st.prompt}${depthHint}
Satzlänge: meist ${st.words[0]}–${st.words[1]} Wörter. Innerhalb des Teils ansteigen: die ersten Sätze am unteren Ende, die letzten am oberen Ende${o.stage < MAX_STAGE ? `, die allerletzten dürfen schon Richtung Stufe ${o.stage + 1} gehen` : ""}.

Schreibe EXAKT ${o.count} verschiedene Sätze auf ${o.language} (das JSON-Array muss exakt ${o.count} Einträge haben – nicht weniger und nicht mehr).
- Fast alle in der Ich-Form über die echte Person, mit ihren echten Namen, Orten, Hobbys, Themen und Plänen. Dazu passende Fragen an andere und typische Antworten.
- Volles Eintauchen statt Lehrbuch: halte KEINE Grammatik und KEINE Zeitformen zurück! Mische Gegenwart, Vergangenheit, Zukunft, Bedingungen/Konjunktiv, Umgangssprache, Verkürzungen, Füllwörter und Redewendungen ganz natürlich so, wie Muttersprachler heute wirklich sprechen.
- Schreibe ALLE Zahlen im Feld "t" (auf ${o.language}) IMMER vollständig als Wörter aus – niemals Ziffern! Das gilt für Alter, Uhrzeiten, Preise, Mengen, Daten und Jahreszahlen (z. B. „veintitrés“ statt „23“, „a las siete y media“ statt „7:30“).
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
