/**
 * The Challenge Library, the parent's side (approved prototype: suited-marketing
 * fintech/screens/challenge-library, steps 1, 2, 4, 5, 7 to 11 on Mum's phone).
 * Behind VITE_CHALLENGE_LIBRARY (./flag.ts): with it off nothing here renders and
 * no library call is made.
 *
 * No new navigation: the library opens over the app from the Give sheet or a card
 * on Today, the money story from Rewards, the seasonal choices from Settings.
 * Library challenges are ordinary challenge records (kind, libraryId), so most run
 * on the topic challenge cards in Challenges.tsx. This file adds only what those
 * cards don't do: the browse page and the assign sheet, a child's ask, the party
 * (the plan in parts, each payment one decision, the live tracker), a goal with
 * the parent's match, a decision where no money moves, the seasons and the story.
 * Calm chrome; the kind colours (topic green, life blue, seasonal orange, goal
 * yellow) only as small accents and on a challenge's own panel.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CapabilitiesView, LibraryAssign, LibraryCustom, LibraryEntry, LibraryKind, LibraryView, MoneyApi, LibraryStory, PartPayment, TopicChallenge } from "../../api";
import { aed, Amt, Dirham, Txt } from "../../dirham";
import { refer, type Refer } from "../../pronoun";
import { SimulatedNote } from "../../simulated";
import { wordsOf, type Challenges } from "../Challenges";
import { useChallengeCardsOn, useLibraryOn } from "./flag";
import { amountChoices, amountText, assignWords, BAND_INFO, bandOrder, compared, customChoices, customReady, dayWords, defaultPayMode, filterEntries, FESTIVAL_ROWS, gapBars, gapClass, gapHeadline, goalSplit, guestsOf, isFestival, isGoal, isParty, isoDaysOn, KIND_COLOUR, KIND_FILTERS, libraryOwns, MATCHES, matchWords, partyRows, partyTracker, simulated, stateChip } from "./helpers";
import { ICONS } from "./icons";
import "./library.css";

const FRANK = "/family/frank.webp";
const BIKE = "/money/art/bike.webp";
const JAR = "/money/art/jar-coins.webp";
const DONE_SHOWN_MS = 3 * 86_400_000;
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const errText = (e: unknown): string => cap(e instanceof Error && e.message ? e.message : "Something went wrong");
const when = (iso: string | undefined): string => {
  const at = Date.parse(iso ?? "");
  if (!Number.isFinite(at)) return "";
  const ms = Date.now() - at;
  if (ms < 120_000) return "now";
  const d = new Date(at), y = new Date();
  if (d.toDateString() === y.toDateString()) return "today";
  y.setDate(y.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return "yesterday";
  return ms < 6 * 86_400_000 ? DAYS[d.getDay()] ?? "" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};
const shortDate = (iso: string): string => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }); };

/* ───────────── state ───────────── */

type Page = { kind: "browse" } | { kind: "seasons"; back: boolean } | { kind: "story" };
type Sheet = { kind: "entry"; id: string; askId?: string } | { kind: "custom" };

export interface Library {
  /** The gate is on and the Money service has a library for this child. */
  available: boolean;
  api: MoneyApi; childId: string; name: string; colour: string; r: Refer; view: CapabilitiesView | null;
  lib: LibraryView | null; story: LibraryStory | null;
  /** Library records from the challenge list (fetched with ?library=1). */
  records: TopicChallenge[];
  page: Page | null; sheet: Sheet | null;
  busy: string | null;
  /** What needs the parent here: asks, a party plan, a party payment, a goal match. */
  count: number;
  open: (p: Page) => void; close: () => void;
  openEntry: (id: string, askId?: string) => void; openCustom: () => void; closeSheet: () => void;
  /** Run one step; returns the error words, or null when it worked. */
  run: (key: string, fn: () => Promise<unknown>, ok?: string | ((r: unknown) => string | undefined), wait?: boolean) => Promise<string | null>;
  reloadLib: () => void;
}

/** Everything library-shaped for one child. Calls nothing while the gate is off. */
export function useLibrary({ api, childId, name, colour, view, ch, say, reload }: { api: MoneyApi; childId: string; name: string; colour: string; view: CapabilitiesView | null; ch: Challenges; say: (m: string) => void; reload: () => Promise<void> }): Library {
  const on = useLibraryOn();
  const [lib, setLib] = useState<LibraryView | null>(null);
  const [story, setStory] = useState<LibraryStory | null>(null);
  const [page, setPage] = useState<Page | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const sayRef = useRef(say); sayRef.current = say;
  const reloadRef = useRef(reload); reloadRef.current = reload;

  const records = useMemo(() => (on ? (ch.data?.challenges ?? []).filter((c) => !!c.libraryId) : []), [on, ch.data]);
  // The library is read again whenever a library record moves (the entries' states follow the records).
  const sig = records.map((c) => `${c.id}:${c.status}`).join(",");

  useEffect(() => { setLib(null); setStory(null); setPage(null); setSheet(null); }, [childId]);
  useEffect(() => {
    if (!on || !childId) return;
    let live = true;
    api.library(childId).then((v) => { if (live) setLib(v); }, () => { if (live) setLib(null); });
    return () => { live = false; };
  }, [on, api, childId, sig, tick]);
  useEffect(() => {
    if (!on || !childId || page?.kind !== "story") return;
    let live = true;
    api.libraryStory(childId).then((s) => { if (live) setStory(s); }, () => { if (live) setStory(null); });
    return () => { live = false; };
  }, [on, api, childId, page, sig]);

  const run = useCallback(async (key: string, fn: () => Promise<unknown>, ok?: string | ((r: unknown) => string | undefined), wait = true): Promise<string | null> => {
    setBusy(key);
    try {
      const r = await fn();
      const m = typeof ok === "function" ? ok(r) : ok;
      if (m) sayRef.current(m);
      setTick((n) => n + 1);
      // A card stays busy until Today has reloaded (no second tap); a sheet shows its result straight away.
      if (wait) await reloadRef.current(); else void reloadRef.current();
      return null;
    } catch (e) {
      return errText(e);
    } finally { setBusy(null); }
  }, []);

  const asks = records.filter((c) => c.status === "asked");
  const plans = records.filter((c) => isParty(c) && c.status === "planned");
  const parts = records.filter((c) => isParty(c)).flatMap((c) => (c.parts ?? []).filter((p) => p.status === "asked"));
  const matches = records.filter((c) => isGoal(c) && (c.goalProgress?.matchDue ?? 0) > 0);
  const count = on ? asks.length + plans.length + parts.length + matches.length : 0;

  return {
    available: on && !!lib?.band,
    api, childId, name, colour, r: refer(name, view?.pronoun), view, lib, story, records, page, sheet, busy, count,
    open: (p) => { setPage(p); setTick((n) => n + 1); },
    close: () => { setPage(null); },
    openEntry: (id, askId) => { setSheet({ kind: "entry", id, ...(askId ? { askId } : {}) }); },
    openCustom: () => { setSheet({ kind: "custom" }); },
    closeSheet: () => { setSheet(null); },
    run,
    reloadLib: () => { setTick((n) => n + 1); },
  };
}

/* ───────────── small pieces ───────────── */

export function Icon({ id, size = 28 }: { id: string; size?: number }) {
  return <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[id] ?? ICONS["star"] ?? "" }} />;
}
const Eye = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>;
const Lock = ({ s = 14 }: { s?: number }) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>;
const Tick = ({ c = "#fff", s = 12, w = 4 }: { c?: string; s?: number; w?: number }) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;
const Back = () => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg>;
const Chev = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>;

function Seen({ name, child, at, end }: { name: string; child: boolean; at?: string; end?: React.ReactNode }) {
  const w = when(at);
  return <div className="pa-meta">{child ? <Eye /> : <Lock />}{child ? `${name} sees this` : "Only you"}{w ? ` · ${w}` : ""}{end ? <span className="end">{end}</span> : null}</div>;
}
const Av = ({ lib }: { lib: Library }) => <span className="pa-av sm" style={{ background: lib.colour }}>{lib.name.slice(0, 1).toUpperCase()}</span>;
const Range = ({ r }: { r: [number, number] }) => <><Amt n={r[0]} /> to <Amt n={r[1]} /></>;

/** Any amount, digits only. */
function AmountBox({ label, onChange, focus = false }: { label: string; onChange: (n: number | null) => void; focus?: boolean }) {
  const [text, setText] = useState("");
  return (
    <label className="lb-field lb-input"><span>{label}</span><span className="cin"><Dirham />
      <input autoFocus={focus} inputMode="decimal" maxLength={8} placeholder="e.g. 120" value={text} onChange={(e) => { const t = amountText(e.target.value); setText(t.text); onChange(t.value); }} aria-label={`${label} in dirhams`} /></span></label>
  );
}

function SheetFrame({ onClose, label, children }: { onClose: () => void; label: string; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent): void => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k); return () => { window.removeEventListener("keydown", k); };
  }, [onClose]);
  return <><div className="pa-scrim lb-scrim" onClick={onClose} /><div className="pa-sheet lb-sheet" role="dialog" aria-modal="true" aria-label={label}><div className="grab" />{children}</div></>;
}

const SAFE_TICKS = ["You approve every payment", "Nothing secret: you both see every step", "Shops and people you know"];
function Rules({ lines, fixed = false }: { lines: string[]; fixed?: boolean }) {
  return <div className="lb-rules">{lines.map((r) => <div key={r} className="rl"><i><Tick /></i><span>{r}</span>{fixed ? <em><Lock s={11} /> fixed</em> : null}</div>)}</div>;
}

/* ───────────── Today: what needs the parent ───────────── */

/** For Today's "Your call": a child's ask, a party plan, a party payment, a goal match. One decision per card. */
export function LibraryCalls({ lib }: { lib: Library }) {
  const on = useLibraryOn();
  const cards = useChallengeCardsOn();
  if (!on || !cards) return null;
  const rs = lib.records;
  return (
    <>
      {rs.filter((c) => c.status === "asked").map((c) => <AskCard key={c.id} lib={lib} c={c} />)}
      {rs.filter((c) => isParty(c) && c.status === "planned").map((c) => <PartyPlanCard key={c.id} lib={lib} c={c} />)}
      {rs.filter((c) => isParty(c)).flatMap((c) => (c.parts ?? []).filter((p) => p.status === "asked").map((p) => <PartDecisionCard key={`${c.id}-${p.id}`} lib={lib} c={c} p={p} />))}
      {rs.filter((c) => isGoal(c) && (c.goalProgress?.matchDue ?? 0) > 0).map((c) => <GoalCard key={c.id} lib={lib} c={c} />)}
    </>
  );
}

/** For Today below the calls: a party under way, a goal, a decision. The other library challenges run on the topic challenge cards. */
export function LibraryFeed({ lib }: { lib: Library }) {
  const on = useLibraryOn();
  const cards = useChallengeCardsOn();
  if (!on || !cards) return null;
  const recent = (c: TopicChallenge): boolean => c.status !== "closed" || Date.now() - Date.parse(c.closedAt ?? "") < DONE_SHOWN_MS;
  const shown = lib.records.filter((c) => libraryOwns(c) && c.status !== "asked" && c.status !== "cancelled" && recent(c) && !(isParty(c) && c.status === "planned") && !(isGoal(c) && (c.goalProgress?.matchDue ?? 0) > 0));
  return <>{shown.map((c) => (isGoal(c) ? <GoalCard key={c.id} lib={lib} c={c} /> : isParty(c) ? <PartyTrackerCard key={c.id} lib={lib} c={c} /> : <DecisionCard key={c.id} lib={lib} c={c} />))}</>;
}

/** The way in from Today, held back while a library challenge is running or anything waits for the parent. */
export function LibraryEntryCard({ lib, quiet }: { lib: Library; quiet: boolean }) {
  const on = useLibraryOn();
  if (!on || !lib.available || !lib.lib || quiet) return null;
  if (lib.records.some((c) => c.status !== "closed" && c.status !== "cancelled")) return null;
  const band = lib.lib.band ? BAND_INFO[lib.lib.band] : null;
  return (
    <article className="pa-post lb-entry">
      <Seen name={lib.name} child={false} />
      <div className="pa-say">Pick a <em>real-money</em> challenge <em>for</em> {lib.name}</div>
      <div className="pa-status">{lib.lib.entries.length} challenges{band ? `, sized for ${band.label.replace("Grades", "grades")}` : ""}. {lib.lib.counts.ready} ready now. You approve every payment.</div>
      <div className="pa-acts"><button type="button" className="pa-btn grow" onClick={() => { lib.open({ kind: "browse" }); }}>Open the library</button></div>
    </article>
  );
}

function AskCard({ lib, c }: { lib: Library; c: TopicChallenge }) {
  const [err, setErr] = useState<string | null>(null);
  const e = lib.lib?.entries.find((x) => x.id === c.libraryId);
  const goal = isGoal(c);
  const key = `lb-ask-${c.id}`;
  return (
    <article className="pa-post" id={`ch-${c.id}`}>
      <Seen name={lib.name} child at={c.asked?.at ?? c.offeredAt} />
      <div className="pa-say"><Av lib={lib} />{lib.name} <em>asked for</em> {c.topic.title}</div>
      {c.asked?.note ? <div className="lb-quote">“{c.asked.note}”</div> : null}
      {e ? (
        <div className="lb-askrow"><span className="ic" style={{ background: KIND_COLOUR[e.kind].bg }}><Icon id={e.icon} size={26} /></span>
          <span className="pa-grow"><b>{lib.lib?.kinds[e.kind].label ?? e.kind} · {e.levelLabel}</b><small>{e.recommended ? <>Recommended <Range r={e.recommended} /></> : "No money moves"}</small></span></div>
      ) : null}
      <div className="pa-acts">
        <button type="button" className="pa-btn grow" disabled={lib.busy === key || !c.libraryId} onClick={() => { if (c.libraryId) lib.openEntry(c.libraryId, c.id); }}>Yes</button>
        {goal ? null : <button type="button" className="pa-btn ghost" disabled={lib.busy === key} onClick={() => { void lib.run(key, () => lib.api.notNowAsk(lib.childId, c.id), `Not now. ${lib.name} can still try it as practice, with pretend money`).then(setErr); }}>Not now</button>}
      </div>
      <button type="button" className="pa-link quiet lb-hit" disabled={lib.busy === key} onClick={() => { void lib.run(key, () => lib.api.cancelChallenge(lib.childId, c.id, "no"), `Told ${lib.name} no to this one`).then(setErr); }}>No</button>
      {err ? <div className="pa-err"><Txt s={err} /></div> : null}
      <div className="pa-fine">Yes opens it with an amount you choose.{goal ? "" : ` Not now: ${lib.name} practises it with pretend money.`}</div>
    </article>
  );
}

/* ───────────── the party ───────────── */

function PartyPanel({ lib, c }: { lib: Library; c: TopicChallenge }) {
  const plan = c.plan;
  if (!plan) return null;
  const rows = partyRows(plan.lines, lib.lib?.partyParts ?? []);
  const guests = guestsOf(plan.lines);
  const cmp = compared(plan.lines);
  return (
    <div className="pa-chpanel lb-party">
      <div className="pa-lst">
        {guests ? <div className="pa-lr"><span>Guests</span><b className="lb-plain">{guests} friends</b></div> : null}
        {rows.map((r, i) => <div key={i} className="pa-lr"><span>{r.label}</span><b><Amt n={r.amount} /></b></div>)}
        <div className="pa-lr tot"><span>{lib.name}'s plan{c.assigned?.occasion ? ` · ${c.assigned.occasion}` : ""}</span><b><Amt n={plan.total} /></b></div>
      </div>
      {cmp.length ? <div className="lb-cmp">{cap(lib.r.they)} compared: {cmp.map((x, i) => <span key={i}>{i ? " · " : ""}{x.other} <Amt n={x.otherCost} /> or {x.chose} <Amt n={x.choseCost} /></span>)}</div> : null}
    </div>
  );
}

function PartyPlanCard({ lib, c }: { lib: Library; c: TopicChallenge }) {
  const [back, setBack] = useState(false);
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const w = wordsOf(c);
  const key = `lb-party-${c.id}`;
  if (!c.plan) return null;
  return (
    <article className="pa-post" id={`ch-${c.id}`}>
      <Seen name={lib.name} child={false} at={c.plan.at} />
      <div className="pa-say"><Av lib={lib} />{lib.name} <em>planned</em> {w.the}: <Amt n={c.plan.total} /> <em>of</em> <Amt n={c.amount} /></div>
      <PartyPanel lib={lib} c={c} />
      <div className="lb-field" style={{ marginTop: 12 }}><span>Each payment</span><b>Asks you first</b></div>
      <div className="pa-acts"><button type="button" className="pa-btn grow" disabled={lib.busy === key} onClick={() => { void lib.run(key, () => lib.api.approveChallenge(lib.childId, c.id, "parts"), `Plan approved. You'll approve each payment as ${lib.r.they} books and buys`).then(setErr); }}>Approve the plan</button></div>
      {back ? (
        <div className="pa-sendback">
          <div className="pa-field" style={{ marginTop: 0 }}><label htmlFor={`lsb-${c.id}`}>A note for {lib.name}</label><input id={`lsb-${c.id}`} maxLength={140} value={note} onChange={(e) => { setNote(e.target.value); }} placeholder="Could the cake be home-made?" /></div>
          <div className="pa-acts"><button type="button" className="pa-btn small grow" disabled={lib.busy === key} onClick={() => { void lib.run(key, () => lib.api.sendBackChallenge(lib.childId, c.id, note.trim() || undefined), `Sent back to ${lib.name}`).then(setErr); }}>Send it back</button><button type="button" className="pa-btn ghost small" onClick={() => { setBack(false); }}>Keep it</button></div>
        </div>
      ) : <button type="button" className="pa-link quiet lb-hit" onClick={() => { setBack(true); }}>Send it back</button>}
      {err ? <div className="pa-err"><Txt s={err} /></div> : null}
    </article>
  );
}

function SpendTracker({ c }: { c: TopicChallenge }) {
  const t = partyTracker(c);
  const max = Math.max(t.budget, t.plan, t.approved, 1);
  return (
    <div className="lb-track" aria-label={`Approved ${aed(t.approved)} of a ${aed(t.plan)} plan, budget ${aed(t.budget)}`}>
      <div className="lb-track-h"><b><Amt n={t.approved} /></b><span>approved of the <Amt n={t.plan} /> plan · budget <Amt n={t.budget} /></span></div>
      <div className="lb-bar"><i className="plan" style={{ width: `${(t.plan / max) * 100}%` }} /><i className="got" style={{ width: `${(t.approved / max) * 100}%` }} /></div>
    </div>
  );
}

const partName = (lib: Library, id: string): string => (lib.lib?.partyParts.find((p) => p.id === id)?.name ?? id).toLowerCase();

function PartDecisionCard({ lib, c, p }: { lib: Library; c: TopicChallenge; p: PartPayment }) {
  const [err, setErr] = useState<string | null>(null);
  const key = `lb-part-${c.id}-${p.id}`;
  const till = defaultPayMode(lib.lib?.grade) === "till";
  const said = (mode: "send" | "till") => (r: unknown): string => {
    const got = (r as { challenge?: TopicChallenge }).challenge?.parts?.find((x) => x.id === p.id);
    if (mode === "till") return `You'll pay at the till for the ${partName(lib, p.part)}`;
    return got?.payment?.status === "due" ? `Copy the details and send ${aed(p.amount)} from your bank` : `${aed(p.amount)} on its way to ${lib.name} for the ${partName(lib, p.part)}`;
  };
  const send = <button type="button" className={`pa-btn ${till ? "ghost" : "grow"}`} disabled={lib.busy === key} onClick={() => { void lib.run(key, () => lib.api.decidePart(lib.childId, c.id, p.id, true, "send"), said("send")).then(setErr); }}>{till ? `Send to ${lib.r.their} account` : <span>Send <Amt n={p.amount} /> to {lib.name}</span>}</button>;
  const atTill = <button type="button" className={`pa-btn ${till ? "grow" : "ghost"}`} disabled={lib.busy === key} onClick={() => { void lib.run(key, () => lib.api.decidePart(lib.childId, c.id, p.id, true, "till"), said("till")).then(setErr); }}>At the till</button>;
  return (
    <article className="pa-post" id={`ch-${c.id}-${p.id}`}>
      <Seen name={lib.name} child={false} at={p.askedAt} />
      <div className="pa-say"><Av lib={lib} />{lib.name} <em>asks to pay</em> <Amt n={p.amount} /> <em>for the</em> {partName(lib, p.part)}<em>:</em> {p.item}</div>
      {p.note ? <div className="lb-quote">“{p.note}”</div> : null}
      <SpendTracker c={c} />
      <div className="pa-acts">{till ? <>{atTill}{send}</> : <>{send}{atTill}</>}</div>
      <button type="button" className="pa-link quiet lb-hit" disabled={lib.busy === key} onClick={() => { void lib.run(key, () => lib.api.decidePart(lib.childId, c.id, p.id, false), `Not this one. ${lib.name} can find another way`).then(setErr); }}>Not this one</button>
      {err ? <div className="pa-err"><Txt s={err} /></div> : null}
    </article>
  );
}

function PartyTrackerCard({ lib, c }: { lib: Library; c: TopicChallenge }) {
  const w = wordsOf(c);
  const decided = (c.parts ?? []).filter((p) => p.status !== "asked");
  const sim = simulated(lib.view?.payments, (c.parts ?? []).map((p) => p.payment));
  if (c.status === "on" || !c.plan) {
    return (
      <article className="pa-post" id={`ch-${c.id}`}>
        <Seen name={lib.name} child at={c.updatedAt} />
        <div className="pa-say"><Av lib={lib} />{lib.name} <em>is planning</em> {w.the} <em>with the</em> <Amt n={c.amount} /> <em>you set</em></div>
        <div className="pa-status">{c.sentBack ? <><b>You sent the plan back.</b> {lib.name} is changing it{c.sentBack.note ? <>: “{c.sentBack.note}”</> : "."}</> : "You'll see the whole plan before anything is booked."}</div>
      </article>
    );
  }
  return (
    <article className="pa-post" id={`ch-${c.id}`}>
      <Seen name={lib.name} child at={c.updatedAt} end={<span className="pa-chip ok">Approved</span>} />
      <div className="pa-say"><Av lib={lib} />{lib.name}'s <em>{w.core}</em> <em>·</em> <Amt n={c.plan.total} /> <em>plan</em></div>
      <SpendTracker c={c} />
      {decided.length ? (
        <div className="lb-parts">{decided.map((p) => (
          <div key={p.id} className="pa-lr"><span>{cap(partName(lib, p.part))}: {p.item}</span>
            <span className="lb-pr">{p.status === "declined" ? <span className="pa-chip off">Not this one</span> : <span className="pa-chip task">{p.decided?.payMode === "till" ? "At the till" : p.payment?.status === "due" ? "You send it" : p.payment?.status === "failed" ? "Didn't go through" : "Sent"}</span>}<b><Amt n={p.amount} /></b></span></div>
        ))}</div>
      ) : null}
      <div className="pa-status"><b>Plan approved.</b> You'll approve each payment as {lib.r.they} books and buys.</div>
      {sim ? <div style={{ marginTop: 10 }}><SimulatedNote /></div> : null}
    </article>
  );
}

/* ───────────── a goal ───────────── */

function GoalCard({ lib, c }: { lib: Library; c: TopicChallenge }) {
  const [err, setErr] = useState<string | null>(null);
  const g = c.goal;
  const gp = c.goalProgress;
  const target = g?.target ?? c.amount;
  const match = g?.match ?? 0;
  const split = goalSplit(target, match);
  const e = lib.lib?.entries.find((x) => x.id === c.libraryId);
  const saving = c.status === "saving";
  const closed = c.status === "closed";
  const key = `lb-goal-${c.id}`;
  const done = gp ? Math.min(100, Math.round((gp.total / Math.max(1, gp.target)) * 100)) : 0;
  const sim = simulated(lib.view?.payments, g?.matchPayments ?? []);
  const what = c.libraryId === "parent-goal" || c.libraryId === "my-goal" ? null : wordsOf(c).core;
  return (
    <article className="pa-post" id={`ch-${c.id}`}>
      <Seen name={lib.name} child at={c.updatedAt} end={<span className={`pa-chip ${closed || saving ? "ok" : "wait"}`}>{closed ? "Done" : saving ? (lib.r.they === "they" ? "They're in" : `${cap(lib.r.they)}'s in`) : `Waiting for ${lib.name}`}</span>} />
      <div className="pa-say"><Av lib={lib} /><em>Save</em> <Amt n={target} />{what ? <> <em>for</em> {what}</> : null}{g?.by ? <> <em>by</em> {dayWords(g.by)}</> : null}</div>
      <div className="pa-chpanel lb-goal">
        <img className="art" src={e?.icon === "bike" ? BIKE : JAR} alt="" />
        <div className="nums"><small>{lib.r.they === "they" ? "THEY SAVE" : `${lib.r.they.toUpperCase()} SAVES`}</small><b className="din"><Amt n={split.theirs} /></b>{match ? <><small>YOU ADD</small><b className="din sm"><Amt n={split.yours} /></b></> : null}</div>
        {saving && gp ? <div className="lb-gbar" aria-label={`${done}% of the goal`}><i style={{ width: `${done}%` }} /></div>
          : <div className="lb-split"><i style={{ width: `${(split.theirs / Math.max(1, target)) * 100}%`, background: "#fff" }} /><i style={{ width: `${(split.yours / Math.max(1, target)) * 100}%`, background: "#111A14" }} /></div>}
      </div>
      <div className="pa-status">{closed ? <><b>Goal closed.</b> {gp ? <>{cap(lib.r.they)} saved <Amt n={gp.saved} /> and you added <Amt n={gp.matchPaid} />.</> : null}</>
        : saving && gp ? <><b>{gp.total >= gp.target ? "Reached!" : `${done}% there.`}</b> {match ? <>Your match ({matchWords(match).toLowerCase()}) follows what {lib.r.they} saves: <Amt n={gp.matchPaid} /> so far on {lib.r.their} <Amt n={gp.saved} />.</> : <>{cap(lib.r.they)} has saved <Amt n={gp.saved} /> of <Amt n={gp.target} />.</>}</>
        : <><b>Set.</b> {lib.name} says “I'm in” and picks the jar it saves in.{match ? ` Your match is ${matchWords(match).toLowerCase()}.` : ""}</>}</div>
      {saving && gp && gp.matchDue > 0 ? <div className="pa-acts"><button type="button" className="pa-btn grow" disabled={lib.busy === key} onClick={() => { void lib.run(key, () => lib.api.sendMatch(lib.childId, c.id), `Match of ${aed(gp.matchDue)} on its way to ${lib.name}`).then(setErr); }}><span>Send match · <Amt n={gp.matchDue} /></span></button></div> : null}
      {saving ? <button type="button" className="pa-link quiet lb-hit" disabled={lib.busy === key} onClick={() => { void lib.run(key, () => lib.api.closeChallenge(lib.childId, c.id), "Goal closed").then(setErr); }}>{gp && gp.total >= gp.target ? "Close the goal" : "Stop the goal"}</button> : null}
      {sim ? <div style={{ marginTop: 10 }}><SimulatedNote /></div> : null}
      {err ? <div className="pa-err"><Txt s={err} /></div> : null}
    </article>
  );
}

/* ───────────── a decision: no money moves ───────────── */

function DecisionCard({ lib, c }: { lib: Library; c: TopicChallenge }) {
  const w = wordsOf(c);
  const closed = c.status === "closed";
  const lines = c.plan?.lines ?? [];
  const k = c.kind ?? "life";
  return (
    <article className="pa-post" id={`ch-${c.id}`}>
      <Seen name={lib.name} child at={c.updatedAt} end={<span className={`pa-chip ${closed ? "ok" : "off"}`}>{closed ? "Decided" : "No money moves"}</span>} />
      <div className="pa-say"><Av lib={lib} />{lib.name} <em>{closed ? "decided" : c.status === "on" ? "is deciding" : "planned"}</em> {w.the}</div>
      {lines.length ? (
        <div className="pa-chpanel" style={{ background: KIND_COLOUR[k].panel }}><div className="pa-lst">
          {lines.map((l, i) => <div key={i} className="pa-lr"><span>{l.item}</span><b><Amt n={Math.round(l.price * l.qty * 100) / 100} /></b></div>)}
          <div className="pa-lr tot"><span>Pretend budget</span><b><Amt n={c.amount} /></b></div>
        </div></div>
      ) : null}
      <div className="pa-status">{closed ? <><b>Done.</b> No money moved. It goes into {lib.r.their} money story.</>
        : c.status === "on" ? <><b>No money moves.</b> {lib.name} plans it with a pretend <Amt n={c.amount} />.</>
        : c.status === "planned" ? <><b>{lib.name} is settling it.</b> Nothing to approve.</>
        : <><b>{lib.name} is telling you how it went.</b></>}</div>
    </article>
  );
}

/* ───────────── the library page, the seasons, the story ───────────── */

/** The library over the app, its sheets, and the story. Rendered once, at the top of the app. */
export function LibraryLayer({ lib }: { lib: Library }) {
  const on = useLibraryOn();
  if (!on) return null;
  const p = lib.page;
  return (
    <>
      {p ? (
        <div className="pa-fp lb" role="dialog" aria-modal="true" aria-label={p.kind === "story" ? `${lib.name}'s money story` : p.kind === "seasons" ? "Seasonal challenges" : "Challenge library"}>
          <div className="pa-fp-in">
            {p.kind === "browse" ? <Browse lib={lib} /> : p.kind === "seasons" ? <Seasons lib={lib} back={p.back} /> : <Story lib={lib} />}
          </div>
        </div>
      ) : null}
      {lib.sheet?.kind === "entry" ? <EntrySheet key={`${lib.sheet.id}-${lib.sheet.askId ?? ""}`} lib={lib} id={lib.sheet.id} askId={lib.sheet.askId} /> : null}
      {lib.sheet?.kind === "custom" ? <CustomSheet lib={lib} /> : null}
    </>
  );
}

function Top({ title, sub, onBack }: { title: string; sub: string; onBack: () => void }) {
  return (
    <div className="lb-top">
      <button type="button" className="lb-back" aria-label="Back" onClick={onBack}><Back /></button>
      <div className="pa-grow"><h2>{title}</h2><small>{sub}</small></div>
    </div>
  );
}

function Browse({ lib }: { lib: Library }) {
  const v = lib.lib;
  const [kind, setKind] = useState<LibraryKind | "all">("all");
  const [band, setBand] = useState(v?.band ?? null);
  useEffect(() => { if (!band && v?.band) setBand(v.band); }, [v, band]);
  useEffect(() => {
    const k = (e: KeyboardEvent): void => { if (e.key === "Escape" && !lib.sheet) lib.close(); };
    window.addEventListener("keydown", k); return () => { window.removeEventListener("keydown", k); };
  }, [lib]);
  const list = v ? filterEntries(v.entries, kind, band) : [];
  const party = v?.entries.find((e) => e.flagship);
  const showFlag = !!party && (kind === "all" || kind === "life") && (!band || party.bands.includes(band));
  const info = band ? BAND_INFO[band] : null;
  return (
    <>
      <Top title="Challenge library" sub={`${v?.entries.length ?? 47} real-money challenges · you approve every payment`} onBack={lib.close} />
      <div className="pa-fp-scroll lb-scroll">
        {!v ? <div className="pa-card pa-muted">Loading the library…</div> : (
          <>
            <div className="lb-seg" role="group" aria-label="Kind">{KIND_FILTERS.map((f) => (
              <button key={f.k} type="button" className="lb-fchip" aria-pressed={kind === f.k} onClick={() => { setKind(f.k); }}>{f.k !== "all" ? <i style={{ background: KIND_COLOUR[f.k].dot }} /> : null}{f.t} <small>{filterEntries(v.entries, f.k, band).length}</small></button>
            ))}</div>
            <div className="lb-seg" role="group" aria-label="Grade">{bandOrder(v.band).map((b) => (
              <button key={b} type="button" className="lb-fchip" aria-pressed={band === b} onClick={() => { setBand(b); }}>{BAND_INFO[b].label}{b === v.band ? ` · ${lib.name}` : ""}</button>
            ))}</div>
            {showFlag ? (
              <button type="button" className="lb-flag" onClick={() => { lib.openEntry(party.id); }}>
                <span className="big"><Icon id={party.icon} size={112} /></span>
                <span className="fk">Flagship · {v.kinds[party.kind].label.toLowerCase()} challenge</span>
                <b>{party.title}</b>
                <p>{band === "g67" ? `${lib.name} runs the whole budget you set.` : band === "g45" ? "They plan it, you pay." : "They pick between options with you."}</p>
                <span className="go">See it</span>
              </button>
            ) : null}
            {info ? <div className="lb-count">{list.length} for {info.label.replace("Grades", "grades")} · {info.how.toLowerCase()}</div> : null}
            <div className="lb-grid">{list.map((e) => <Card key={e.id} lib={lib} e={e} />)}</div>
            {list.length === 0 ? <div className="pa-card pa-muted">Nothing of this kind for these grades.</div> : null}
            <button type="button" className="pa-btn ghost block" onClick={lib.openCustom}>Write your own challenge</button>
            <button type="button" className="lb-row" onClick={() => { lib.open({ kind: "seasons", back: true }); }}>
              <span className="ic" style={{ background: KIND_COLOUR.seasonal.bg }}><Icon id="calendar" size={24} /></span>
              <span className="pa-grow"><b>Seasonal challenges</b><small>Choose which ones {lib.name} sees</small></span><Chev />
            </button>
          </>
        )}
      </div>
    </>
  );
}

function Card({ lib, e }: { lib: Library; e: LibraryEntry }) {
  const st = stateChip(e, lib.name);
  // The service sizes amounts for this child's band only; another band's entry reads "You choose the amount".
  const guide = e.recommended;
  return (
    <button type="button" className="lb-card" onClick={() => { lib.openEntry(e.id); }}>
      <span className="ic" style={{ background: KIND_COLOUR[e.kind].bg }}><Icon id={e.icon} /></span>
      <span className="lv">{e.ladder === "seasons" ? "By grade" : `Lv ${e.level}`}</span>
      <b>{e.title}</b>
      <span className={`lb-stp ${st.k}`}>{st.k === "done" ? <Tick c="#2F6B00" s={10} /> : st.k === "locked" ? <Lock s={10} /> : null}{st.t}</span>
      {e.state === "locked" && e.why ? <span className="why">{e.why}</span> : null}
      <span className="lm">{e.decision ? "No money moves" : guide ? <Range r={guide} /> : "You choose the amount"}{e.optional ? " · optional" : ""}</span>
    </button>
  );
}

function Seasons({ lib, back }: { lib: Library; back: boolean }) {
  const v = lib.lib;
  const [err, setErr] = useState<string | null>(null);
  const school = v ? v.entries.filter((e) => e.kind === "seasonal" && e.fits && !isFestival(e.id)) : [];
  const hidden = new Set(v?.hidden ?? []);
  const setSchool = (id: string, on: boolean): void => {
    const next = on ? [...hidden].filter((h) => h !== id) : [...hidden, id];
    void lib.run(`lb-season-${id}`, () => lib.api.librarySettings(lib.childId, { hidden: next }), on ? "Turned on" : `Turned off. ${lib.name} won't see it`).then(setErr);
  };
  const setFestival = (id: string, on: boolean, label: string): void => {
    void lib.run(`lb-fest-${id}`, () => lib.api.librarySettings(lib.childId, { festivals: { [id]: on } }), on ? `${label} is on for ${lib.name}` : `${label} is off`).then(setErr);
  };
  return (
    <>
      <Top title="Seasonal challenges" sub={`Optional · ${lib.name} sees only what you turn on`} onBack={() => { if (back) lib.open({ kind: "browse" }); else lib.close(); }} />
      <div className="pa-fp-scroll lb-scroll narrow">
        {!v ? <div className="pa-card pa-muted">Loading…</div> : (
          <>
            {school.length ? <div className="lb-grp">On for every family</div> : null}
            {school.length ? <div className="pa-card lb-rows">{school.map((e) => {
              const on = !hidden.has(e.id);
              return (
                <div key={e.id} className="lb-srow"><span className="ic" style={{ background: KIND_COLOUR.seasonal.bg }}><Icon id={e.icon} size={26} /></span>
                  <div className="t"><b>{e.title}</b><small>{e.season ?? "Through the year"}</small></div>
                  <button type="button" className="pa-switch" role="switch" aria-checked={on} aria-label={e.title} disabled={lib.busy === `lb-season-${e.id}`} onClick={() => { setSchool(e.id, !on); }} /></div>
              );
            })}</div> : null}
            <div className="lb-grp">Festivals and faith · your choice</div>
            <div className="pa-card lb-rows">{v.festivals.map((f) => (
              <div key={f.id} className="lb-srow"><span className="ic" style={{ background: KIND_COLOUR.seasonal.bg }}><Icon id={FESTIVAL_ROWS[f.id]?.icon ?? "star"} size={26} /></span>
                <div className="t"><b>{f.label}</b><small>{FESTIVAL_ROWS[f.id]?.sub ?? ""}</small></div>
                <button type="button" className="pa-switch" role="switch" aria-checked={f.on} aria-label={f.label} disabled={lib.busy === `lb-fest-${f.id}`} onClick={() => { setFestival(f.id, !f.on, f.label); }} /></div>
            ))}</div>
            {err ? <div className="pa-err"><Txt s={err} /></div> : null}
            <p className="pa-small" style={{ margin: "4px 4px 0" }}>Festivals stay off until you turn them on. You can still assign any one yourself from the library.</p>
          </>
        )}
      </div>
    </>
  );
}

function Story({ lib }: { lib: Library }) {
  const s = lib.story;
  const [tip, setTip] = useState<number | null>(null);
  const bars = useMemo(() => (s ? gapBars(s.timeline) : []), [s]);
  const head = s ? gapHeadline(s, lib.r.their) : null;
  const W = 296, H = 132, bw = bars.length > 8 ? 20 : 28, base = H - 18;
  const gap = bars.length > 1 ? (W - bars.length * bw) / (bars.length - 1) : 0;
  const top = Math.max(25, ...bars.map((b) => b.gap));
  const t = tip !== null ? bars[tip] : undefined;
  return (
    <>
      <Top title={`${lib.name}'s money story so far`} sub={s ? `${s.tiles.done} ${s.tiles.done === 1 ? "challenge" : "challenges"} done` : "Loading…"} onBack={lib.close} />
      <div className="pa-fp-scroll lb-scroll narrow">
        {!s ? <div className="pa-card pa-muted">Loading {lib.r.their} story…</div> : (
          <>
            <div><span className="lb-feeds"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true"><path d="M6 3h8l4 4v14H6z" /><path d="M9 12h6M9 16h6" /></svg>Feeds the Monthly Report</span></div>
            {s.tiles.done === 0 ? <div className="pa-card pa-muted">No challenges finished yet. Each one {lib.name} finishes adds to this story: how close {lib.r.they} plans, what {lib.r.they} saves and gives.</div> : null}
            {bars.length ? (
              <article className="pa-post">
                <div className="pa-meta">How close {lib.r.they} plans · lower is better</div>
                {head ? <div className="lb-insh">{head}</div> : null}
                <div className="pa-chpanel lb-chart">
                  <svg viewBox={`0 -6 ${W} ${H + 6}`} role="img" aria-label={`Plan gap per challenge: ${bars.map((b) => `${b.title} ${b.gap}%`).join(", ")}`}>
                    {bars.map((b, i) => {
                      const bh = Math.max(4, (b.gap / top) * (base - 16)), x = bars.length === 1 ? (W - bw) / 2 : i * (bw + gap), last = i === bars.length - 1;
                      return (
                        <g key={b.id} onMouseEnter={() => { setTip(i); }} onMouseLeave={() => { setTip(null); }} onClick={() => { setTip(tip === i ? null : i); }} style={{ cursor: "pointer" }}>
                          <rect x={x - gap / 2} y={0} width={bw + gap} height={H} fill="transparent" />
                          <rect x={x} y={base - bh} width={bw} height={bh} rx={4} fill={last ? "#111A14" : "rgba(255,255,255,.75)"} />
                          {i === 0 || last ? <text x={x + bw / 2} y={base - bh - 6} textAnchor="middle" fontFamily="DIN Round" fontWeight="700" fontSize="13" fill="#0F2A12">{b.gap}%</text> : null}
                          <text x={x + bw / 2} y={H - 2} textAnchor="middle" fontFamily="Manrope" fontWeight="800" fontSize="10" fill="#0F2A12" opacity=".75">{shortDate(b.at).split(" ")[1] ?? ""}</text>
                        </g>
                      );
                    })}
                  </svg>
                  {t ? <div className="lb-tip" style={{ left: `${Math.min(Math.max(((tip ?? 0) * (bw + gap) + bw / 2) / W * 100, 28), 72)}%` }}><b>{t.title}</b>Planned <Amt n={t.planned} /> · spent <Amt n={t.spent} /> · {t.gap}% {t.over ? "over" : "under"}</div> : null}
                </div>
                <div className="pa-fine">How far {lib.r.their} spend landed from {lib.r.their} plan on each money challenge.</div>
              </article>
            ) : null}
            {s.tiles.done > 0 ? (
              <div className="lb-tiles">
                <div className="tl"><span className="k">Challenges done</span><span className="v">{s.tiles.done}</span><span className="d">{s.tiles.independent} with {lib.r.their} own plan.</span></div>
                <div className="tl"><span className="k">Plan gap</span><span className="v">{s.tiles.planGapNow === null ? "None yet" : `${s.tiles.planGapNow}%`}</span><span className="d">{s.tiles.planGapThen !== null && s.tiles.planGapNow !== null && s.tiles.planGapThen > s.tiles.planGapNow ? <>Down from <b>{s.tiles.planGapThen}%</b> at the start.</> : "Lower is better."}</span></div>
                <div className="tl"><span className="k">Change kept</span><span className="v"><Amt n={s.tiles.kept} /></span><span className="d">{cap(lib.r.their)} reward money, to save or spend.</span></div>
                <div className="tl"><span className="k">Giving</span><span className="v"><Amt n={s.tiles.given} /></span><span className="d">Through giving challenges.</span></div>
              </div>
            ) : null}
            {s.timeline.length ? (
              <article className="pa-post">
                <div className="pa-meta">Challenges done</div>
                <div className="lb-tline">{s.timeline.map((x, i) => (
                  <div key={x.id} className={`tli${i === 0 ? " now" : ""}`} style={{ ["--kd" as string]: KIND_COLOUR[x.kind].dot }}>
                    <span className="dt">{shortDate(x.at)}</span><span className="nm">{x.title}</span>
                    {x.gapPct !== undefined ? <span className={`res ${gapClass(x.gapPct)}`}>{x.gapPct === 0 ? "spot on" : `${x.gapPct}% ${x.over ? "over" : "under"}`}</span> : x.note ? <span className="res good">{/^Saved ([\d.]+) matched$/.test(x.note) ? <>Saved <Amt n={Number(/^Saved ([\d.]+)/.exec(x.note)?.[1] ?? 0)} /> matched</> : x.note}</span> : null}
                  </div>
                ))}</div>
              </article>
            ) : null}
            {s.highlights.length ? (
              <article className="lb-wrapped"><div className="wk">Highlights for {lib.r.their} Wrapped</div><div className="wh">
                {s.highlights.map((h) => <div key={h.label} className="wi"><b>{h.label}</b>{h.text}</div>)}
              </div></article>
            ) : null}
            {s.tiles.done > 0 ? <div className="pa-frank"><img src={FRANK} alt="Uncle Frank" /><div className="bub"><b>Uncle Frank</b><p>Steady beats lucky. Plan, check, adjust, and the gap shrinks.</p></div></div> : null}
            {s.next ? (
              <article className="pa-post">
                <div className="pa-meta">Next for {lib.name}</div>
                <div className="pa-say lb-next">Ready for <b>{s.next.title}</b> <em>({s.next.level}, {s.next.ladder})</em></div>
                <div className="pa-acts"><button type="button" className="pa-btn grow" onClick={() => { if (s.next) lib.openEntry(s.next.id); }}>Assign it</button><button type="button" className="pa-btn ghost" onClick={lib.close}>Later</button></div>
              </article>
            ) : null}
          </>
        )}
      </div>
    </>
  );
}

/* ───────────── the assign sheet ───────────── */

function EntrySheet({ lib, id, askId }: { lib: Library; id: string; askId?: string }) {
  const e = lib.lib?.entries.find((x) => x.id === id);
  const band = lib.lib?.band ?? null;
  // Another band's entry has no recommendation for this child: their own band's guide stands in.
  const rec = e ? e.recommended ?? (e.decision || !band ? null : BAND_INFO[band].amount) : null;
  const opts = useMemo(() => amountChoices(rec), [rec?.[0], rec?.[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  const goal = e?.kind === "goal";
  const party = !!e?.flagship || id === "party";
  const [amount, setAmount] = useState<number | null>(opts[1] ?? opts[0] ?? null);
  const [other, setOther] = useState(false);
  const [payMode, setPayMode] = useState<"send" | "till">(defaultPayMode(lib.lib?.grade));
  const [occasion, setOccasion] = useState("");
  const [match, setMatch] = useState(id === "parent-goal" ? 0.5 : 0);
  const [by, setBy] = useState(isoDaysOn(90));
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  useEffect(() => { if (amount === null && !other && opts.length) setAmount(opts[1] ?? opts[0] ?? null); }, [opts, amount, other]);
  const close = lib.closeSheet;
  if (!e) {
    return <SheetFrame onClose={close} label="Challenge"><div className="pa-muted c">{lib.lib ? "This challenge isn't in the library any more." : "Loading…"}</div><button type="button" className="pa-btn block" style={{ marginTop: 14 }} onClick={close}>Done</button></SheetFrame>;
  }
  const ladder = (lib.lib?.entries ?? []).filter((x) => x.ladder === e.ladder).sort((a, b) => a.level - b.level);
  const running = e.state === "active";
  const money = !e.decision && !!rec;
  const key = `lb-assign-${e.id}`;
  const ok = !money || (amount !== null && amount > 0);
  const assign = (): void => {
    if (!ok) return;
    const body: LibraryAssign = {
      ...(money && amount !== null ? { amount } : {}),
      ...(money && !goal && !party ? { payMode } : {}),
      ...(occasion.trim() ? { occasion: occasion.trim() } : {}),
      ...(goal ? { match, by } : {}),
    };
    void lib.run(key, () => lib.api.assignLibrary(lib.childId, e.id, body), askId ? `Yes. ${lib.name} can start now` : `Assigned. ${lib.name} has it at the top of ${lib.r.their} challenges`, false).then((m) => { setErr(m); if (!m) setDone(true); });
  };
  const bands = e.bands.map((b) => BAND_INFO[b].short).join(", ");
  const split = goal && amount ? goalSplit(amount, match) : null;
  return (
    <SheetFrame onClose={close} label={e.title}>
      <div className="lb-dhead"><span className="ic" style={{ background: KIND_COLOUR[e.kind].bg }}><Icon id={e.icon} size={38} /></span>
        <div><h3>{e.title}</h3><small>{lib.lib?.kinds[e.kind].label ?? e.kind}{e.flagship ? " · flagship" : ""} · {bands}{e.optional ? " · optional" : ""}</small></div></div>
      {askId ? <div className="lb-asked"><Av lib={lib} />{lib.name} asked for this one</div> : null}
      <div className="lb-dsec">What {lib.name} does</div><div className="lb-dtext">{e.does}</div>
      <div className="lb-dsec">What you'll see</div><div className="lb-dtext">{e.sees}</div>
      {e.lessons.length ? <><div className="lb-dsec">Builds on</div><div className="lb-lessons">{e.lessons.map((l, i) => <span key={i} className="lchip">{l.code ? <code>{l.code}</code> : null}{l.title.replace("Foundation money thread: ", "Foundation: ")}</span>)}</div></> : null}
      {e.ladder === "seasons"
        ? <><div className="lb-dsec">Grows with {lib.r.their} grade</div><div className="lb-dtext">{e.season ? `${e.season}. ` : ""}{e.optional ? "Only shown if your family turns it on, or you assign it." : "On for every family; you can switch it off."}</div></>
        : <><div className="lb-dsec">Level {e.level} on the {e.ladderName} ladder</div><div className="lb-ladder">{ladder.map((x) => <span key={x.id} className={x.id === e.id ? "me" : ""}>{x.title}</span>)}</div></>}
      {e.state === "locked" && e.why ? <div className="lb-field"><span>Locked</span><b>{e.why}</b></div> : e.unlock ? <div className="lb-field"><span>Unlocks</span><b>{e.unlock}</b></div> : null}
      {e.safety ? <div className="lb-field top"><span>Safety</span><b className="sm">{e.safety}</b></div> : null}
      {done ? (
        <>
          <div className="pa-sentok"><i><Tick s={15} w={3.6} /></i><span>{goal ? `Goal set for ${lib.name}` : `Assigned to ${lib.name}`}</span></div>
          <button type="button" className="pa-btn block" style={{ marginTop: 12 }} onClick={() => { close(); lib.close(); }}>Done</button>
        </>
      ) : running ? (
        <>
          <div className="lb-field"><span>Now</span><b>Running for {lib.name}</b></div>
          <div className="pa-muted" style={{ marginTop: 8 }}>You'll find it on Today, one step at a time.</div>
          <button type="button" className="pa-btn block" style={{ marginTop: 12 }} onClick={() => { close(); lib.close(); }}>See it on Today</button>
        </>
      ) : (
        <>
          {goal ? null : <label className="lb-field lb-input"><span>Occasion</span><input maxLength={60} value={occasion} placeholder={party ? "e.g. Sat 16 January" : "e.g. Zaid's birthday · Sat"} onChange={(ev) => { setOccasion(ev.target.value); }} /></label>}
          {money ? (
            <>
              <div className="lb-dsec">{goal ? "How much?" : "Amount"}{band ? <> · recommended for {BAND_INFO[band].label}: <Range r={rec} /></> : null}</div>
              <div className="pa-amounts lb-amts" role="group" aria-label="Amount">
                {opts.map((v) => <button key={v} type="button" className="pa-amt" aria-pressed={!other && amount === v} onClick={() => { setOther(false); setAmount(v); }}><Amt n={v} /></button>)}
                <button type="button" className="pa-amt" aria-pressed={other} onClick={() => { setOther(true); setAmount(null); }}>Other</button>
              </div>
              {other ? <AmountBox label="Your amount" onChange={setAmount} focus /> : null}
              <div className="pa-small" style={{ marginTop: 6 }}>Amounts are a guide. Pick what suits your family.</div>
            </>
          ) : <><div className="lb-dsec">No money moves</div><div className="lb-dtext">{lib.name} plans it with a pretend budget and decides. Nothing is paid.</div></>}
          {goal ? (
            <>
              <div className="lb-dsec">Match {lib.r.their} saving</div>
              <div className="pa-amounts lb-amts" role="group" aria-label="Match">{MATCHES.map((m) => <button key={m.v} type="button" className="pa-amt sm" aria-pressed={match === m.v} onClick={() => { setMatch(m.v); }}>{m.t}</button>)}</div>
              {split ? <div className="pa-small" style={{ marginTop: 6 }}>{cap(lib.r.they)} saves <Amt n={split.theirs} />{match ? <>, you add <Amt n={split.yours} /></> : null}.</div> : null}
              <label className="lb-field lb-input"><span>By</span><input type="date" value={by} min={isoDaysOn(1)} onChange={(ev) => { setBy(ev.target.value); }} /></label>
            </>
          ) : party ? <div className="lb-field"><span>Each payment</span><b>Asks you first</b></div>
            : money ? (
              <div className="pa-amounts lb-amts" role="group" aria-label="How it is paid">
                <button type="button" className="pa-amt sm" aria-pressed={payMode === "send"} onClick={() => { setPayMode("send"); }}>Send to {lib.r.their} account</button>
                <button type="button" className="pa-amt sm" aria-pressed={payMode === "till"} onClick={() => { setPayMode("till"); }}>At the till</button>
              </div>
            ) : null}
          <Rules lines={SAFE_TICKS} />
          {err ? <div className="pa-err"><Txt s={err} /></div> : null}
          <button type="button" className="pa-btn block" style={{ marginTop: 14 }} disabled={!ok || lib.busy === key} onClick={assign}>{askId ? (goal ? `Yes, set the goal` : `Yes, assign to ${lib.name}`) : assignWords(e, lib.name)}</button>
          {askId ? null : <button type="button" className="pa-link lb-hit" onClick={lib.openCustom}>Write your own instead</button>}
        </>
      )}
    </SheetFrame>
  );
}

function CustomSheet({ lib }: { lib: Library }) {
  const band = lib.lib?.band ?? null;
  // The band's top is a recommendation for the chips; "Other" takes any amount (recommend, never limit).
  const opts = customChoices(band ? BAND_INFO[band].amount[1] : 100);
  const [title, setTitle] = useState("");
  const [does, setDoes] = useState("");
  const [amount, setAmount] = useState<number | null>(opts[1] ?? opts[0] ?? null);
  const [other, setOther] = useState(false);
  const [payMode, setPayMode] = useState<"send" | "till">(defaultPayMode(lib.lib?.grade));
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const key = "lb-custom";
  const ok = customReady(title, does, amount);
  const who = lib.r.they === lib.name ? lib.name : lib.r.they;
  const send = (): void => {
    if (!ok || amount === null) return;
    const body: LibraryCustom = { title: title.trim(), does: does.trim(), amount, payMode };
    void lib.run(key, () => lib.api.customLibrary(lib.childId, body), `Assigned. ${lib.name} can see it now`, false).then((m) => { setErr(m); if (!m) setDone(true); });
  };
  return (
    <SheetFrame onClose={lib.closeSheet} label="Your own challenge">
      <div className="lb-dhead"><span className="ic" style={{ background: "var(--wash)" }}><Icon id="list" size={38} /></span>
        <div><h3>Your own challenge</h3><small>For {lib.name}{band ? ` · ${BAND_INFO[band].label}` : ""}</small></div></div>
      {done ? (
        <>
          <div className="pa-sentok"><i><Tick s={15} w={3.6} /></i><span>Assigned to {lib.name}</span></div>
          <button type="button" className="pa-btn block" style={{ marginTop: 12 }} onClick={() => { lib.closeSheet(); lib.close(); }}>Done</button>
        </>
      ) : (
        <>
          <label className="lb-field lb-input"><span>Challenge</span><input maxLength={60} value={title} placeholder="Plan Saturday's family breakfast" onChange={(ev) => { setTitle(ev.target.value); setErr(null); }} /></label>
          <label className="lb-field lb-input lb-area"><span>What {who === "they" ? "they do" : `${who} does`}</span><textarea maxLength={280} rows={2} value={does} placeholder="Plan it, shop with the list, snap the receipt" onChange={(ev) => { setDoes(ev.target.value); setErr(null); }} /></label>
          <div className="lb-dsec">Amount{band ? <> · recommended for {BAND_INFO[band].label}: <Range r={BAND_INFO[band].amount} /></> : null}</div>
          <div className="pa-amounts lb-amts" role="group" aria-label="Amount">
            {opts.map((v) => <button key={v} type="button" className="pa-amt" aria-pressed={!other && amount === v} onClick={() => { setOther(false); setAmount(v); setErr(null); }}><Amt n={v} /></button>)}
            <button type="button" className="pa-amt" aria-pressed={other} onClick={() => { setOther(true); setAmount(null); }}>Other</button>
          </div>
          {other ? <AmountBox label="Your amount" onChange={(n) => { setAmount(n); setErr(null); }} focus /> : null}
          <div className="pa-amounts lb-amts" role="group" aria-label="How it is paid">
            <button type="button" className="pa-amt sm" aria-pressed={payMode === "send"} onClick={() => { setPayMode("send"); }}>Send to {lib.r.their} account</button>
            <button type="button" className="pa-amt sm" aria-pressed={payMode === "till"} onClick={() => { setPayMode("till"); }}>At the till</button>
          </div>
          <div className="lb-dsec">Safe rules · always on</div>
          <Rules fixed lines={[`A grown-up nearby, or ${lib.r.their} own account with your approval`, "Shops and people you know, no strangers", "Nothing secret: you both see every step", `${lib.name} never pays online or pays another child`, "Selling only with a grown-up"]} />
          {err ? <div className="pa-err"><Txt s={err} /></div> : null}
          <button type="button" className="pa-btn block" style={{ marginTop: 14 }} disabled={!ok || lib.busy === key} onClick={send}>Assign to {lib.name}</button>
        </>
      )}
    </SheetFrame>
  );
}

/* ───────────── links from Rewards and Settings ───────────── */

/** On Rewards: the way into the money story. */
export function StoryLink({ lib }: { lib: Library }) {
  const on = useLibraryOn();
  if (!on || !lib.available) return null;
  const n = lib.lib?.counts.done ?? 0;
  return (
    <button type="button" className="lb-row card" onClick={() => { lib.open({ kind: "story" }); }}>
      <span className="ic" style={{ background: KIND_COLOUR.topic.bg }}><Icon id="chart" size={26} /></span>
      <span className="pa-grow"><b>{lib.name}'s money story so far</b><small>{n ? `${n} ${n === 1 ? "challenge" : "challenges"} done · how ${lib.r.they} plans, saves and gives` : `How ${lib.r.they} plans, saves and gives, challenge by challenge`}</small></span><Chev />
    </button>
  );
}

/** In Settings: the seasonal choices, opened over the app. */
export function SeasonsLink({ lib }: { lib: Library }) {
  const on = useLibraryOn();
  if (!on || !lib.available) return null;
  const turned = lib.lib?.festivals.filter((f) => f.on).map((f) => f.label) ?? [];
  return (
    <div className="pa-card">
      <span className="pa-eyebrow">Challenge library</span>
      <button type="button" className="lb-row flat" onClick={() => { lib.open({ kind: "seasons", back: false }); }}>
        <span className="ic" style={{ background: KIND_COLOUR.seasonal.bg }}><Icon id="calendar" size={24} /></span>
        <span className="pa-grow"><b>Seasonal challenges</b><small>{turned.length ? `On: ${turned.join(", ")}` : "Festivals are off until you choose"}</small></span><Chev />
      </button>
    </div>
  );
}
