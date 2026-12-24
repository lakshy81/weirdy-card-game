import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { prepareSound, watchForInstall } from "./game/device";
import "./styles.css";

prepareSound();
watchForInstall();

// The service worker lets phones install the game, and shows a page when offline. Only in the built
// app: in development it would get in the way of reloading.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  void navigator.serviceWorker.register("/sw.js").catch(() => {});
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
