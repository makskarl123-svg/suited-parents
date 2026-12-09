/** The parent app as it was before family onboarding: unchanged, loaded for every path except /join. */
import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";
import "./premium.css";

export function boot(root: HTMLElement): void {
  createRoot(root).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
