/**
 * "Waiting on Lean: this step is simulated." Until Lean opens its sandbox, tester families run on the Money
 * service's Lean simulator, and every answer from it carries `simulated: true` (suited-marketing/fintech/LEAN_PLUG_IN.md).
 * The note shows wherever a simulated step completes and under simulated money, so nobody takes it for real.
 * Real families never get a simulated answer, so they never see it.
 *
 * One shared component. Quiet on purpose: a small line, not a banner.
 */
import { useSyncExternalStore } from "react";

export const SIMULATED_NOTE = "Waiting on Lean: this step is simulated";

let last = false;
let ever = false;
const listeners = new Set<() => void>();

/** Called by the API client with every Money answer. */
export function noteAnswer(header: string | null, body: unknown): void {
  const sim = header !== null || (typeof body === "object" && body !== null && (body as { simulated?: unknown }).simulated === true);
  last = sim;
  if (sim && !ever) { ever = true; for (const l of listeners) l(); }
}

/** Whether the latest Money answer came from the simulator. Read it right after an action succeeds. */
export const lastSimulated = (): boolean => last;

/** True once any Money answer this session came from the simulator. */
export function useSimulated(): boolean {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => ever, () => false);
}

/** The note. `tone="dark"` inside the dark toast. */
export function SimulatedNote({ tone = "light", style }: { tone?: "light" | "dark"; style?: React.CSSProperties }) {
  return (
    <span className={`pa-simnote${tone === "dark" ? " dark" : ""}`} role="note" style={style}>
      <i aria-hidden="true" />{SIMULATED_NOTE}
    </span>
  );
}
