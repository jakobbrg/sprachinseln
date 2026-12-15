import { useEffect, useState } from "react";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { isTauri } from "../platform";
import { t } from "../i18n";

/**
 * Sucht beim Start still nach einer neuen Version (GitHub Releases, signiert)
 * und bietet sie als schmales Banner an. Die Lerndaten liegen außerhalb der App
 * im Application-Support-Ordner und bleiben beim Update unberührt.
 */
export default function UpdateBanner({ beforeInstall }: { beforeInstall: () => Promise<void> }) {
  const [update, setUpdate] = useState<Update | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    if (!isTauri) return;
    // Offline oder Platzhalter-Adresse: einfach nichts anzeigen
    check()
      .then(setUpdate)
      .catch((e) => console.info("Update-Prüfung übersprungen:", e));
  }, []);

  if (!update || hidden) return null;

  const install = async () => {
    setError(null);
    setProgress(0);
    try {
      await beforeInstall();
      let total = 0;
      let got = 0;
      await update.downloadAndInstall((ev) => {
        if (ev.event === "Started") total = ev.data.contentLength ?? 0;
        if (ev.event === "Progress") {
          got += ev.data.chunkLength;
          if (total) setProgress(Math.round((got / total) * 100));
        }
      });
      await relaunch();
    } catch (e) {
      setProgress(null);
      setError(String(e));
    }
  };

  const L = t();
  return (
    <div className="update-banner" role="status">
      <span>
        {error
          ? `${L.updateFailed} ${error}`
          : progress !== null
            ? `${L.updateLoading} ${progress} %`
            : L.updateAvailable(update.version)}
      </span>
      {progress === null && (
        <>
          <button className="btn" onClick={install}>
            {error ? L.updateRetry : L.updateInstall}
          </button>
          <button className="btn ghost" onClick={() => setHidden(true)}>
            {L.updateLater}
          </button>
        </>
      )}
    </div>
  );
}
