import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource/atkinson-hyperlegible/400.css";
import "@fontsource/atkinson-hyperlegible/700.css";
import "@fontsource/fraunces/600.css";
import "./styles.css";
import App from "./App";
import { isTauri } from "./platform";

// PWA Service Worker & dauerhaften Speicher im Browser/auf dem iPhone aktivieren
if (!isTauri && typeof window !== "undefined") {
  if ("serviceWorker" in navigator && import.meta.env.PROD) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    });
  }
  navigator.storage?.persist?.().catch(() => {});
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
