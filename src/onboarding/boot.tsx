/**
 * The family onboarding entry (/join). Loaded on its own (main.tsx), so the rest of the app's styles never touch it and
 * its styles never touch the app.
 */
import React from "react";
import { createRoot } from "react-dom/client";
import "./onboarding.css";
import "./onboarding-extra.css";
import { ParentAuthProvider } from "./auth";
import { Flow } from "./Flow";

export function boot(root: HTMLElement): void {
  document.title = "Suited · Family setup";
  document.body.style.margin = "0";
  createRoot(root).render(
    <React.StrictMode>
      <ParentAuthProvider><Flow /></ParentAuthProvider>
    </React.StrictMode>,
  );
}
