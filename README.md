# 🏝️ Sprachinseln

**Lerne eine Sprache mit 200 Sätzen, die nur von dir handeln.**

## Download (English)

### iPhone & Android (free, no App Store needed)

1. Open **[jakobbrg.github.io/sprachinseln](https://jakobbrg.github.io/sprachinseln/)** in **Safari** on your iPhone (or Chrome on Android).
2. Tap the **Share** button (`□↑`) at the bottom of Safari and choose **Add to Home Screen** (*Zum Home-Bildschirm*).
3. Open **Sprachinseln** from your Home Screen — it runs full-screen like a native app, stores your sentences & audio offline on your phone, and updates automatically.

Each person enters their own **OpenAI API key** on first start (stored only on their phone).

### Mac

1. Go to the **[latest release](https://github.com/jakobbrg/sprachinseln/releases/latest)** and download the file ending in **`_universal.dmg`** (works on Intel and Apple Silicon).
2. Double-click the DMG. In the window that opens, drag **Sprachinseln** into the **Applications** folder. Don't run it from Downloads: there, automatic updates can't install.
3. Open Sprachinseln from your Applications folder.

**“Apple could not verify Sprachinseln …” or “unidentified developer”?**
That is normal. The app is free and open source, so it is not registered with Apple (that costs money). To allow it once:

1. In the warning, click **Done** (not “Move to Trash”).
2. Open **System Settings → Privacy & Security**.
3. Scroll down. Next to “Sprachinseln was blocked …” click **Open Anyway**, and confirm with your password.

You only need to do this once. On older macOS versions you can also **right-click the app → Open → Open**.

**Microphone:** the first time you click the microphone button, macOS asks for permission. Click **Allow**. If you clicked “Don't Allow” earlier, the app opens the right page in System Settings for you: turn on the switch next to **Sprachinseln**, then click the microphone again.

<details>
<summary>Only if “Open Anyway” doesn't appear (rare)</summary>

Open the **Terminal** app, paste this line, press Enter, then open the app again:

```bash
xattr -dr com.apple.quarantine /Applications/Sprachinseln.app
```

If Terminal says “No such file”, move the app into Applications first and try again.
</details>

### Windows

On the [latest release](https://github.com/jakobbrg/sprachinseln/releases/latest), download the file ending in **`-setup.exe`** and run it (if there is none yet, Windows is coming with the next release). If Windows shows “Windows protected your PC”, click **More info → Run anyway**.

### First start

Enter your own **OpenAI API key** (create one at [platform.openai.com/api-keys](https://platform.openai.com/api-keys)). It stays on your computer.

### Updates

The app checks for new versions when it starts and offers to install them. Your sentences and progress are kept.

Sprachinseln ist eine Open-Source-Lern-App für den Computer. Statt mit „Der Apfel ist rot“ zu starten, führt deine eigene KI (Claude oder ChatGPT) ein kurzes Interview mit dir und schreibt daraus 200 Sätze über *dein* Leben – deine Arbeit, deine Familie, deine Hobbys, deine Pläne. So kannst du viel schneller anfangen, über dich zu sprechen und dich auszutauschen.

## Funktionen

- **Interview im Chat** – die KI lernt dich kennen und merkt sich dein Profil (lokal, jederzeit in den Einstellungen änderbar).
- **200 persönliche Sätze** je Abschnitt, in der Zielsprache mit natürlicher Übersetzung (bei anderen Schriften mit Umschrift).
- **Eine große, gut lesbare Tabelle** pro Sprache: Audio · Satz · Übersetzung · Ampel.
- **Aussprache** zu jedem Satz als Audiodatei, plus **„Alle abspielen“** mit einstellbarem Tempo, Pausen und Umfang (alles, ein Abschnitt, nur Rot, alles außer Grün).
- **Ampel-Bewertung** pro Satz (rot / gelb / grün).
- **„Neue Sätze hinzufügen“** – kurzes Folge-Interview, neue Sätze landen als „Abschnitt 2, 3 …“ unten in der Tabelle.
- **Sprachlehrer-Sprechblase** – frei verschiebbar; klick drauf und frag nach Grammatik, Vokabeln, Aussprache. Das „?“ in jeder Zeile erklärt den Satz Wort für Wort.
- **Mehrere Sprachen parallel**, jede als eigene „Insel“ auf der Startseite – mit einer Anzeige von 0–100 %, wie gut du schon bist (von deiner KI eingeschätzt).
- **Oberfläche auf Deutsch oder Englisch** – umschaltbar beim Start und in den Einstellungen.
- **Alles lokal.** Keine Server, kein Konto, keine Telemetrie.

## KI anbinden

| Weg | Was du brauchst |
| --- | --- |
| **Claude-Abo** (Pro/Max) | [Claude Code](https://docs.anthropic.com/en/docs/claude-code): `npm install -g @anthropic-ai/claude-code`, dann einmal `claude` starten und anmelden |
| **ChatGPT-Abo** (Plus/Pro) | [Codex CLI](https://github.com/openai/codex): `npm install -g @openai/codex`, dann `codex login` |
| Anthropic API-Schlüssel | Schlüssel aus der Anthropic Console |
| OpenAI API-Schlüssel | Schlüssel von platform.openai.com |

Abos lassen sich nicht direkt per Web-API ansprechen. Darum ruft die Desktop-App die offiziellen Kommandozeilen-Programme von Anthropic bzw. OpenAI auf, die mit deinem Abo angemeldet sind.

## Aussprache

- **macOS-Systemstimmen** (Standard auf dem Mac): kostenlos und offline, als `.m4a` gespeichert. Für sehr natürliche Stimmen unter *Systemeinstellungen → Bedienungshilfen → Gesprochene Inhalte → Systemstimme → Stimmen verwalten* die „Premium“-Stimmen deiner Zielsprache laden. Pro Insel lässt sich die Stimme im Menü „⋯“ wählen.
- **OpenAI-Stimmen**: sehr natürlich, als `.mp3` gespeichert, braucht einen OpenAI API-Schlüssel.
- **Eingebaute Sprachausgabe**: liest live vor (Windows/Linux und Browser).

## Starten & bauen

Voraussetzungen: [Node.js](https://nodejs.org) ≥ 20 und [Rust](https://rustup.rs) (für die Desktop-App).

```bash
npm install
npm run tauri dev      # Desktop-App im Entwicklungsmodus
npm run tauri build    # fertige App (.app/.dmg, .msi, .deb …)
npm run dev            # nur Web-Version im Browser (http://localhost:1420, API-Schlüssel nötig)
```

## Fertige App weitergeben (Mac)

```bash
export TAURI_SIGNING_PRIVATE_KEY=~/.tauri/sprachinseln.key TAURI_SIGNING_PRIVATE_KEY_PASSWORD=""
npm run tauri build -- --target universal-apple-darwin --bundles app
ditto -c -k --keepParent src-tauri/target/universal-apple-darwin/release/bundle/macos/Sprachinseln.app release/Sprachinseln-Mac.zip
```

Die ZIP läuft auf Intel- und Apple-Silicon-Macs. Weil die App nicht bei Apple beglaubigt ist, muss sie beim ersten Start einmal freigegeben werden (Schritt für Schritt oben unter *Download*). Jede Person trägt beim ersten Start ihren **eigenen** OpenAI API-Schlüssel ein.

Die Ad-hoc-Signatur (`codesign -s -`) übernimmt der Build selbst (`bundle.macOS.signingIdentity: "-"`).

## Updates veröffentlichen

Ab Version 0.2.0 prüft die App beim Start, ob es eine neue Version gibt, und bietet sie in einem Hinweis unten an („Installieren & neu starten“). Die Lerndaten bleiben dabei erhalten, weil sie nicht in der App liegen (siehe unten). Wer noch 0.1.0 hat, muss einmal von Hand auf eine Version mit Updater wechseln.

**Einmalig einrichten**

1. Die Update-Adresse steht in `src-tauri/tauri.conf.json` unter `plugins.updater.endpoints` (GitHub Releases von `jakobbrg/sprachinseln`). Sie ist in jede verteilte App eingebaut; nicht mehr ändern.
2. Unter *Settings → Secrets and variables → Actions* zwei Secrets anlegen:
   - `TAURI_SIGNING_PRIVATE_KEY`: Inhalt von `~/.tauri/sprachinseln.key`
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: leer
3. `~/.tauri/sprachinseln.key` sicher aufbewahren (z. B. im Passwortmanager). Ohne diesen Schlüssel nehmen bestehende Installationen keine Updates mehr an. Er gehört nie ins Repo.

**Jedes Update**

1. Versionsnummer in `src-tauri/tauri.conf.json` erhöhen (z. B. `0.2.0` → `0.2.1`).
2. Committen, Tag setzen, pushen:
   ```bash
   git tag v0.2.1 && git push && git push --tags
   ```
3. Die GitHub Action `Release` baut Mac (universal) und Windows, signiert die Update-Pakete und legt einen Release mit `latest.json` an. Beim nächsten Start sehen alle Nutzer den Update-Hinweis.

Der `identifier` (`org.sprachinseln.app`) darf sich nie ändern, sonst findet die neue Version die alten Daten nicht. Neue Felder in `data.json` sind unproblematisch (fehlende Werte werden beim Laden ergänzt); beim Umbenennen bestehender Felder braucht es eine Migration.

## Wo liegen meine Daten?

In der Desktop-App im App-Datenordner (z. B. `~/Library/Application Support/org.sprachinseln.app/` auf dem Mac): `data.json` mit allen Sätzen und Bewertungen, eine Sicherung `data.backup.json` und der Ordner `audio/`. In der Handy-/Web-Version lokal im Browser-Speicher (`localStorage` + `IndexedDB`). Über *Einstellungen → Sicherung & Gerätewechsel* lassen sich Sprachinseln jederzeit als JSON-Datei exportieren und zwischen Mac und iPhone übertragen.

## Handy-Version veröffentlichen (kostenlos via GitHub Pages)

Die Workflow-Datei `.github/workflows/pages.yml` baut die Web-/iPhone-App (PWA) bei jedem Push auf `main` automatisch und stellt sie kostenlos unter `https://jakobbrg.github.io/sprachinseln/` bereit. Einmalig im GitHub-Repository unter *Settings → Pages → Source* auf **GitHub Actions** umstellen — danach können alle Freunde den Link in Safari öffnen und über *Teilen → Zum Home-Bildschirm* als kostenlose iPhone-App installieren.

## Aufbau

```
src/              React-Oberfläche (TypeScript)
  prompts.ts      alle Anweisungen an die KI – hier lässt sich am meisten verbessern
  llm.ts          Anbindung Claude/ChatGPT (CLI oder API)
  audio.ts        Aussprache erzeugen und abspielen
  components/     Startseite, Interview, Tabelle, Sprachlehrer, Einstellungen
src-tauri/        Desktop-Hülle (Rust): Speicher, Audio, Aufruf der KI-CLIs
```

Beiträge sind willkommen – besonders bessere Prompts, weitere Stimmen-Anbieter und Übersetzungen der Oberfläche.

## Lizenz

MIT
