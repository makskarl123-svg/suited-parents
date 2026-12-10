/**
 * Topic challenges, the parent's side (approved prototype: suited-marketing
 * fintech/screens/topic-challenge, Karl 10/10, "no notes"). When a child starts a
 * money topic the parent turns on one real-world task with an amount (a family
 * dinner with real money), approves the child's plan and how it is paid, and at
 * the end sees planned against spent, the child's voice note and the change, then
 * cheers. Task money (blue) is the family's money to practise with; reward money
 * (yellow) is the child's to keep.
 *
 * Behind VITE_MONEY_CHALLENGES=on, the same flag name as the learner app (the old
 * VITE_TOPIC_CHALLENGES still works until the flag is on everywhere). With it off nothing here renders and no
 * challenge call is made. A Money service without the routes (404) is quiet too.
 * Family.tsx only hooks these in: useChallenges, ChallengeCalls (Your call),
 * ChallengeFeed (what is happening), ChallengeLayer (banner and sheets).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CapabilitiesView, ChallengeAgain, ChallengeCheck, ChallengeOffer, ChallengesView, Goals, GoalsDomain, GoalsThread, LeftoverRule, MoneyApi, TopicChallenge, VoiceNote } from "../api";
import { aed, Amt, Dirham, Txt } from "../dirham";
import { SimulatedNote, useSimulated } from "../simulated";
import { useFeature } from "../features";
import { refer, type Refer } from "../pronoun";
import "../challenges.css";

const FRANK = "/family/frank.webp";
const BAG = "/money/art/bag.webp";
const JAR = "/money/art/jar-coins.webp";
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const TASKS = ["Family dinner", "Weekly snacks", "A picnic", "A birthday gift"];
const MAX_AMOUNT = 10_000;
/** States where the child (or the bank) moves next: check back now and then. */
const WAITS: readonly TopicChallenge["status"][] = ["on", "approved", "paid", "shopping", "receiptSubmitted", "checked"];
const DONE_SHOWN_MS = 3 * 86_400_000;

/* ───────────── small helpers (tested) ───────────── */

/** The recommended amount and two steps up: 300, 350, 400 for 300. */
export function amountOptions(rec: number): number[] {
  const step = rec >= 300 ? 50 : rec >= 100 ? 20 : 5;
  return [rec, rec + step, rec + 2 * step];
}

/** "vn:<id>:<seconds>" from the child's reflection; null for anything else. */
export function voiceNote(ref: string | undefined): { id: string; seconds: number } | null {
  const m = /^vn:([A-Za-z0-9._-]{1,80}):(\d{1,4})$/.exec(ref ?? "");
  return m?.[1] && m[2] ? { id: m[1], seconds: Number(m[2]) } : null;
}
export const clock = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** The task in a sentence: "a family dinner", "the family dinner", "family dinner". Presets read lower case; the parent's own words stay as typed. */
export function taskWords(task: string): { core: string; a: string; the: string } {
  const raw = task.trim();
  const preset = TASKS.some((t) => t.toLowerCase() === raw.toLowerCase());
  let core = raw.replace(/^(a|an|the)\s+/i, "");
  if (preset) core = core.charAt(0).toLowerCase() + core.slice(1);
  const a = /s$/i.test(core) ? core : /^[aeiou]/i.test(core) ? `an ${core}` : `a ${core}`;
  return { core, a, the: `the ${core}` };
}

/** Planned against spent, in words. */
export function howClose(c: ChallengeCheck): { short: string; long: string; head: string } {
  const v = c.variance;
  const pct = c.plannedTotal > 0 ? (Math.abs(v) / c.plannedTotal) * 100 : 0;
  const n = Math.max(1, Math.ceil(pct - 1e-9));
  if (Math.abs(v) < 0.005) return { short: "spot on", long: "Spot on the plan", head: "Real budgeter!" };
  if (v < 0 && pct > 5) return { short: `${n}% under`, long: `${n}% under the plan`, head: "Under budget!" };
  if (v > 0 && !c.withinPlan) return { short: `${n}% over`, long: `${n}% over the plan`, head: pct <= 8 ? "Close to plan!" : "Good first go!" };
  return { short: `within ${n}%`, long: `Within ${n}% of the plan`, head: pct <= 3 ? "Real budgeter!" : "Close to plan!" };
}

/** Lower case for the middle of a sentence ("chicken"), leaving names of peoples and places alone ("Arabic bread"). */
const lc = (s: string): string => (/^[A-Z][a-z]/.test(s) && !/^(Arabic|Emirati|Indian|Lebanese|Turkish|Greek|Italian|French|Thai|Chinese|Japanese|Persian|Egyptian|Syrian|English|British|American|Mexican|Korean)\b/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const listOf = (xs: string[]): string => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1] ?? ""}`);
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const whenOf = (iso: string | undefined): string => {
  if (!iso) return "";
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return "";
  const ms = Date.now() - at;
  if (ms < 120_000) return "now";
  const d = new Date(at), today = new Date(), yday = new Date();
  yday.setDate(yday.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "today";
  if (d.toDateString() === yday.toDateString()) return "yesterday";
  return ms < 6 * 86_400_000 ? DAYS[d.getDay()] ?? "" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};
const store = {
  get(k: string): string | null { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string): void { try { localStorage.setItem(k, v); } catch { /* private window: fine */ } },
};
const notNowKey = (childId: string, domain: string, thread: string): string => `suited.challenge.notnow.${childId}.${domain}.${thread}`;
const againKey = (childId: string, a: ChallengeAgain): string => `suited.challenge.again.${childId}.${a.domain}.${a.thread}.${a.closedAt}`;
const nudgeKey = (id: string): string => `suited.challenge.nudged.${id}`;
const isPractice = (c: TopicChallenge): boolean => c.mode === "practice";
const SEEN_KEY = "suited.challenges.seen.v1";
const isActive = (c: TopicChallenge): boolean => c.status !== "closed" && c.status !== "cancelled";
const sentOf = (c: TopicChallenge): number => (c.approval?.payMode === "send" ? c.approval.sendAmount : 0);

/* ───────────── state ───────────── */

type ChallengeSheet = { kind: "sent"; id: string } | { kind: "till"; id: string } | { kind: "receipt"; id: string } | { kind: "start" };
type Banner = { id: string; title: string; sub: string };

export interface Challenges {
  /** The moneyChallenges feature is on for this parent. */
  on: boolean;
  /** Flag on and the Money service has challenges for this child's grade. */
  available: boolean;
  api: MoneyApi; childId: string; name: string; colour: string; view: CapabilitiesView | null;
  /** How to refer to the child the second time in a sentence (the parent's choice; the name otherwise). */
  r: Refer;
  data: ChallengesView | null; goals: Goals | null;
  suggestion: { domain: GoalsDomain; thread: GoalsThread } | null;
  /** A topic whose challenge closed a month or more ago: run it again? */
  again: ChallengeAgain | null;
  /** Practices whose one gentle nudge is due (two weeks after "Not now"). */
  nudges: TopicChallenge[];
  /** Hide a suggestion or nudge on this device. */
  dismiss: (key: string) => void;
  /** What needs the parent: the suggestion, a plan to approve, a refused payment, a receipt to type in. */
  count: number;
  justOn: string | null;
  busy: string | null;
  sheet: ChallengeSheet | null;
  setSheet: (s: ChallengeSheet | null) => void;
  banner: Banner | null;
  dismissBanner: () => void;
  act: (key: string, fn: () => Promise<{ challenge: TopicChallenge }>, after?: (c: TopicChallenge) => string | undefined) => Promise<void>;
  turnOn: (offer: ChallengeOffer, done?: () => void) => Promise<void>;
  notNow: (domain: string, thread: string) => void;
  start: () => void;
  againKey: (a: ChallengeAgain) => string;
  nudgeKey: (id: string) => string;
  /** Simpler Today (parentTodayV2): shorter headlines and no fine print on the cards. */
  compact?: boolean;
}

/** Everything challenge-shaped for one child. Calls nothing while the flag is off. */
export function useChallenges({ api, childId, name, colour, view, say, reload }: { api: MoneyApi; childId: string; name: string; colour: string; view: CapabilitiesView | null; say: (m: string) => void; reload: () => Promise<void> }): Challenges {
  // The moneyChallenges feature (features.ts: the tester ring, UAE families only; VITE_MONEY_CHALLENGES=on forces it).
  const on = useFeature("moneyChallenges");
  const [data, setData] = useState<ChallengesView | null>(null);
  const [goals, setGoals] = useState<Goals | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [sheet, setSheet] = useState<ChallengeSheet | null>(null);
  const [justOn, setJustOn] = useState<string | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [dismissTick, setDismissTick] = useState(0);
  const seq = useRef(0);
  const statuses = useRef<Map<string, string>>(new Map());
  const sayRef = useRef(say); sayRef.current = say;
  const reloadRef = useRef(reload); reloadRef.current = reload;
  const nameRef = useRef(name); nameRef.current = name;

  /** A banner once per change the parent should look at: a plan in, a result in. */
  const notice = useCallback((d: ChallengesView) => {
    let seen: Record<string, string> = {};
    try { seen = JSON.parse(store.get(SEEN_KEY) ?? "{}") as Record<string, string>; } catch { seen = {}; }
    let next: Banner | null = null;
    for (const c of d.challenges) {
      const before = seen[c.id];
      if (before === c.status) continue;
      const w = taskWords(c.task);
      if (c.status === "planned" && c.plan) next = { id: c.id, title: `${nameRef.current} sent the ${w.core} plan`, sub: `${aed(c.plan.total)} of ${aed(c.amount)} · tap to look` };
      if ((c.status === "checked" || c.status === "reflected") && c.check && !["checked", "reflected", "closed"].includes(before ?? "")) {
        next = { id: c.id, title: `${nameRef.current}'s ${w.core} result is in`, sub: `${howClose(c.check).long}${voiceNote(c.reflection?.noteRef) ? " · and a voice note" : ""}` };
      }
      seen[c.id] = c.status;
    }
    store.set(SEEN_KEY, JSON.stringify(seen));
    if (next) setBanner(next);
  }, []);

  const refresh = useCallback(async (): Promise<void> => {
    if (!on || !childId) return;
    const mine = ++seq.current;
    try {
      const d = await api.challenges(childId);
      if (mine !== seq.current) return;
      // A step the child or the bank took since the last look: the payments and balance change with it.
      const moved = d.challenges.some((c) => { const b = statuses.current.get(c.id); return b !== undefined && b !== c.status; });
      statuses.current = new Map(d.challenges.map((c) => [c.id, c.status]));
      setData(d);
      notice(d);
      if (moved) void reloadRef.current();
    } catch {
      // 404: the Money service has no challenges yet. Anything else: stay quiet, the rest of the app works.
      if (mine === seq.current) setData(null);
    }
  }, [api, childId, notice, on]);

  useEffect(() => {
    setData(null); setGoals(null); setJustOn(null); setSheet(null); setBanner(null); statuses.current = new Map();
    if (!on || !childId) return;
    let live = true;
    api.goals(childId).then((g) => { if (live) setGoals(g); }, () => { if (live) setGoals(null); });
    return () => { live = false; };
  }, [api, childId, on]);

  // Every time the family view reloads (after any action, or while money moves), the challenges do too.
  useEffect(() => { if (view) void refresh(); }, [view, refresh]);

  const waiting = !!data?.challenges.some((c) => WAITS.includes(c.status));
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => { void refresh(); }, 10_000);
    return () => { clearInterval(t); };
  }, [waiting, refresh]);

  useEffect(() => {
    if (!banner) return;
    const t = setTimeout(() => { setBanner(null); }, 6500);
    return () => { clearTimeout(t); };
  }, [banner]);

  const suggestion = useMemo(() => {
    if (!data?.band || !goals) return null;
    const fl = goals.domains.find((d) => d.code === "FL");
    if (!fl) return null;
    const next = goals.nextUp?.domain === "FL" ? fl.threads.find((t) => t.code === goals.nextUp?.thread) : undefined;
    const thread = fl.threads.find((t) => t.done > 0 && t.done < t.total) ?? next;
    if (!thread) return null;
    // One challenge per topic: once there is one (going, practising, done or called off), it isn't suggested here.
    // A finished one comes back a month later as "run it again" (data.again).
    if (data.challenges.some((c) => c.topic.domain === "FL" && c.topic.thread === thread.code)) return null;
    if (dismissTick >= 0 && store.get(notNowKey(childId, "FL", thread.code))) return null;
    return { domain: fl, thread };
  }, [data, goals, childId, dismissTick]);

  const list = useMemo(() => data?.challenges ?? [], [data]);
  const again = useMemo(() => (data?.again ?? []).find((a) => dismissTick >= 0 && !store.get(againKey(childId, a)) && !list.some((c) => isActive(c) && c.topic.domain === a.domain && c.topic.thread === a.thread)) ?? null, [data, childId, dismissTick, list]);
  const nudges = list.filter((c) => isPractice(c) && c.nudgeDue && dismissTick >= 0 && !store.get(nudgeKey(c.id)));
  const count = (suggestion ? 1 : 0) + (again ? 1 : 0) + nudges.length
    + list.filter((c) => c.status === "planned" && !isPractice(c)).length
    + list.filter((c) => c.status === "receiptSubmitted" && !!c.receiptProblem).length
    + list.filter((c) => c.status === "approved" && c.payment?.status === "failed").length;

  const act = async (key: string, fn: () => Promise<{ challenge: TopicChallenge }>, after?: (c: TopicChallenge) => string | undefined): Promise<void> => {
    setBusy(key);
    try {
      const r = await fn();
      setData((d) => (d ? { ...d, challenges: d.challenges.map((c) => (c.id === r.challenge.id ? r.challenge : c)) } : d));
      statuses.current.set(r.challenge.id, r.challenge.status);
      const m = after?.(r.challenge);
      if (m) sayRef.current(m);
      await reloadRef.current();
    } catch (e) {
      const m = e instanceof Error && e.message ? e.message : "Something went wrong";
      sayRef.current(cap(m));
    } finally { setBusy(null); }
  };

  const turnOn = async (offer: ChallengeOffer, done?: () => void): Promise<void> => {
    setBusy("ch-on");
    try {
      const r = await api.startChallenge(childId, offer);
      setData((d) => (d ? { ...d, challenges: [...d.challenges, r.challenge] } : d));
      statuses.current.set(r.challenge.id, r.challenge.status);
      setJustOn(r.challenge.id);
      done?.();
      sayRef.current(`Challenge on: ${nameRef.current} can see it now`);
      void refresh();
    } catch (e) {
      const m = e instanceof Error && e.message ? e.message : "Something went wrong";
      sayRef.current(cap(m));
    } finally { setBusy(null); }
  };

  return {
    on,
    available: on && !!data?.band,
    api, childId, name, colour, view, data, goals, suggestion, again, nudges,
    r: refer(name, view?.pronoun),
    dismiss: (key) => { store.set(key, new Date().toISOString()); setDismissTick((n) => n + 1); },
    againKey: (a) => againKey(childId, a),
    nudgeKey,
    count: on ? count : 0,
    justOn, busy, sheet, setSheet, banner,
    dismissBanner: () => { setBanner(null); },
    act, turnOn,
    // "Not now": the child still gets the challenge as practice (pretend money, no money moves), and the
    // decline is recorded by the Money service. An older service without it: hide the suggestion here.
    notNow: (domain, thread) => {
      setBusy("ch-not-now");
      api.declineChallenge(childId, domain, thread, TASKS[0]).then((r) => {
        setData((d) => (d ? { ...d, challenges: [...d.challenges, r.challenge] } : d));
        statuses.current.set(r.challenge.id, r.challenge.status);
        sayRef.current(`Not now. ${nameRef.current} can still try it as practice, with pretend money`);
      }, () => {
        store.set(notNowKey(childId, domain, thread), new Date().toISOString()); setDismissTick((n) => n + 1);
        sayRef.current("Not now. Start one any time from Give");
      }).finally(() => { setBusy(null); });
    },
    start: () => { setSheet({ kind: "start" }); },
  };
}

/* ───────────── shared pieces ───────────── */

const Eye = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>;
const Lock = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>;
const Tick = ({ c = "#fff", s = 14, w = 3.4 }: { c?: string; s?: number; w?: number }) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;
const Heart = ({ filled }: { filled: boolean }) => <svg width="20" height="20" viewBox="0 0 24 24" fill={filled ? "#FF4B4B" : "none"} stroke={filled ? "#FF4B4B" : "currentColor"} strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" /></svg>;

function Seen({ name, child, when, end }: { name: string; child: boolean; when?: string; end?: React.ReactNode }) {
  return <div className="pa-meta">{child ? <Eye /> : <Lock />}{child ? `${name} sees this` : "Only you"}{when ? ` · ${when}` : ""}{end ? <span className="end">{end}</span> : null}</div>;
}
const Av = ({ ch }: { ch: Challenges }) => <span className="pa-av sm" style={{ background: ch.colour }}>{ch.name.slice(0, 1).toUpperCase()}</span>;

function Sheet({ onClose, label, children }: { onClose: () => void; label: string; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent): void => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k); return () => { window.removeEventListener("keydown", k); };
  }, [onClose]);
  return <><div className="pa-scrim" onClick={onClose} /><div className="pa-sheet" role="dialog" aria-modal="true" aria-label={label}><div className="grab" />{children}</div></>;
}

/** Any amount: digits only, up to the service's ceiling. */
function OtherAmount({ onChange, label = "Other amount", focus = false }: { onChange: (n: number | null) => void; label?: string; focus?: boolean }) {
  const [text, setText] = useState("");
  return (
    <label className="pa-custom on" style={{ marginTop: 10 }}><span>{label}</span><span className="cin"><Dirham />
      <input autoFocus={focus} inputMode="decimal" maxLength={8} placeholder="e.g. 250" value={text} onChange={(e) => {
        const d = e.target.value.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1").replace(/(\.\d{2})\d+$/, "$1").slice(0, 8);
        setText(d);
        const n = Number(d);
        onChange(d && Number.isFinite(n) && n > 0 ? Math.min(MAX_AMOUNT, Math.round(n * 100) / 100) : null);
      }} aria-label={`${label} in dirhams`} /></span></label>
  );
}

/** The topic on a green panel: its card, tilted, and the shopping bag. */
function TopicArt({ title, sub, done, total }: { title: string; sub: string; done: number; total: number }) {
  const dots = Math.min(Math.max(total, 1), 8);
  return (
    <div className="pa-chpanel art" aria-hidden="true">
      <div className="tcard"><b>{title}</b><small>{sub}</small><div className="pa-dots">{Array.from({ length: dots }, (_, i) => <i key={i} className={i < Math.round((done / Math.max(1, total)) * dots) ? "on" : ""} />)}</div></div>
      <div className="tbag"><img src={BAG} alt="" /></div>
    </div>
  );
}

const threadOf = (ch: Challenges, c: TopicChallenge): { domain: GoalsDomain; thread: GoalsThread } | null => {
  const d = ch.goals?.domains.find((x) => x.code === c.topic.domain);
  const t = d?.threads.find((x) => x.code === c.topic.thread);
  return d && t ? { domain: d, thread: t } : null;
};

/* ───────────── Your call ───────────── */

/** One card that needs the parent: a short label for the "next up" list, and the card itself. */
export interface ChallengeCall { key: string; label: string; node: React.ReactNode }

/**
 * The cards that need the parent, in order. With `holdOffers` (the simpler Today), a new topic's offer,
 * a "run it again" and a practice nudge wait while a real challenge is still going.
 */
export function challengeCalls(ch: Challenges, holdOffers = false): ChallengeCall[] {
  if (!ch.on) return [];
  const list = ch.data?.challenges ?? [];
  const going = holdOffers && list.some((c) => isActive(c) && !isPractice(c) && c.id !== ch.justOn);
  const out: ChallengeCall[] = [];
  for (const c of list.filter((x) => x.status === "planned" && !isPractice(x))) out.push({ key: `approve-${c.id}`, label: `${ch.name}'s plan for ${taskWords(c.task).the}`, node: <ApproveCard key={c.id} ch={ch} c={c} /> });
  for (const c of list.filter((x) => x.status === "approved" && x.payment?.status === "failed")) out.push({ key: `failed-${c.id}`, label: "A payment that didn't go through", node: <FailedCard key={c.id} ch={ch} c={c} /> });
  for (const c of list.filter((x) => x.status === "receiptSubmitted" && x.receiptProblem)) out.push({ key: `receipt-${c.id}`, label: `${ch.name}'s receipt`, node: <ReceiptProblemCard key={c.id} ch={ch} c={c} /> });
  if (!going) {
    if (ch.suggestion) out.push({ key: `suggest-${ch.suggestion.thread.code}`, label: `The ${ch.suggestion.thread.name} challenge`, node: <TurnOnCard key={`${ch.childId}-${ch.suggestion.thread.code}`} ch={ch} s={ch.suggestion} /> });
    if (!ch.suggestion && ch.again) out.push({ key: `again-${ch.again.thread}`, label: `Run ${ch.again.title} again`, node: <AgainCard key={`${ch.childId}-again-${ch.again.thread}`} ch={ch} a={ch.again} /> });
    for (const c of ch.nudges) out.push({ key: `nudge-${c.id}`, label: `${ch.name}'s practice`, node: <NudgeCard key={`nudge-${c.id}`} ch={ch} c={c} /> });
  }
  return out;
}

/** The challenge just turned on, answered (it reads as done, so it is not a decision). */
export function JustOnCard({ ch }: { ch: Challenges }) {
  if (!ch.on) return null;
  const fresh = (ch.data?.challenges ?? []).find((c) => c.id === ch.justOn && c.status === "on");
  return fresh ? <OnCard ch={ch} c={fresh} /> : null;
}

/** Where the most important challenge stands, for Frank's note on the simpler Today. */
export type ChallengeMoment =
  | { kind: "result"; task: string; planned: number; spent: number; head: string; practice: boolean }
  | { kind: "plan"; task: string; total: number }
  | { kind: "shopping"; task: string; till: boolean }
  | { kind: "learning"; task: string; topic: string; left: number }
  | { kind: "planning"; task: string };

export function challengeMoment(ch: Challenges): ChallengeMoment | null {
  if (!ch.on) return null;
  const live = (ch.data?.challenges ?? []).filter((c) => isActive(c)).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  const real = live.filter((c) => !isPractice(c));
  const pick = (st: TopicChallenge["status"][]): TopicChallenge | undefined => real.find((c) => st.includes(c.status));
  const res = pick(["checked", "reflected"]);
  if (res?.check) return { kind: "result", task: taskWords(res.task).the, planned: res.check.plannedTotal, spent: res.check.actualTotal, head: howClose(res.check).head, practice: false };
  const plan = pick(["planned"]);
  if (plan?.plan) return { kind: "plan", task: taskWords(plan.task).the, total: plan.plan.total };
  const shop = pick(["approved", "paid", "shopping", "receiptSubmitted"]);
  if (shop) return { kind: "shopping", task: taskWords(shop.task).the, till: shop.approval?.payMode === "till" };
  const on = pick(["on"]);
  if (on) {
    const t = threadOf(ch, on);
    const left = t ? Math.max(0, t.thread.total - t.thread.done) : 0;
    return left > 0 && !on.plan ? { kind: "learning", task: taskWords(on.task).the, topic: on.topic.title, left } : { kind: "planning", task: taskWords(on.task).the };
  }
  return null;
}

/** The cards that need the parent, for the Your call section of Today. */
export function ChallengeCalls({ ch }: { ch: Challenges }) {
  if (!ch.on) return null;
  const list = ch.data?.challenges ?? [];
  const fresh = list.find((c) => c.id === ch.justOn && c.status === "on");
  return (
    <>
      {fresh ? <OnCard ch={ch} c={fresh} /> : null}
      {ch.suggestion ? <TurnOnCard key={`${ch.childId}-${ch.suggestion.thread.code}`} ch={ch} s={ch.suggestion} /> : null}
      {!ch.suggestion && ch.again ? <AgainCard key={`${ch.childId}-again-${ch.again.thread}`} ch={ch} a={ch.again} /> : null}
      {ch.nudges.map((c) => <NudgeCard key={`nudge-${c.id}`} ch={ch} c={c} />)}
      {list.filter((c) => c.status === "planned" && !isPractice(c)).map((c) => <ApproveCard key={c.id} ch={ch} c={c} />)}
      {list.filter((c) => c.status === "approved" && c.payment?.status === "failed").map((c) => <FailedCard key={c.id} ch={ch} c={c} />)}
      {list.filter((c) => c.status === "receiptSubmitted" && c.receiptProblem).map((c) => <ReceiptProblemCard key={c.id} ch={ch} c={c} />)}
    </>
  );
}

function TurnOnCard({ ch, s }: { ch: Challenges; s: { domain: GoalsDomain; thread: GoalsThread } }) {
  const rec = ch.data?.band?.recommendedAmount ?? 100;
  const opts = amountOptions(rec);
  const [amount, setAmount] = useState<number | null>(rec);
  const [other, setOther] = useState(false);
  const w = taskWords(TASKS[0] ?? "Family dinner");
  const ok = amount !== null && amount > 0;
  return (
    <article className="pa-post" id={`ch-suggest-${s.thread.code}`}>
      <Seen name={ch.name} child={false} when="now" />
      {ch.compact
        ? <div className="pa-say"><Av ch={ch} />{ch.name} <em>is starting</em> {s.thread.name}. <em>Turn on the</em> {w.core} <em>challenge?</em></div>
        : <div className="pa-say"><Av ch={ch} />{ch.name} <em>is starting</em> {s.thread.name}. <em>At the end:</em> plan {w.a} <em>with real money.</em></div>}
      <TopicArt title={s.thread.name} sub={`${s.domain.shortName} · ${s.thread.total} lessons`} done={s.thread.done} total={s.thread.total} />
      {ch.compact ? null : <div className="pa-q">Turn on the challenge?</div>}
      <div className="pa-amounts pa-chamts" role="group" aria-label="Amount">
        {opts.map((v) => <button key={v} type="button" className={`pa-amt${v === rec ? " rec" : ""}`} aria-pressed={!other && amount === v} onClick={() => { setOther(false); setAmount(v); }}><Amt n={v} /></button>)}
        <button type="button" className="pa-amt" aria-pressed={other} onClick={() => { setOther(true); setAmount(null); }}>Other</button>
      </div>
      {other ? <OtherAmount onChange={setAmount} focus /> : null}
      <div className="pa-acts">
        <button type="button" className="pa-btn grow" disabled={!ok || ch.busy === "ch-on"} onClick={() => { if (ok) void ch.turnOn({ domain: s.domain.code, thread: s.thread.code, task: TASKS[0] ?? "Family dinner", amount }); }}>Turn on</button>
        <button type="button" className="pa-btn ghost" disabled={ch.busy === "ch-not-now"} onClick={() => { ch.notNow(s.domain.code, s.thread.code); }}>Not now</button>
      </div>
      {ch.compact
        ? <div className="pa-fine">You approve the plan and the payment. Not now: practice with pretend money.</div>
        : <div className="pa-fine">{ch.name} sees the goal now and plans once the lessons are done. You still approve {ch.r.their} budget and the payment at the end. Not now? {ch.name} can still try it as practice, with pretend money.</div>}
    </article>
  );
}

/** A month after a challenge closed: run it again, with what it cost last time as the starting amount. */
function AgainCard({ ch, a }: { ch: Challenges; a: ChallengeAgain }) {
  const last = (ch.data?.challenges ?? []).filter((c) => c.topic.domain === a.domain && c.topic.thread === a.thread && c.status === "closed").pop();
  const rec = last?.mode === "practice" ? ch.data?.band?.recommendedAmount ?? 100 : last?.amount ?? ch.data?.band?.recommendedAmount ?? 100;
  const opts = amountOptions(rec);
  const [amount, setAmount] = useState<number | null>(rec);
  const [other, setOther] = useState(false);
  const w = taskWords(a.task);
  const ok = amount !== null && amount > 0;
  const ran = last?.mode === "practice" ? <>{ch.name} <em>practised</em> {w.the} <em>for</em> {a.title} <em>last month.</em> Make it real this time?</> : <>{ch.name} <em>did</em> {w.the} <em>for</em> {a.title} <em>last month.</em> Run it again?</>;
  return (
    <article className="pa-post" id={`ch-again-${a.thread}`}>
      <Seen name={ch.name} child={false} when={whenOf(a.closedAt)} end={<span className="pa-chip off">Run {a.lastRun + 1}</span>} />
      <div className="pa-say"><Av ch={ch} />{ran}</div>
      {last?.check ? <div className="pa-status"><b>Last time:</b> planned <Amt n={last.check.plannedTotal} />, {last.mode === "practice" ? "real prices came to" : "spent"} <Amt n={last.check.actualTotal} />. A second go shows what stuck.</div> : null}
      <div className="pa-amounts pa-chamts" role="group" aria-label="Amount">
        {opts.map((v) => <button key={v} type="button" className={`pa-amt${v === rec ? " rec" : ""}`} aria-pressed={!other && amount === v} onClick={() => { setOther(false); setAmount(v); }}><Amt n={v} /></button>)}
        <button type="button" className="pa-amt" aria-pressed={other} onClick={() => { setOther(true); setAmount(null); }}>Other</button>
      </div>
      {other ? <OtherAmount onChange={setAmount} focus /> : null}
      <div className="pa-acts">
        <button type="button" className="pa-btn grow" disabled={!ok || ch.busy === "ch-on"} onClick={() => { if (ok) void ch.turnOn({ domain: a.domain, thread: a.thread, task: a.task, amount }); }}>Run it again</button>
        <button type="button" className="pa-btn ghost" onClick={() => { ch.dismiss(ch.againKey(a)); }}>Not now</button>
      </div>
    </article>
  );
}

/** Two weeks after "Not now": once, gently, what the practice showed and the door to the real thing. Never pressure. */
function NudgeCard({ ch, c }: { ch: Challenges; c: TopicChallenge }) {
  const w = taskWords(c.task);
  const rec = ch.data?.band?.recommendedAmount ?? c.amount;
  const done = c.status === "closed" && c.practice;
  return (
    <article className="pa-post" id={`ch-nudge-${c.id}`}>
      <Seen name={ch.name} child={false} when={whenOf(c.declined?.nudgeAt)} />
      <div className="pa-say"><Av ch={ch} />{done ? <>{ch.name} <em>practised</em> {w.the} <em>with pretend money</em> <span className="pa-stars" aria-label={`${c.practice?.stars ?? 1} of 3 stars`}>{[1, 2, 3].map((i) => <i key={i} className={i <= (c.practice?.stars ?? 0) ? "on" : ""}>★</i>)}</span></> : <>{ch.name} <em>is practising</em> {w.the} <em>with pretend money</em></>}</div>
      <div className="pa-status">{done && c.check ? <><b>{cap(ch.r.they)} planned <Amt n={c.check.plannedTotal} />; real prices came to <Amt n={c.check.actualTotal} />.</b> </> : null}Whenever you're ready, the real version is one tap: {ch.name} plans, you approve, and you choose the amount.</div>
      <div className="pa-acts">
        <button type="button" className="pa-btn grow" disabled={ch.busy === "ch-on"} onClick={() => { ch.dismiss(ch.nudgeKey(c.id)); void ch.turnOn({ domain: c.topic.domain, thread: c.topic.thread, task: c.task, amount: rec }); }}>Make it real · <Amt n={rec} /></button>
        <button type="button" className="pa-btn ghost" onClick={() => { ch.dismiss(ch.nudgeKey(c.id)); }}>Maybe later</button>
      </div>
      <div className="pa-fine">We'll only mention this once.</div>
    </article>
  );
}

/** Just turned on: the same card, answered. */
function OnCard({ ch, c }: { ch: Challenges; c: TopicChallenge }) {
  const t = threadOf(ch, c);
  const w = taskWords(c.task);
  return (
    <>
      <article className="pa-post" id={`ch-${c.id}`}>
        <Seen name={ch.name} child={false} when={whenOf(c.offeredAt)} end={<span className="pa-chip ok">On</span>} />
        <div className="pa-say"><Av ch={ch} />{ch.name} <em>is starting</em> {c.topic.title}. <em>At the end:</em> plan {w.a} <em>with real money.</em></div>
        <TopicArt title={c.topic.title} sub={t ? `${t.domain.shortName} · ${t.thread.total} lessons` : "Topic"} done={t?.thread.done ?? 0} total={t?.thread.total ?? 4} />
        <div className="pa-status"><b>Challenge on · <Amt n={c.amount} />.</b> {ch.name} can see it now. You'll get the plan to approve before any money moves.</div>
      </article>
      <div className="pa-frank"><img src={FRANK} alt="Uncle Frank" /><div className="bub"><b>Uncle Frank</b><p>A goal at the start makes the lessons matter. Most families pick the amount they'd spend on the {w.core} anyway.</p></div></div>
    </>
  );
}

/** What happens once the parent has said yes: a sheet when the money moved, a toast otherwise. */
function afterApprove(ch: Challenges, c: TopicChallenge): string | undefined {
  const p = c.payment?.status;
  if (c.approval?.payMode === "till") { ch.setSheet({ kind: "till", id: c.id }); return undefined; }
  if (c.status === "paid" || p === "confirmed" || p === "sent" || p === "detected") { ch.setSheet({ kind: "sent", id: c.id }); return undefined; }
  if (p === "due") return `Copy the details and send ${aed(sentOf(c))} from your bank`;
  if (p === "failed") return "The bank didn't send it. Try again from Today";
  return undefined;
}

function ApproveCard({ ch, c }: { ch: Challenges; c: TopicChallenge }) {
  const plan = c.plan;
  const [sendAmount, setSendAmount] = useState(c.amount);
  const [amts, setAmts] = useState(false);
  const [back, setBack] = useState(false);
  const [note, setNote] = useState("");
  if (!plan) return null;
  const w = taskWords(c.task);
  const t = threadOf(ch, c);
  const finished = !t || t.thread.done >= t.thread.total;
  const opts = Array.from(new Set([plan.total, Math.ceil(plan.total / 10) * 10, c.amount])).filter((v) => v >= plan.total && v <= c.amount).sort((a, b) => a - b);
  const spotted = plan.lines.some((l) => l.spotted);
  const key = `ch-approve-${c.id}`;
  return (
    <article className="pa-post" id={`ch-${c.id}`}>
      <Seen name={ch.name} child={false} when={whenOf(plan.at)} />
      {ch.compact
        ? <div className="pa-say"><Av ch={ch} />{ch.name}'s <em>plan for</em> {w.the}: <Amt n={plan.total} /> <em>of</em> <Amt n={c.amount} /></div>
        : <div className="pa-say"><Av ch={ch} />{ch.name} <em>{finished ? "finished" : "is learning"}</em> {c.topic.title}. <em>We challenged {ch.name} to plan {w.the}. Here is the budget:</em> <Amt n={plan.total} /> <em>of</em> <Amt n={c.amount} /></div>}
      <div className="pa-chpanel">
        <div className="pa-lst">
          {plan.lines.map((l, i) => <div key={i} className="pa-lr"><span>{l.spotted ? <i className="pa-spot" title={`${ch.name} spotted this price`} /> : null}{l.item}{l.qty > 1 ? ` × ${l.qty}` : ""}</span><b><Amt n={Math.round(l.price * l.qty * 100) / 100} /></b></div>)}
          <div className="pa-lr tot"><span>{ch.name}'s plan</span><b><Amt n={plan.total} /></b></div>
        </div>
        {spotted ? <div className="pa-legend"><i className="pa-spot" />Prices {ch.name} spotted</div> : null}
      </div>
      {amts ? (
        <>
          <div className="pa-q">Change the amount</div>
          <div className="pa-amounts" role="group" aria-label="Amount to send">{opts.map((v) => <button key={v} type="button" className="pa-amt" aria-pressed={sendAmount === v} onClick={() => { setSendAmount(v); }}><Amt n={v} /></button>)}</div>
        </>
      ) : null}
      <div className="pa-acts"><button type="button" className="pa-btn grow" disabled={ch.busy === key} onClick={() => void ch.act(key, () => ch.api.approveChallenge(ch.childId, c.id, "send", sendAmount), (cc) => afterApprove(ch, cc))}><span>Send <Amt n={sendAmount} /> to {ch.name}</span></button></div>
      <div className="pa-acts" style={{ marginTop: 8 }}><button type="button" className="pa-btn ghost grow" disabled={ch.busy === key} onClick={() => void ch.act(key, () => ch.api.approveChallenge(ch.childId, c.id, "till"), (cc) => afterApprove(ch, cc))}>I'll pay at the till</button></div>
      {back ? (
        <div className="pa-sendback">
          <div className="pa-field" style={{ marginTop: 0 }}><label htmlFor={`sb-${c.id}`}>A note for {ch.name}</label><input id={`sb-${c.id}`} maxLength={140} value={note} onChange={(e) => { setNote(e.target.value); }} placeholder="Swap the kunafa for fruit?" /></div>
          <div className="pa-acts"><button type="button" className="pa-btn small grow" disabled={ch.busy === key} onClick={() => void ch.act(key, () => ch.api.sendBackChallenge(ch.childId, c.id, note.trim() || undefined), () => `Sent back to ${ch.name}${note.trim() ? " with your note" : ""}`)}>Send it back</button><button type="button" className="pa-btn ghost small" onClick={() => { setBack(false); }}>Keep it</button></div>
        </div>
      ) : (
        <div className="pa-links">
          {amts || opts.length < 2 ? null : <button type="button" className="pa-link" onClick={() => { setAmts(true); }}>Change amount</button>}
          <button type="button" className="pa-link quiet" onClick={() => { setBack(true); }}>Send it back</button>
        </div>
      )}
      <div className="pa-fine"><span className="pa-chip task" style={{ marginRight: 6 }}>Task money</span>From your bank to {ch.name}'s own account.</div>
    </article>
  );
}

function FailedCard({ ch, c }: { ch: Challenges; c: TopicChallenge }) {
  const p = (ch.view?.payments ?? []).find((x) => x.id === c.payment?.paymentId);
  const w = taskWords(c.task);
  const key = `ch-retry-${c.id}`;
  return (
    <article className="pa-post" id={`ch-${c.id}`}>
      <Seen name={ch.name} child={false} when={whenOf(p?.history[p.history.length - 1]?.at ?? c.updatedAt)} end={<span className="pa-chip bad">Didn't go through</span>} />
      <div className="pa-say">The <Amt n={sentOf(c)} /> <em>for</em> {w.the} <em>didn't reach {ch.name}</em></div>
      <div className="pa-why">{p?.failureReason ? <Txt s={`Your bank said: ${p.failureReason}.`} /> : "Your bank didn't send it."} Nothing left your account. Try again, or call the challenge off.</div>
      <div className="pa-acts"><button type="button" className="pa-btn grow" disabled={ch.busy === key} onClick={() => void ch.act(key, () => ch.api.retryChallengePayment(ch.childId, c.id), (cc) => afterApprove(ch, cc))}>Try again</button>
        <button type="button" className="pa-btn ghost" disabled={ch.busy === key} onClick={() => void ch.act(key, () => ch.api.cancelChallenge(ch.childId, c.id, "payment didn't go through"), () => "Challenge called off")}>Call it off</button></div>
    </article>
  );
}

function ReceiptProblemCard({ ch, c }: { ch: Challenges; c: TopicChallenge }) {
  const [total, setTotal] = useState<number | null>(null);
  const key = `ch-check-${c.id}`;
  return (
    <article className="pa-post" id={`ch-${c.id}`}>
      <Seen name={ch.name} child={false} when={whenOf(c.updatedAt)} />
      <div className="pa-say"><Av ch={ch} />{ch.name}'s receipt <em>couldn't be read</em></div>
      <div className="pa-why"><Txt s={c.receiptProblem ?? ""} />{/[.!?]$/.test(c.receiptProblem ?? "") ? "" : "."} Type what the shop came to and we'll check it against the plan of <Amt n={c.plan?.total ?? 0} />.</div>
      <OtherAmount onChange={setTotal} label="Total on the receipt" />
      <div className="pa-acts"><button type="button" className="pa-btn block" disabled={total === null || ch.busy === key} onClick={() => { if (total !== null) void ch.act(key, () => ch.api.checkChallenge(ch.childId, c.id, total), () => "Checked against the plan"); }}>Check it</button></div>
    </article>
  );
}

/* ───────────── What's happening ───────────── */

const STAGES = ["Plan", "Approve", "Shop", "Receipt", "Result"];
const StageIcon = ({ i, c }: { i: number; c: string }) => {
  const p = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: c, strokeWidth: 2.4, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  if (i === 0) return <svg {...p}><path d="M8 6h11M8 12h11M8 18h11M4 6h.5M4 12h.5M4 18h.5" /></svg>;
  if (i === 1) return <Tick c={c} s={18} w={3} />;
  if (i === 2) return <svg {...p}><path d="M5 8h14l-1.5 12h-11zM9 8V6a3 3 0 0 1 6 0v2" /></svg>;
  if (i === 3) return <svg {...p}><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.6" /></svg>;
  return <svg {...p}><path d="M5 20V12M12 20V5M19 20v-6" /></svg>;
};
const stageOf = (c: TopicChallenge): number => {
  if (c.status === "on") return 0;
  if (c.status === "planned") return 1;
  if (c.status === "approved") return c.approval?.payMode === "till" ? 2 : 1;
  if (c.status === "paid" || c.status === "shopping") return 2;
  if (c.status === "receiptSubmitted") return 3;
  return 4;
};

function Stepper({ stage }: { stage: number }) {
  return (
    <div className="pa-chpanel"><div className="pa-track5" role="list" aria-label="Challenge steps">
      {STAGES.map((s, i) => <div key={s} role="listitem" className={`pa-tk ${i < stage ? "done" : i === stage ? "now" : "later"}`} aria-current={i === stage ? "step" : undefined}><i><StageIcon i={i} c={i === stage ? "#fff" : "#0F2A12"} /></i>{s}</div>)}
    </div></div>
  );
}

/** The live card: where the challenge is, one line of what happens next. */
function Tracker({ ch, c }: { ch: Challenges; c: TopicChallenge }) {
  const w = taskWords(c.task);
  const till = c.approval?.payMode === "till";
  const sent = sentOf(c);
  const p = c.payment?.status;
  let line: React.ReactNode;
  if (isPractice(c)) {
    line = c.status === "on" ? <><b>Practice, no money.</b> {ch.name} plans {w.the} with a pretend budget of <Amt n={c.amount} />.</>
      : c.status === "planned" ? <><b>{ch.name} planned <Amt n={c.plan?.total ?? 0} /> of a pretend <Amt n={c.amount} />.</b> Next: checking real prices.</>
      : <><b>{ch.name} is checking real prices</b> against {ch.r.their} plan. No money moves.</>;
    return (
      <article className="pa-post" id={`ch-${c.id}`}>
        <Seen name={ch.name} child when={whenOf(c.updatedAt)} end={<span className="pa-chip off">Practice</span>} />
        <div className="pa-say"><Av ch={ch} />{ch.name}'s <em>{w.core} practice</em></div>
        <div className="pa-status">{line}</div>
      </article>
    );
  }
  if (c.status === "on") line = c.sentBack ? <><b>You sent the plan back.</b> {ch.name} is changing it{c.sentBack.note ? <>: “{c.sentBack.note}”</> : "."}</> : <><b>{ch.name} is planning.</b> You'll see {ch.r.their} list before any money moves.</>;
  else if (c.status === "approved" && !till) line = p === "due" ? <><b>Waiting for your payment.</b> Send <Amt n={sent} /> from your banking app, then {ch.name} can shop.</> : p === "failed" ? <><b>The payment didn't go through.</b> Try again above.</> : <><b>On its way:</b> <Amt n={sent} /> to {ch.name}'s own account.</>;
  else if ((c.status === "approved" || c.status === "shopping") && till) line = <><b>You're paying at the till.</b> {ch.name} is leading the shop from the list.</>;
  else if (c.status === "paid") line = <><b>Sent and arrived:</b> <Amt n={sent} /> in {ch.name}'s own account. {ch.name} can go shopping.</>;
  else if (c.status === "shopping") line = <><b>Sent and arrived:</b> <Amt n={sent} /> in {ch.name}'s own account. {ch.name} is at the shop.</>;
  else if (c.status === "receiptSubmitted") line = c.receiptProblem ? <><b>The receipt couldn't be read.</b> Type the total above.</> : <><b>Reading the receipt.</b> The card number is hidden before anything is read.</>;
  else line = <><b>The result is in.</b> Have a look when you're ready.</>;
  const moved = !till && (c.status === "paid" || c.status === "shopping" || c.status === "receiptSubmitted");
  return (
    <>
      <article className="pa-post" id={`ch-${c.id}`}>
        <Seen name={ch.name} child when={whenOf(c.updatedAt)} />
        <div className="pa-say"><Av ch={ch} />{ch.name}'s <em>{w.core} challenge</em></div>
        <Stepper stage={stageOf(c)} />
        <div className="pa-status">{line}</div>
      </article>
      {moved ? (
        <div className="pa-post quiet">
          <Seen name={ch.name} child when={whenOf(c.approval?.at)} end={<span className="pa-chip ok">Arrived</span>} />
          <div className="pa-say">You <em>sent</em> {ch.name} <Amt n={sent} /> <em>for</em> {w.the}</div>
          <div style={{ marginTop: 8 }}><span className="pa-chip task">Task money</span></div>
        </div>
      ) : null}
    </>
  );
}

/** While the topic is still being learned: progress, and the prices the child spotted for the challenge. */
function Learning({ ch, c, t }: { ch: Challenges; c: TopicChallenge; t: { domain: GoalsDomain; thread: GoalsThread } }) {
  const w = taskWords(c.task);
  const items = c.spotted.map((s) => lc(s.item));
  return (
    <>
      <article className="pa-post" id={`ch-${c.id}`}>
        <Seen name={ch.name} child when={whenOf(c.spotted[c.spotted.length - 1]?.at ?? c.offeredAt)} />
        <div className="pa-say"><Av ch={ch} />{ch.name} <em>is learning</em> {c.topic.title} <em>· {t.thread.done} of {t.thread.total}</em></div>
        <div className="pa-status">{items.length
          ? <><b>{ch.name} spotted {items.length === 1 ? "a real price" : `${items.length} real prices`}</b> for the {w.core} challenge at the shop: {listOf(items)}.</>
          : isPractice(c) ? <><b>Practice, no money.</b> {ch.name} sees the goal and plans {w.the} with a pretend budget once the lessons are done.</>
          : <><b>Challenge on.</b> {ch.name} sees the goal at the top of the topic and plans {w.the} once the lessons are done.</>}</div>
      </article>
      <div className="pa-post quiet">
        <Seen name={ch.name} child={false} when={whenOf(c.offeredAt)} end={<span className={`pa-chip ${isPractice(c) ? "off" : "ok"}`}>{isPractice(c) ? "Practice" : "On"}</span>} />
        <div className="pa-say">{isPractice(c) ? <>You <em>said not now</em> <em>·</em> {ch.name} practises it</> : <>You <em>turned on</em> the {w.core} challenge <em>·</em> <Amt n={c.amount} /></>}</div>
      </div>
    </>
  );
}

/** What is happening with each challenge, for Today below Your call. */
export function ChallengeFeed({ ch }: { ch: Challenges }) {
  const [cheered, setCheered] = useState<Set<string>>(() => new Set());
  if (!ch.on) return null;
  // A plan to approve sits in Your call; a practice's plan needs nobody, so it shows here.
  const list = (ch.data?.challenges ?? []).filter((c) => c.status !== "cancelled" && (c.status !== "planned" || isPractice(c)) && c.id !== ch.justOn);
  // Going first (newest first), then the latest finished one (and any cheered just now).
  let finished = 0;
  const shown = list.filter((c) => c.status !== "closed" || cheered.has(c.id) || Date.now() - Date.parse(c.closedAt ?? "") < DONE_SHOWN_MS)
    .sort((a, b) => Number(a.status === "closed") - Number(b.status === "closed") || Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .filter((c) => c.status !== "closed" || cheered.has(c.id) || ++finished <= 1);
  if (!shown.length) return null;
  return (
    <>
      {shown.map((c) => {
        if (c.status === "on") {
          const t = threadOf(ch, c);
          // Still learning, with no plan yet: progress and spotted prices. A plan sent back is a planning step.
          const learning = c.locked ?? (t ? t.thread.done < t.thread.total : false);
          return t && learning && !c.sentBack && !c.plan ? <Learning key={c.id} ch={ch} c={c} t={t} /> : <Tracker key={c.id} ch={ch} c={c} />;
        }
        if ((c.status === "checked" || c.status === "reflected" || c.status === "closed") && c.check) {
          return <Result key={c.id} ch={ch} c={c} cheeredNow={cheered.has(c.id)} onCheered={() => { setCheered((s) => new Set(s).add(c.id)); }} />;
        }
        return <Tracker key={c.id} ch={ch} c={c} />;
      })}
    </>
  );
}

const WAVE = [10, 18, 24, 14, 26, 20, 12, 22, 28, 16, 8, 18, 24, 12, 20, 14, 26, 10, 16, 22, 12];
const RULE_WORDS: Record<LeftoverRule, string> = { keep: "Keep it", save: "Save it", return: "Give it back" };

/** Planned against spent, the child's swaps and voice note, the change, and the Cheer that closes it. */
function Result({ ch, c, cheeredNow, onCheered }: { ch: Challenges; c: TopicChallenge; cheeredNow: boolean; onCheered: () => void }) {
  const jars = ch.view?.jars ?? [];
  const [rule, setRule] = useState<LeftoverRule>(c.leftoverRule === "save" && jars.length === 0 ? "keep" : c.leftoverRule);
  const [jarId, setJarId] = useState<string>(c.leftover?.jarId ?? jars[0]?.id ?? "");
  const [changing, setChanging] = useState(false);
  const check = c.check;
  if (!check) return null;
  const w = taskWords(c.task);
  const close = howClose(check);
  const closed = c.status === "closed";
  const sent = sentOf(c);
  const till = c.approval?.payMode === "till";
  const change = Math.max(0, Math.round((sent - check.actualTotal) * 100) / 100);
  const over = !till && check.actualTotal > sent + 0.005;
  const max = Math.max(check.plannedTotal, check.actualTotal, c.mode === "practice" ? 0 : c.amount, 1);
  const swaps = check.lines.filter((l) => (l.status === "under" || l.status === "over") && l.diff !== undefined).slice(0, 3);
  const extra = check.lines.filter((l) => l.status === "not-planned");
  const vn = voiceNote(c.reflection?.noteRef);
  const practice = isPractice(c);
  const why = c.leftoverFrom === "family" || !c.leftoverFrom ? ", as your family rule says" : c.leftoverFrom === "challenge" ? ", as you chose" : "";
  const month = new Date(c.closedAt ?? check.at).toLocaleDateString("en-GB", { month: "long" });
  const jarName = (id: string | undefined): string => { const n = jars.find((j) => j.id === id)?.name; return n ? `the ${n} jar` : "a jar"; };
  const outRule = closed ? c.leftover?.rule ?? rule : rule;
  const key = `ch-close-${c.id}`;
  const keep = (): React.ReactNode => {
    if (till || practice) return null;
    if (over) return <div className="pa-keep warn"><img src={JAR} alt="" /><span><b>It cost <Amt n={Math.round((check.actualTotal - sent) * 100) / 100} /> more than the task money.</b> Talk it through with {ch.r.them}.</span></div>;
    if (change <= 0) return <div className="pa-keep"><img src={JAR} alt="" /><span><b>No change left.</b> Every dirham went on {w.the}.</span></div>;
    const chip = outRule === "return" ? <span className="pa-chip task">Task money</span> : <span className="pa-chip reward">Reward</span>;
    const words = closed
      ? (outRule === "keep" ? <><b>Kept the change: <Amt n={change} /></b>. It's {ch.r.their} reward money{why}.</>
        : outRule === "save" ? <><b>Saved the change: <Amt n={change} /></b> into {jarName(c.leftover?.jarId)}{why}.</>
        : <><b>Change back to you: <Amt n={change} /></b>. {ch.name} hands it back{why}.</>)
      : (outRule === "keep" ? <><b>The change: <Amt n={change} /></b>. {ch.name} keeps it as reward money{why}.</>
        : outRule === "save" ? <><b>The change: <Amt n={change} /></b> goes into {jarName(jarId)}{why}.</>
        : <><b>The change: <Amt n={change} /></b> goes back to you{why}.</>);
    return <div className="pa-keep"><img src={JAR} alt="" /><span>{words} {chip}</span></div>;
  };
  return (
    <>
      {closed ? null : <div className="pa-section"><span>New from {ch.name}</span><small>{cap(whenOf(c.reflection?.at ?? check.at))}</small></div>}
      <article className="pa-post" id={`ch-${c.id}`}>
        <Seen name={ch.name} child when={whenOf(c.reflection?.at ?? check.at)} />
        <div className="pa-say"><Av ch={ch} />{ch.name} <em>planned</em> <Amt n={check.plannedTotal} /> <em>{practice ? "and real prices came to" : "and spent"}</em> <Amt n={check.actualTotal} /> <em className="pa-nowrap">· {close.short}</em>{practice ? <span className="pa-chip off" style={{ marginLeft: 6 }}>Practice</span> : null}</div>
        <div className="pa-chpanel result"><span className="pa-sticker">{close.head}</span>
          <div className="pa-bars2">
            <div className="b2"><span>PLANNED</span><span className="bt"><i style={{ width: `${(check.plannedTotal / max) * 100}%` }} /></span><b><Amt n={check.plannedTotal} /></b></div>
            <div className="b2"><span>{practice ? "REAL" : "SPENT"}</span><span className="bt"><i className="sp" style={{ width: `${(check.actualTotal / max) * 100}%` }} /></span><b><Amt n={check.actualTotal} /></b></div>
          </div>
        </div>
        {swaps.length || extra.length ? (
          <div className="pa-swaps">
            {swaps.map((l) => (l.status === "under"
              ? <div key={l.item} className="sw"><i className="good"><Tick c="#58A700" s={14} /></i><span>{l.item}: saved <Amt n={Math.abs(l.diff ?? 0)} /></span></div>
              : <div key={l.item} className="sw"><i className="over">!</i><span>{l.item}: <Amt n={Math.abs(l.diff ?? 0)} /> over</span></div>))}
            {extra.length ? <div className="sw"><i className="over">!</i><span>Not on the plan: {extra.length > 3 ? `${extra.slice(0, 2).map((l) => lc(l.item)).join(", ")} and ${extra.length - 2} more` : listOf(extra.map((l) => lc(l.item)))}</span></div> : null}
          </div>
        ) : null}
        {vn ? <VoicePlayer ch={ch} c={c} seconds={vn.seconds} /> : null}
        {keep()}
        {!closed && !till && change > 0 ? (
          changing ? (
            <div className="pa-rule">
              <div className="pa-seg2" role="group" aria-label="The change">{(["keep", "save", "return"] as const).map((r) => <button key={r} type="button" aria-pressed={rule === r} disabled={r === "save" && jars.length === 0} onClick={() => { setRule(r); }}>{RULE_WORDS[r]}</button>)}</div>
              {rule === "save" && jars.length > 1 ? <div className="pa-dchips" role="group" aria-label="Jar">{jars.map((j) => <button key={j.id} type="button" aria-pressed={jarId === j.id} onClick={() => { setJarId(j.id); }}>{j.name}</button>)}</div> : null}
              {jars.length === 0 ? <div className="pa-small" style={{ marginTop: 6 }}>{ch.name} has no jars yet, so the change can't be saved into one.</div> : null}
              <button type="button" className="pa-link" onClick={() => { setChanging(false); }}>Done</button>
            </div>
          ) : <button type="button" className="pa-link small" onClick={() => { setChanging(true); }}>Change what happens to the change</button>
        ) : null}
        {practice ? (
          <div className="pa-keep"><span className="pa-stars big" aria-label={`${c.practice?.stars ?? 0} of 3 stars`}>{[1, 2, 3].map((i) => <i key={i} className={i <= (c.practice?.stars ?? 0) ? "on" : ""}>★</i>)}</span><span><b>{c.practice ? "Practice done." : "Practice, no money."}</b> {c.practice?.badge ? `${ch.name} earned the Practice Planner badge. ` : ""}No money moved.</span></div>
        ) : null}
        {practice ? (
          <div className="pa-acts">
            <button type="button" className="pa-btn grow" disabled={ch.busy === "ch-on"} onClick={() => void ch.turnOn({ domain: c.topic.domain, thread: c.topic.thread, task: c.task, amount: ch.data?.band?.recommendedAmount ?? c.amount })}>Make it real</button>
          </div>
        ) : (
        <div className="pa-acts">
          <button type="button" className="pa-cheer" aria-pressed={closed} disabled={closed || ch.busy === key} onClick={() => void ch.act(key, () => ch.api.closeChallenge(ch.childId, c.id, till ? undefined : rule, !till && rule === "save" && change > 0 ? jarId : undefined), () => { onCheered(); return `${ch.name} got your cheer`; })} aria-label={closed ? `You cheered ${ch.name}` : `Cheer ${ch.name}`}><Heart filled={closed} />{closed ? "Cheered" : "Cheer"}</button>
          {c.receipt ? <button type="button" className="pa-btn ghost grow" onClick={() => { ch.setSheet({ kind: "receipt", id: c.id }); }}>See the receipt</button> : null}
        </div>
        )}
        <ReportLine name={ch.name} month={month} at={c.closedAt ?? check.at} />
      </article>
      {cheeredNow ? <div className="pa-frank"><img src={FRANK} alt="Uncle Frank" /><div className="bub"><b>Uncle Frank</b><p>Cheer sent. {ch.name} will see it straight away.</p></div></div> : null}
    </>
  );
}

/** "This goes into Omar's December report": with the monthly report on, it opens that month (Family listens). */
function ReportLine({ name, month, at }: { name: string; month: string; at: string }) {
  const on = useFeature("monthlyReport");
  const icon = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true"><path d="M6 3h8l4 4v14H6z" /><path d="M9 12h6M9 16h6" /></svg>;
  if (!on) return <div className="pa-report">{icon}This goes into {name}'s {month} report.</div>;
  const d = new Date(at);
  const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  return <button type="button" className="pa-report link" onClick={() => { window.dispatchEvent(new CustomEvent("suited:open-report", { detail: { month: ym } })); }}>{icon}<span>This goes into <b>{name}'s {month} report</b>.</span></button>;
}

/**
 * The child's voice note: the main thing on the result card. Play, a waveform that
 * fills as it plays, and the length; the transcript sits behind "Read transcript" so a
 * long one never stretches the card. The audio is fetched on the first tap (guardians
 * only, kept 90 days) and lives only in this page's memory.
 */
function VoicePlayer({ ch, c, seconds }: { ch: Challenges; c: TopicChallenge; seconds: number }) {
  const [note, setNote] = useState<VoiceNote | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "playing" | "paused" | "gone" | "error">("idle");
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => { audio.current?.pause(); audio.current = null; }, []);
  const load = async (): Promise<VoiceNote | null> => {
    if (note) return note;
    setState("loading");
    try { const r = await ch.api.challengeVoiceNote(ch.childId, c.id); setNote(r.voiceNote); return r.voiceNote; }
    catch (e) { setState(e instanceof Error && /not found|no voice note|404/i.test(e.message) ? "gone" : "error"); return null; }
  };
  const toggle = async (): Promise<void> => {
    if (state === "playing") { audio.current?.pause(); setState("paused"); return; }
    const n = await load();
    if (!n) return;
    if (!audio.current) {
      const a = new Audio(`data:${n.mime};base64,${n.audio}`);
      a.ontimeupdate = () => { setAt(a.currentTime); };
      a.onended = () => { setState("paused"); setAt(0); };
      audio.current = a;
    }
    try { await audio.current.play(); setState("playing"); } catch { setState("error"); }
  };
  const len = note?.seconds ?? seconds;
  const progress = len > 0 ? Math.min(1, at / len) : 0;
  const transcript = note?.transcript ?? null;
  return (
    <div className="pa-vnwrap">
      <div className="pa-vn">
        <button type="button" className="pl" onClick={() => void toggle()} disabled={state === "loading" || state === "gone"} aria-label={state === "playing" ? `Pause ${ch.name}'s voice note` : `Play ${ch.name}'s voice note, ${clock(len)}`}>
          {state === "playing"
            ? <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1.5" fill="#fff" /><rect x="14" y="5" width="4" height="14" rx="1.5" fill="#fff" /></svg>
            : <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.9l10.4-6.5a1 1 0 0 0 0-1.8L9.5 4.6A1 1 0 0 0 8 5.5z" fill="#fff" /></svg>}
        </button>
        <span className="pa-grow">
          <b>{state === "gone" ? "This voice note has expired" : state === "error" ? "Couldn't play it. Tap to try again" : `${ch.name} left you a voice note`}</b>
          <span className="wave" aria-hidden="true">{WAVE.map((h, i) => <i key={i} className={i / WAVE.length < progress ? "on" : ""} style={{ height: h * 0.8 }} />)}</span>
        </span>
        <small>{state === "playing" || at > 0 ? clock(Math.max(0, Math.round(len - at))) : clock(len)}</small>
      </div>
      {state !== "gone" ? (
        <button type="button" className="pa-tr-toggle" aria-expanded={open} onClick={() => { setOpen((o) => !o); if (!note) void load().then((n) => { if (n) setState((s) => (s === "loading" ? "idle" : s)); }); }}>
          Read transcript <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true" style={{ transform: open ? "rotate(180deg)" : undefined }}><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      ) : null}
      {open && state !== "gone" ? <div className="pa-transcript">{note ? (transcript ? `“${transcript}”` : "No transcript for this one. Play it to hear it.") : "Loading…"}</div> : null}
    </div>
  );
}

/* ───────────── banner and sheets ───────────── */

/** The top banner, the sheets after a decision, and the new-challenge flow. Rendered once, at the top of the app. */
export function ChallengeLayer({ ch }: { ch: Challenges }) {
  if (!ch.on) return null;
  const s = ch.sheet;
  const c = s && s.kind !== "start" ? ch.data?.challenges.find((x) => x.id === s.id) : undefined;
  const close = (): void => { ch.setSheet(null); };
  return (
    <>
      {ch.banner ? (
        <button type="button" className="pa-notif" onClick={() => { const id = ch.banner?.id; ch.dismissBanner(); if (id) document.getElementById(`ch-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }); }}>
          <span className="ap"><Tick s={18} /></span><span className="pa-grow"><b>{ch.banner.title}</b><small><Txt s={ch.banner.sub} /></small></span>
        </button>
      ) : null}
      {s?.kind === "sent" && c ? <SentSheet ch={ch} c={c} onClose={close} /> : null}
      {s?.kind === "till" && c ? (
        <Sheet onClose={close} label="You'll pay at the till">
          <h3 className="c">You'll pay at the till</h3>
          <div className="pa-muted c">Nothing is sent. {ch.name} leads the shop from the list, snaps the receipt, and you both get the same result.</div>
          <button type="button" className="pa-btn block" style={{ marginTop: 16 }} onClick={close}>Got it</button>
        </Sheet>
      ) : null}
      {s?.kind === "receipt" && c?.receipt ? (
        <Sheet onClose={close} label={`${ch.name}'s receipt`}>
          <h3 className="c">{ch.name}'s receipt</h3>
          <div className="pa-muted c">What the receipt said. The photo is never kept.</div>
          <div className="pa-rcpt">
            {c.receipt.items.map((i, n) => <div key={n} className="pa-lr"><span>{i.name}{i.qty > 1 ? ` × ${i.qty}` : ""}</span><b><Amt n={i.price} /></b></div>)}
            <div className="pa-lr tot"><span>Total</span><b><Amt n={c.receipt.total} /></b></div>
          </div>
          {c.check?.source === "parent" ? <div className="pa-note">You set the total to <Amt n={c.check.actualTotal} />.</div> : null}
          <button type="button" className="pa-btn block" style={{ marginTop: 14 }} onClick={close}>Done</button>
        </Sheet>
      ) : null}
      {s?.kind === "start" ? <ChallengeStarter ch={ch} onClose={close} /> : null}
    </>
  );
}

function SentSheet({ ch, c, onClose }: { ch: Challenges; c: TopicChallenge; onClose: () => void }) {
  const simulated = useSimulated();
  const done = c.status !== "approved" || c.payment?.status === "confirmed";
  const amount = sentOf(c);
  const w = taskWords(c.task);
  return (
    <Sheet onClose={onClose} label={done ? `Sent to ${ch.name}` : `Sending to ${ch.name}`}>
      <h3 className="c">{done ? `Sent to ${ch.name}` : <>Sending <Amt n={amount} /> to {ch.name}</>}</h3>
      <div className="pa-muted c">From your bank to {ch.name}'s own account</div>
      <div className="pa-flow2">
        <div className="end"><i style={{ background: "var(--wash)" }}><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#111A14" strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true"><path d="M3 9.5 12 4l9 5.5zM5 10v8M9.6 10v8M14.4 10v8M19 10v8M3 20h18" /></svg></i>Your bank</div>
        <div className={`wire${done ? " go" : ""}`}><span className={`coin${done ? " done" : ""}`}><Dirham /></span></div>
        <div className="end"><i style={{ background: ch.colour }}><span className="din" style={{ color: "#fff", fontWeight: 700, fontSize: 20 }}>{ch.name.slice(0, 1).toUpperCase()}</span></i>{ch.name}'s account</div>
      </div>
      {done ? <div className="pa-sentok"><i><Tick s={15} w={3.6} /></i><span><Amt n={amount} /> sent to {ch.name}'s own account</span></div> : <div className="pa-muted c">Sending…</div>}
      <div className="c" style={{ marginTop: 10 }}><span className="pa-chip task">Task money · for {w.the}</span></div>
      {done && simulated ? <div className="c" style={{ marginTop: 10 }}><SimulatedNote /></div> : null}
      <button type="button" className="pa-btn block" style={{ marginTop: 16 }} disabled={!done} onClick={onClose}>Done</button>
    </Sheet>
  );
}

/* ───────────── a challenge for any topic ───────────── */

function ChallengeStarter({ ch, onClose }: { ch: Challenges; onClose: () => void }) {
  const goals = ch.goals;
  const rec = ch.data?.band?.recommendedAmount ?? 100;
  const opts = amountOptions(rec);
  const taken = useMemo(() => new Set((ch.data?.challenges ?? []).filter(isActive).map((c) => `${c.topic.domain}.${c.topic.thread}`)), [ch.data]);
  // The first pick: a money topic that has never had a challenge, the one being learned first.
  const first = useMemo(() => {
    if (ch.suggestion) return { domain: ch.suggestion.domain, thread: ch.suggestion.thread };
    const had = new Set((ch.data?.challenges ?? []).filter((c) => c.status !== "cancelled").map((c) => `${c.topic.domain}.${c.topic.thread}`));
    const fl = goals?.domains.find((d) => d.code === "FL");
    const t = fl?.threads.find((x) => x.done > 0 && x.done < x.total && !had.has(`FL.${x.code}`)) ?? fl?.threads.find((x) => x.done < x.total && !had.has(`FL.${x.code}`));
    return fl && t ? { domain: fl, thread: t } : null;
  }, [ch.suggestion, ch.data, goals]);
  const [pick, setPick] = useState<{ domain: GoalsDomain; thread: GoalsThread } | null>(first);
  const [browse, setBrowse] = useState(!first);
  const [domainCode, setDomainCode] = useState(first?.domain.code ?? "FL");
  const [task, setTask] = useState(TASKS[0] ?? "Family dinner");
  const [amount, setAmount] = useState<number | null>(rec);
  const [other, setOther] = useState(false);
  const [rule, setRule] = useState<LeftoverRule>("keep");
  const jars = ch.view?.jars ?? [];
  useEffect(() => { if (!pick && first) { setPick(first); setDomainCode(first.domain.code); } }, [first, pick]);
  useEffect(() => {
    const k = (e: KeyboardEvent): void => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k); return () => { window.removeEventListener("keydown", k); };
  }, [onClose]);
  const browseDomain = goals?.domains.find((d) => d.code === domainCode) ?? goals?.domains[0];
  const isSel = (d: GoalsDomain, t: GoalsThread): boolean => pick?.domain.code === d.code && pick.thread.code === t.code;
  const card = (d: GoalsDomain, t: GoalsThread, tag?: string) => {
    const has = taken.has(`${d.code}.${t.code}`);
    const finished = t.total > 0 && t.done >= t.total;
    return (
      <button key={`${d.code}${t.code}`} type="button" className={`pa-pick${tag ? " next" : ""}`} aria-pressed={isSel(d, t)} disabled={has} onClick={() => { setPick({ domain: d, thread: t }); }} style={{ ["--c" as string]: d.accent }}>
        {tag ? <span className="tag">{tag}</span> : null}
        <span className="nm">{t.name}</span>
        <span className="mt">{has ? "Already has a challenge" : `${d.name} · ${finished ? `${ch.name} finished this, so the plan can start now` : `${t.done} of ${t.total} done`}`}</span>
        <span className="pa-dots" aria-hidden="true">{t.lessons.map((l, i) => <i key={i} className={l.done ? "on" : ""} />)}</span>
      </button>
    );
  };
  const trimmed = task.trim();
  const ok = !!pick && !!trimmed && amount !== null && amount > 0;
  const custom = !TASKS.includes(task);
  return (
    <div className="pa-fp" role="dialog" aria-modal="true" aria-label="A challenge with real money">
      <div className="pa-fp-in">
        <div className="pa-fp-top">
          <button type="button" className="pa-fp-back" onClick={onClose}>✕ Cancel</button>
          <h2 className="pa-h1" style={{ marginTop: 10, fontSize: 25 }}>A challenge with real money</h2>
          <p className="pa-muted" style={{ margin: "2px 0 0" }}>{ch.name} plans it at the end of a topic. You approve the plan and the payment, then see planned against spent.</p>
        </div>
        <div className="pa-fp-scroll">
          <div className="pa-eyebrow" style={{ margin: "16px 4px 0" }}>Topic</div>
          {!goals ? <div className="pa-card pa-muted" style={{ marginTop: 10 }}>Loading what {ch.name} is learning…</div> : (
            <>
              {first ? <div style={{ marginTop: 10 }}>{card(first.domain, first.thread, `Now for ${ch.name}`)}</div> : null}
              {!browse ? <button type="button" className="pa-browse" onClick={() => { setBrowse(true); }}><span>Another topic</span><span aria-hidden="true">›</span></button> : (
                <>
                  <div className="pa-dchips" role="group" aria-label="Subject">{goals.domains.map((d) => <button key={d.code} type="button" aria-pressed={d.code === browseDomain?.code} onClick={() => { setDomainCode(d.code); }}><i style={{ background: d.accent }} />{d.shortName}</button>)}</div>
                  <div className="pa-picklist">{browseDomain?.threads.filter((t) => !(first && first.domain.code === browseDomain.code && first.thread.code === t.code)).map((t) => card(browseDomain, t))}</div>
                </>
              )}
            </>
          )}

          <div className="pa-eyebrow" style={{ margin: "22px 4px 0" }}>The task</div>
          <div className="pa-tasks" role="group" aria-label="Task">{TASKS.map((t) => <button key={t} type="button" aria-pressed={task === t} onClick={() => { setTask(t); }}>{t}</button>)}</div>
          <div className="pa-field"><label htmlFor="ch-task">Or in your words</label><input id="ch-task" maxLength={60} value={custom ? task : ""} placeholder="e.g. Friday breakfast" onChange={(e) => { setTask(e.target.value); }} onFocus={() => { if (!custom) setTask(""); }} /></div>

          <div className="pa-eyebrow" style={{ margin: "22px 4px 0" }}>Amount</div>
          <p className="pa-muted" style={{ margin: "4px 4px 0" }}>For {ch.name}'s age we recommend around <Amt n={rec} />. Any amount works: it's the most the plan can cost.</p>
          <div className="pa-amounts pa-chamts" role="group" aria-label="Amount">
            {opts.map((v) => <button key={v} type="button" className={`pa-amt${v === rec ? " rec" : ""}`} aria-pressed={!other && amount === v} onClick={() => { setOther(false); setAmount(v); }}><Amt n={v} /></button>)}
            <button type="button" className="pa-amt" aria-pressed={other} onClick={() => { setOther(true); setAmount(null); }}>Other</button>
          </div>
          {other ? <OtherAmount onChange={setAmount} focus /> : null}

          <div className="pa-eyebrow" style={{ margin: "22px 4px 0" }}>The change</div>
          <button type="button" className="pa-choice" aria-pressed={rule === "keep"} onClick={() => { setRule("keep"); }}><div className="pa-grow"><b>Keep the change</b><small>What's left becomes {ch.name}'s reward money.</small></div><span className="pa-chip reward">Reward</span></button>
          <button type="button" className="pa-choice" aria-pressed={rule === "save"} disabled={jars.length === 0} onClick={() => { setRule("save"); }}><div className="pa-grow"><b>Save it into a jar</b><small>{jars.length ? `What's left goes into one of ${ch.name}'s jars. You pick the jar at the end.` : `${ch.name} has no jars yet.`}</small></div></button>
          <button type="button" className="pa-choice" aria-pressed={rule === "return"} onClick={() => { setRule("return"); }}><div className="pa-grow"><b>Give it back</b><small>{ch.name} hands what's left back to you.</small></div><span className="pa-chip task">Task money</span></button>
          <p className="pa-muted" style={{ margin: "14px 4px 0" }}>{ch.name} sees the goal now. Nothing moves until you approve the plan.</p>
        </div>
        <div className="pa-fp-foot">
          <button type="button" className="pa-btn block" disabled={!ok || ch.busy === "ch-on"} onClick={() => { if (ok) void ch.turnOn({ domain: pick.domain.code, thread: pick.thread.code, title: pick.thread.name, task: trimmed, amount, leftoverRule: rule }, onClose); }}>{ok ? <span>Turn on · <Amt n={amount} /></span> : "Choose a topic, a task and an amount"}</button>
        </div>
      </div>
    </div>
  );
}
