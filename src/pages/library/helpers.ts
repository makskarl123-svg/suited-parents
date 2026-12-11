/**
 * Pure helpers for the Challenge Library, the parent's side. No React here, so
 * Challenges.tsx can import them without a cycle, and they are unit tested.
 */
import type { BandKey, LibraryEntry, LibraryKind, LibraryStory, PartyPart, PlanLine, TopicChallenge } from "../../api";

/** The kind colours from the prototype, used as small accents only: a dot, an icon tile, a panel. */
export const KIND_COLOUR: Record<LibraryKind, { bg: string; dot: string; panel: string; ink: string }> = {
  topic: { bg: "#EAF8DD", dot: "#58CC02", panel: "#58CC02", ink: "#0F2A12" },
  life: { bg: "#DDF4FF", dot: "#1CB0F6", panel: "#1CB0F6", ink: "#05324A" },
  seasonal: { bg: "#FFF0DB", dot: "#FF9600", panel: "#FF9600", ink: "#3D2200" },
  goal: { bg: "#FFF5D1", dot: "#FFC800", panel: "#FFC800", ink: "#4A3A00" },
};
export const KIND_FILTERS: { k: LibraryKind | "all"; t: string }[] = [
  { k: "all", t: "All" }, { k: "topic", t: "Topic" }, { k: "life", t: "Life" }, { k: "seasonal", t: "Seasonal · optional" }, { k: "goal", t: "Goals" },
];
/** The three grade bands (the catalogue's BANDS), for the grade filter. The child's own band also comes from the service. */
export const BAND_INFO: Record<BandKey, { label: string; short: string; how: string; amount: [number, number] }> = {
  g13: { label: "Grades 1 to 3", short: "G1-3", how: "With a grown-up, side by side", amount: [5, 20] },
  g45: { label: "Grades 4 and 5", short: "G4-5", how: "A parent nearby", amount: [50, 100] },
  g67: { label: "Grades 6 and 7", short: "G6-7", how: "Own account, the parent approves", amount: [200, 300] },
};
/** The festival and faith entries (the Money service's FESTIVALS): off until the family turns them on. */
export const FESTIVAL_ENTRIES: Record<string, string[]> = {
  eid: ["ramadan-giving", "eid-budget"], diwali: ["diwali-gifts"], christmas: ["christmas-gifts"], cny: ["lunar-new-year"], national: ["national-day"],
};
/** The prototype's line and icon for each festival toggle. */
export const FESTIVAL_ROWS: Record<string, { icon: string; sub: string }> = {
  eid: { icon: "lantern", sub: "Ramadan giving, Eid budget" },
  diwali: { icon: "diya", sub: "Gifts and sweets budget" },
  christmas: { icon: "star", sub: "Gift list" },
  cny: { icon: "envelope", sub: "Lucky money plan" },
  national: { icon: "flag", sub: "Family picnic · 2 December" },
};
const FESTIVAL_IDS = new Set(Object.values(FESTIVAL_ENTRIES).flat());
export const isFestival = (id: string): boolean => FESTIVAL_IDS.has(id);

/** The parent's choice of amounts from a recommendation: the low end, the middle (to 10) and the high end. */
export function amountChoices(rec: [number, number] | null): number[] {
  if (!rec) return [];
  const [lo, hi] = rec;
  // A "nice" middle, as the prototype shows (80 / 100 / 150): the midpoint rounded down to 50 when the top is
  // 100 or more, else to 10; if that lands on either end, the midpoint rounded to 10.
  const half = (lo + hi) / 2;
  const step = hi >= 100 ? 50 : 10;
  const nice = Math.floor(half / step) * step;
  const mid = nice > lo && nice < hi ? nice : Math.round(half / 10) * 10;
  return Array.from(new Set([lo, mid, hi])).filter((v) => v > 0).sort((a, b) => a - b);
}

/** Amounts for a challenge the parent writes, up to the band's top: a third, a half, the top. */
export function customChoices(max: number): number[] {
  const r = (n: number): number => (max <= 50 ? Math.max(5, Math.round(n / 5) * 5) : Math.max(10, Math.round(n / 10) * 10));
  return Array.from(new Set([r(max / 3), r(max / 2), max])).sort((a, b) => a - b);
}

/** Grades 1 to 3 pay at the till together; older children can have it sent to their own account. */
export const defaultPayMode = (grade: number | null | undefined): "send" | "till" => (grade !== null && grade !== undefined && grade <= 3 ? "till" : "send");

/** Grade filters: the child's band first. */
export function bandOrder(band: BandKey | null): BandKey[] {
  const all: BandKey[] = ["g13", "g45", "g67"];
  return band ? [band, ...all.filter((b) => b !== band)] : all;
}

/** The entries for a kind filter and a grade band, in catalogue order. */
export function filterEntries(entries: LibraryEntry[], kind: LibraryKind | "all", band: BandKey | null): LibraryEntry[] {
  return entries.filter((e) => (kind === "all" || e.kind === kind) && (!band || e.bands.includes(band)));
}

/** The state chip on a card: its class and words. */
export function stateChip(e: LibraryEntry, name: string): { k: "done" | "active" | "open" | "soon" | "locked" | "off"; t: string } {
  switch (e.state) {
    case "done": return { k: "done", t: e.doneCount > 1 ? `Done ${e.doneCount} times` : "Done" };
    case "active": return { k: "active", t: "In progress" };
    case "asked": return { k: "active", t: `${name} asked` };
    case "locked": return { k: "locked", t: "Locked" };
    case "off": return { k: "off", t: e.why ?? "Family choice" };
    case "soon": return { k: "soon", t: e.why ?? e.season ?? "Coming up" };
    default: return { k: "open", t: "Ready" };
  }
}

/** The word on the assign button: open a locked one early, assign one the family hasn't turned on, or assign. */
export function assignWords(e: LibraryEntry, name: string): string {
  if (e.kind === "goal") return `Set the goal for ${name}`;
  if (e.state === "locked") return `Open early for ${name}`;
  if (e.state === "off") return `Assign this one to ${name}`;
  return `Assign to ${name}`;
}

export const isParty = (c: TopicChallenge): boolean => c.libraryId === "party" || c.approval?.payMode === "parts" || !!c.plan?.lines.some((l) => !!l.part);
export const isGoal = (c: TopicChallenge): boolean => !!c.goal || c.kind === "goal";
const SETTLED: readonly TopicChallenge["status"][] = ["checked", "reflected", "closed"];

/**
 * Library records the library's own cards show (the rest run on the topic challenge cards):
 * a child's ask, a goal, a decision, and a party until its result is in.
 */
export function libraryOwns(c: TopicChallenge): boolean {
  if (!c.libraryId) return false;
  if (c.status === "asked") return true;
  if (isGoal(c)) return true;
  if (c.decision && c.mode !== "practice") return true;
  if (isParty(c) && !SETTLED.includes(c.status)) return true;
  return false;
}

const lower = (s: string): string => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);

/** The party plan as rows: "Where: at home", with the line's total. */
export function partyRows(lines: PlanLine[], parts: readonly PartyPart[]): { label: string; amount: number }[] {
  return lines.map((l) => {
    const p = parts.find((x) => x.id === l.part);
    const total = Math.round(l.price * l.qty * 100) / 100;
    return { label: p ? `${p.name}: ${lower(l.item)}` : `${l.item}${l.qty > 1 ? ` × ${l.qty}` : ""}`, amount: total };
  });
}

/** How many guests: the biggest quantity on a per-guest line. Null when nothing is per guest. */
export function guestsOf(lines: PlanLine[]): number | null {
  const q = lines.filter((l) => l.part && l.qty > 1).map((l) => l.qty);
  return q.length ? Math.max(...q) : null;
}

/** What the child compared: the other option and the one chosen, each with its cost in all. */
export function compared(lines: PlanLine[]): { other: string; otherCost: number; chose: string; choseCost: number }[] {
  return lines.filter((l) => l.alt && l.alt.item.trim()).map((l) => ({
    other: lower(l.alt?.item ?? ""), otherCost: l.alt?.price ?? 0,
    chose: lower(l.item.replace(/^at\s+/i, "")), choseCost: Math.round(l.price * l.qty * 100) / 100,
  }));
}

/** The party's live spend: approved so far, against the plan and the budget. */
export function partyTracker(c: TopicChallenge): { approved: number; plan: number; budget: number; pctPlan: number; waiting: number } {
  const approved = c.partsApproved ?? Math.round((c.parts ?? []).filter((p) => p.status === "approved").reduce((s, p) => s + p.amount, 0) * 100) / 100;
  const plan = c.plan?.total ?? 0;
  const budget = c.amount;
  const waiting = (c.parts ?? []).filter((p) => p.status === "asked").length;
  return { approved, plan, budget, pctPlan: plan > 0 ? Math.min(100, Math.round((approved / plan) * 100)) : 0, waiting };
}

/** A goal's target split by the match: what the child saves and what the parent adds. */
export function goalSplit(target: number, match: number): { theirs: number; yours: number } {
  const theirs = Math.round(target / (1 + Math.max(0, match)));
  return { theirs, yours: Math.round((target - theirs) * 100) / 100 };
}
export const MATCHES: { v: number; t: string }[] = [{ v: 0, t: "No match" }, { v: 0.5, t: "1 for every 2" }, { v: 1, t: "1 for 1" }];
export const matchWords = (m: number): string => MATCHES.find((x) => x.v === m)?.t ?? `${m} for 1`;

/** A date some days on, as YYYY-MM-DD, for a goal's default "by". */
export function isoDaysOn(days: number, from: Date = new Date()): string {
  const d = new Date(from.getTime() + days * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export const dayWords = (iso: string | undefined): string => {
  if (!iso) return "";
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-GB", { day: "numeric", month: "long" });
};

/** How a plan gap reads: within 5% is good, within 12% is close, beyond that is worth a chat. */
export const gapClass = (g: number): "good" | "mid" | "over" => (g <= 5 ? "good" : g <= 12 ? "mid" : "over");

/** The plan gap chart: oldest first, only challenges with a plan gap. */
export function gapBars(timeline: LibraryStory["timeline"]): { id: string; title: string; gap: number; over: boolean; planned: number; spent: number; at: string }[] {
  return [...timeline].reverse().filter((t) => t.gapPct !== undefined && t.planned !== undefined && t.spent !== undefined)
    .map((t) => ({ id: t.id, title: t.title, gap: t.gapPct ?? 0, over: !!t.over, planned: t.planned ?? 0, spent: t.spent ?? 0, at: t.at }));
}

/** The headline over the chart. */
export function gapHeadline(story: LibraryStory, their: string): string | null {
  const { planGapThen: then, planGapNow: now } = story.tiles;
  if (then === null || now === null) return null;
  if (then > now) return `${cap(their)} plan gap fell from ${then}% to ${now}%.`;
  return `${cap(their)} plan gap is ${now}%.`;
}
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** A custom challenge can be sent: a title, what they do, and an amount above nothing. The band is the service's call. */
export const customReady = (title: string, does: string, amount: number | null): boolean => !!title.trim() && !!does.trim() && amount !== null && amount > 0;

/** True when any of these payment refs, or the family's payment it points to, says the step is simulated (Lane H's lean-sim). */
export function simulated(payments: readonly { id: string; simulated?: boolean }[] | undefined, refs: readonly ({ paymentId?: string; simulated?: boolean } | undefined)[]): boolean {
  return refs.some((r) => !!r && (r.simulated === true || (!!r.paymentId && !!payments?.some((p) => p.id === r.paymentId && p.simulated === true))));
}

/** Digits and one decimal point, two places at most: what an amount box keeps of what was typed. */
export function amountText(raw: string): { text: string; value: number | null } {
  const text = raw.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1").replace(/(\.\d{2})\d+$/, "$1").slice(0, 8);
  const n = Number(text);
  return { text, value: text && Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null };
}
