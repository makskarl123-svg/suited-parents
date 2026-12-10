/**
 * Who sent a payment, in words (Karl, 10 Dec 2026). In the parent's own app: "You" for their own sends, the other
 * grown-up's name for theirs. Never an id: a Clerk user id, a database id or an email is never shown as a name, and is
 * never sent as a payment's note (the child reads the note, and so does the bank statement).
 */
import type { Payment } from "./api";

/** A word that is an identifier, not language: user_3NHd…, a uuid, a Mongo id, an email, a long letters-and-digits token. */
export function looksLikeId(word: string): boolean {
  const w = word.trim().replace(/^[("'[]+|[)"'\].,:;!?]+$/g, "");
  if (w === "") return false;
  if (w.includes("@")) return true;
  if (/^[a-z]{2,12}_[A-Za-z0-9_-]{4,}$/i.test(w)) return true;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(w)) return true;
  if (/^[0-9a-f]{20,}$/i.test(w)) return true;
  return /^(?=.*\d)(?=.*[A-Za-z])[A-Za-z0-9_-]{12,}$/.test(w);
}

const NAME = /^[\p{L}\p{M}][\p{L}\p{M}' .-]*$/u;

/** The value when it reads as a person's name ("Sara Ahmed", "Jean-Luc"), else null. */
export function cleanName(v: string | null | undefined, max = 60): string | null {
  const s = (v ?? "").replace(/\s+/g, " ").trim();
  if (s === "" || s.length > max || !NAME.test(s)) return null;
  return s.split(" ").some(looksLikeId) ? null : s;
}

/** Who sent it, as the signed-in parent reads it: "You", the other grown-up's name, or "Another grown-up". */
export function payerLabel(p: Pick<Payment, "fromGuardianId"> & { from?: { name?: string | null } | null }, me: string | null): string {
  if (me && p.fromGuardianId === me) return "You";
  return cleanName(p.from?.name) ?? "Another grown-up";
}

const KIND_WORDS: Record<Payment["kind"], string> = { allowance: "Pocket money", pledge: "Reward", ask: "What they asked for", "top-up": "Pocket money", challenge: "Task money" };

/** A payment's description with any id taken out; "From user_…" (written before the service cleaned it) reads "Pocket money". */
export function paymentTitle(p: Pick<Payment, "description" | "kind">): string {
  const kept = (p.description || "").split(/\s+/).filter((w) => w !== "" && !looksLikeId(w)).join(" ").trim();
  return /^(from)?[\s:.-]*((user|usr|guardian|parent|sess|id)[\s:._-]*)?$/i.test(kept) ? KIND_WORDS[p.kind] : kept;
}

/** A top-up's note: what the parent typed, else "Pocket money". Never the parent's id or email (it reaches the bank statement). */
export function topUpNote(typed: string | null | undefined): string {
  const t = (typed ?? "").trim();
  if (t === "" || t.split(/\s+/).some(looksLikeId)) return "Pocket money";
  return t;
}

/** How the signed-in parent is named on their own screens: their name, else "You". Never their id or email. */
export function selfLabel(user: { fullName?: string | null; firstName?: string | null } | null | undefined): string {
  return cleanName(user?.fullName) ?? cleanName(user?.firstName) ?? "You";
}
