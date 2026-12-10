/**
 * Child first ("Ask my grown-up", FAMILY_ONBOARDING_SPEC.md §2): the child's device shows a QR to
 * /join?ask=KTE27&n=<first name>&l=<interests>. The parent's camera opens the parent lane with that child pre-filled;
 * when the parent finishes, the app accepts the ask for that child and the child's device moves on by itself.
 *
 * The link is read once, on arrival (before the invite gate tidies the address), and kept for this tab only, because
 * the parent may sign up or sign in first. Everything in it came from a child's device, so it is cleaned: a code of
 * letters and digits, a first name of letters only, interests from the known list.
 */
export const ASK_KEY = "suited.fob.ask";
const LOVES = new Set(["sports", "art", "music", "gaming", "animals", "scispace", "building", "reading", "cooking", "other"]);

export interface AskLink { code: string; name: string; loves: string[]; childId?: string; accepted?: boolean }

export function parseAsk(search: string): AskLink | null {
  const q = new URLSearchParams(search);
  const code = (q.get("ask") ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  if (code.length < 4) return null;
  const name = (q.get("n") ?? "").replace(/[^\p{L}\p{M}' -]/gu, "").replace(/\s+/g, " ").trim().slice(0, 16);
  const loves = [...new Set((q.get("l") ?? "").split(",").map((s) => s.trim().toLowerCase()).filter((s) => LOVES.has(s)))].slice(0, 4);
  return { code, name, loves };
}

export const askStore = {
  get(): AskLink | null { try { const v = sessionStorage.getItem(ASK_KEY); return v ? (JSON.parse(v) as AskLink) : null; } catch { return null; } },
  set(a: AskLink): void { try { sessionStorage.setItem(ASK_KEY, JSON.stringify(a)); } catch { /* private mode */ } },
  clear(): void { try { sessionStorage.removeItem(ASK_KEY); } catch { /* private mode */ } },
};

/** On arrival at /join: keep a child's ask from the address, if there is one. */
export function captureAsk(search: string): void {
  const a = parseAsk(search);
  if (a) askStore.set(a);
}
