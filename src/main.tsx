import { CLERK_KEY } from "./auth";
import { decide, INVITE_KEY, PUBLIC_HOME } from "./gate";

// The dev guardian picker must never reach a real family.
if (import.meta.env.PROD && !CLERK_KEY) {
  throw new Error("VITE_CLERK_PUBLISHABLE_KEY is required for a production build of suited-parents");
}

const root = document.getElementById("root");
if (!root) throw new Error("#root missing");

const inviteOnly = import.meta.env["VITE_INVITE_ONLY"] === "on";
let stored: string | null = null;
try { stored = localStorage.getItem(INVITE_KEY); } catch { /* private mode */ }
const d = decide(window.location, inviteOnly, stored);

const leave = (): void => { try { localStorage.removeItem(INVITE_KEY); } catch { /* ignore */ } window.location.replace(PUBLIC_HOME); };

if (d.kind === "redirect") {
  window.location.replace(d.to);
} else if (d.kind === "join") {
  void (async () => {
    const { OnboardingApi } = await import("./onboarding/api");
    const { MONEY_API } = await import("./onboarding/Flow");
    // Child first: a child's "Ask my grown-up" link (?ask=&n=&l=) is kept for this tab before the address is tidied.
    (await import("./onboarding/ask")).captureAsk(window.location.search);
    // A new invite in the link is checked once, then kept on this device; a bad one is the public: back to www.
    if (d.invite && d.invite !== stored) {
      if (!(await OnboardingApi.inviteOk(MONEY_API, d.invite))) { if (inviteOnly) { leave(); return; } }
      else { try { localStorage.setItem(INVITE_KEY, d.invite); } catch { /* ignore */ } }
    }
    if (/[?&](invite|ask)=/.test(window.location.search)) window.history.replaceState(null, "", "/join");
    (await import("./onboarding/boot")).boot(root);
  })();
} else {
  void import("./boot-app").then((m) => { m.boot(root); });
}
