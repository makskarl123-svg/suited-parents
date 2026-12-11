/**
 * Suited Money for parents, on the colour pass approved 23 Nov 2026
 * (prototype: claude.ai/artifact/5c2of5yx3DjHyARD4ezQbs). Four tabs and a Give
 * button: Today (the balance, what needs the parent, what happened), Money (how
 * it reaches the child, jars, payments), Rewards (promises and progress),
 * Settings (account, how payments are sent, consent). Every card says whether
 * the child sees it. Every number comes from the Money service; every action is
 * one endpoint in its contract.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ApiError, type AllowanceSchedule, type BankApproval, type AskContext, type Bank, type PayeeCheck, type CapabilitiesView, type ChildSummary, type FamilyAgreement, type GradeNotice, type Mandate, type MoneyApi, type Payment, type Pledge, type TopUpRequest } from "../api";
import { aed, Amt, Dirham, Txt } from "../dirham";
import { MONTH_DATES, allowanceWhen, ordinal, scheduleOf, whenWords } from "../schedule";
import { ChallengeCalls, ChallengeFeed, ChallengeLayer, JustOnCard, challengeCalls, challengeMoment, useChallenges, type ChallengeMoment, type Challenges } from "./Challenges";
import { RewardPicker } from "./RewardPicker";
import { MissionPhotos } from "./MissionPhotos";
import { PronounCard, refer } from "../pronoun";
import { useFeature } from "../features";
import { lastSimulated, SimulatedNote } from "../simulated";
import "../today-v2.css";
import { AgreementCard, RulesBuilder } from "./Rules";
import { useLibraryOn } from "./library/flag";
import { LibraryCalls, LibraryEntryCard, LibraryFeed, LibraryLayer, SeasonsLink, StoryLink, useLibrary, type Library } from "./library/Library";
import { MonthlyReportView, ReportEntry, StoryEntry } from "./Report";
import { TonightCard } from "./Tonight";
import { payerLabel, paymentTitle, topUpNote } from "../sender";

/** The signed-in guardian's id, for "You" on their own payments. Never shown. */
const Me = createContext<string | null>(null);

type Tab = "today" | "money" | "rewards" | "settings";
const ART = { coins: "/money/art/coin-stack.webp", gift: "/money/art/gift.webp", trophy: "/money/art/trophy.webp", jar: "/money/art/jar-coins.webp", vault: "/money/art/vault.webp", piggy: "/money/art/piggy.webp", key: "/money/art/key.webp", metro: "/money/art/metro.webp", padlock: "/money/art/padlock.webp", headphones: "/money/art/headphones.webp" };
const FRANK = "/family/frank.webp";
const KID_COLOURS = ["#FF9600", "#CE82FF", "#1CB0F6", "#58CC02"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const JAR_COLOURS = ["#FF9600", "#CE82FF", "#58CC02", "#FFC800"];
/** A reward's progress: its own (thread and subject goals), else its gate's. */
type Progressed = { progress: { done: number; total: number } | null };
const progressed = (view: CapabilitiesView, p: Pledge): Progressed => ({ progress: p.progress ?? view.capabilities.find((c) => c.capability === p.capability)?.progress ?? null });
/** Each reward keeps one solid colour wherever it appears (Today, Rewards), picked from its id. */
const PANELS = ["#1CB0F6", "#FF9600", "#CE82FF", "#58CC02", "#2B70C9", "#FFC800"];
const panelFor = (key: string): string => { let h = 0; for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return PANELS[h % PANELS.length] ?? "#1CB0F6"; };
/** The art tile on a colour panel: yellow, unless the panel already is. */
const tileFor = (panel: string): string => (panel === "#FFC800" ? "#1CB0F6" : "#FFC800");
const artFor = (p: Pledge): string => (p.reward?.kind === "promise" ? ART.gift : p.reward?.kind === "cheer" ? ART.trophy : p.status === "open" ? ART.jar : ART.trophy);
/** A reward in words: the promise, "a cheer", or the amount. */
const prizeOf = (p: Pledge): React.ReactNode => (p.reward?.kind === "promise" ? `“${p.reward.title}”` : p.reward?.kind === "cheer" ? "a cheer" : <Amt n={p.amount} />);
const HeartIcon = ({ size = 14 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" fill="currentColor" /></svg>;
const day = (iso: string): string => {
  const d = new Date(iso); if (Number.isNaN(d.getTime())) return "";
  const a = new Date(); a.setHours(0, 0, 0, 0); const b = new Date(d); b.setHours(0, 0, 0, 0);
  const diff = Math.round((a.getTime() - b.getTime()) / 86_400_000);
  return diff <= 0 ? "Today" : diff === 1 ? "Yesterday" : diff < 7 ? DAYS[b.getDay()] ?? "" : b.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};
const reduceMotion = (): boolean => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** How money reaches this child right now. */
type How = "auto" | "manual";

/** "2 min ago", "3 h ago", "22 Nov": how fresh a bank reading is. */
const ago = (iso: string): string => {
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const min = Math.max(0, Math.round(ms / 60_000));
  return min < 1 ? "just now" : min < 60 ? `${min} min ago` : min < 24 * 60 ? `${Math.round(min / 60)} h ago` : new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};

export function Family({ api, kids, guardianLabel, onSwitchGuardian, onConnectChild, focusName }: { api: MoneyApi; kids: ChildSummary[]; guardianLabel: string; onSwitchGuardian?: () => void; onConnectChild?: () => void; focusName?: string }) {
  // Opens on the child just connected, when there is one.
  const [childId, setChildId] = useState<string>((focusName ? kids.find((k) => k.displayName === focusName)?.childId : undefined) ?? kids[0]?.childId ?? "");
  const [tab, setTab] = useState<Tab>("today");
  const [view, setView] = useState<CapabilitiesView | null>(null);
  const [mandates, setMandates] = useState<Mandate[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; undo?: () => void; sim?: boolean } | null>(null);
  const [sheet, setSheet] = useState<null | "give" | "send" | "pocket" | "reward" | "permission">(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [celebration, setCelebration] = useState<{ amount: number; line: string } | null>(null);
  // Family Rules: undefined while loading, null before the family is opened.
  const [family, setFamily] = useState<FamilyAgreement | null | undefined>(undefined);
  const [me, setMe] = useState<string | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  // The monthly report and Tonight's chat: one gate each (tester ring, FLAGS.md).
  const reportOn = useFeature("monthlyReport");
  const tonightOn = useFeature("tonightsChat");
  const [report, setReport] = useState<{ month: string; start: "summary" | "story" } | null>(null);
  // "This goes into Omar's December report" on a finished challenge opens that month's report.
  useEffect(() => {
    if (!reportOn) return;
    const open = (e: Event): void => { const m = (e as CustomEvent<{ month?: string }>).detail.month; setReport({ month: m ?? "latest", start: "summary" }); };
    window.addEventListener("suited:open-report", open);
    return () => { window.removeEventListener("suited:open-report", open); };
  }, [reportOn]);
  const [flying, setFlying] = useState(0);
  // The simpler Today, Money and Settings, and the "Suited Money is ready" moment (tester ring until Karl switches it on).
  const v2 = useFeature("parentTodayV2");
  const [ready, setReady] = useState<string | null>(null);
  const seen = useRef<Map<string, Payment["status"]>>(new Map());
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const child = kids.find((k) => k.childId === childId) ?? kids[0];
  const name = child?.displayName || "Your child";
  const colour = KID_COLOURS[Math.max(0, kids.findIndex((k) => k.childId === childId)) % KID_COLOURS.length] ?? "#FF9600";

  const load = useCallback(async () => {
    if (!childId) return;
    try {
      const v = await api.capabilities(childId);
      // Money that has just arrived gets its moment.
      for (const p of v.payments ?? []) {
        const before = seen.current.get(p.id);
        if (before && before !== "confirmed" && p.status === "confirmed") setCelebration({ amount: p.amount, line: `It's with ${name} now. I'll help ${name} decide which jar it goes in.` });
        seen.current.set(p.id, p.status);
      }
      setView(v); setError(null);
    } catch (e) { setError(e instanceof ApiError && e.status === 403 ? "You are not a guardian of this child." : e instanceof Error ? e.message : "Something went wrong"); }
    try { setMandates((await api.mandates()).mandates); } catch { setMandates([]); }
    try { setFamily((await api.myFamily()).family); } catch { setFamily(null); }
  }, [api, childId, name]);

  useEffect(() => { void api.myChildren().then((r) => { setMe(r.guardianId); }, () => { setMe(null); }); }, [api]);

  /** Open the builder; the family is opened first if this is the first time. */
  const writeRules = (): void => {
    if (family) { setRulesOpen(true); return; }
    void run("rules", async () => { setFamily((await api.openFamily()).family); setRulesOpen(true); });
  };

  useEffect(() => { seen.current = new Map(); setView(null); void load(); }, [load]);

  // While money is moving or a bank approval is pending, check back every few seconds.
  const moving = (view?.payments ?? []).some((p) => p.status === "sent" || p.status === "detected") || mandates.some((m) => m.status === "pending") || view?.bank?.status === "pending";
  useEffect(() => {
    if (!moving) return;
    const t = setInterval(() => { void load(); }, 8000);
    return () => { clearInterval(t); };
  }, [moving, load]);

  useEffect(() => {
    if (!v2 || !view || !childId || ready === childId || readySeen(childId)) return;
    if (moneyReady(view, mandates.filter((m) => m.childIds.includes(childId)))) { markReadySeen(childId); setReady(childId); }
  }, [v2, view, mandates, childId, ready]);

  /** ok false: an error, which never carries the "simulated" note. */
  const say = (msg: string, undo?: () => void, ok = true): void => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ msg, ...(undo ? { undo } : {}), ...(ok && lastSimulated() ? { sim: true } : {}) });
    toastTimer.current = setTimeout(() => { setToast(null); }, 4200);
  };
  const run = async (key: string, fn: () => Promise<unknown>): Promise<void> => {
    setBusy(key);
    try { const m = await fn(); if (typeof m === "string" && m) say(m); await load(); }
    catch (e) { const m = e instanceof Error && e.message ? e.message : "Something went wrong"; say(m.charAt(0).toUpperCase() + m.slice(1), undefined, false); }
    finally { setBusy(null); }
  };
  // Topic challenges: inert unless the moneyChallenges feature is on (features.ts).
  // The Challenge Library: inert unless the "challengeLibrary" flag is on (library/flag.ts).
  const libOn = useLibraryOn();
  const ch = useChallenges({ api, childId, name, colour, view, say, reload: load, library: libOn });
  const lib = useLibrary({ api, childId, name, colour, view, ch, say, reload: load });

  const mine = mandates.filter((m) => m.childIds.includes(childId));
  const active = mine.find((m) => m.status === "active");
  const paused = mine.find((m) => m.status === "paused");
  const pending = mine.find((m) => m.status === "pending");
  const how: How = active ? "auto" : "manual";
  // Automatic payments ended without the parent turning them off (the child's account changed): say so, offer one tap back.
  const stopped = !!view?.setup?.automatic && !!view.payee && !active && !paused && !pending && mine.some((m) => m.status === "ended");

  /** After a send: animate the coin when Suited moves it, or point to the copy card when the parent does. */
  const afterSend = (p: Payment | undefined): void => {
    if (!p) return;
    if (p.status === "due") { setTab("today"); say(`Copy the details and send ${aed(p.amount)} from your bank`); return; }
    setTab("money"); if (!reduceMotion()) setFlying((n) => n + 1);
    say(`${aed(p.amount)} on its way to ${name}`);
  };

  /** Change or confirm the grade. A grade whose rewards aren't ready yet changes nothing, and says so kindly. */
  const setGrade = (grade: number): void => {
    const from = view?.grade?.current;
    void run("grade", async () => {
      try {
        const r = await api.setGrade(childId, grade);
        return r.changed ? `${name} is in Grade ${grade} now. Rewards you set before keep counting` : `Thanks. Grade ${grade} it is`;
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) return `Rewards for Grade ${grade} are on the way. ${name} stays in Grade ${from ?? grade} for now`;
        throw e;
      }
    });
  };

  if (!child) return null;
  const total = view ? (view.account?.balance ?? 0) + (view.jars ?? []).reduce((s, j) => s + j.balance, 0) : 0;

  return (
    <Me.Provider value={me}>
    <div className={`pa${v2 ? " pa-wide" : ""}`}>
      <div className="pa-col">
        <main className="pa-main">
          <div className="pa-top">
            <div className="pa-kids" role="group" aria-label="Your children">
              {kids.map((k, i) => (
                <button key={k.childId} type="button" className="pa-kid" aria-pressed={k.childId === childId} onClick={() => { setChildId(k.childId); }}>
                  <span className="pa-av" style={{ background: KID_COLOURS[i % KID_COLOURS.length] }}>{(k.displayName || "?").slice(0, 1).toUpperCase()}</span><span className="nm">{k.displayName || "Your child"}</span>
                </button>
              ))}
            </div>
            <button type="button" className="pa-bell" aria-label="What needs you" onClick={() => { setTab("today"); }}>
              <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="#111A14" strokeWidth="2.2" strokeLinecap="round"><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0" /></svg>
              {view && decisionsCount(view, how, pending, stopped) + ch.count + lib.count > 0 ? <i>{decisionsCount(view, how, pending, stopped) + ch.count + lib.count}</i> : null}
            </button>
          </div>
          {error ? <div className="pa-err">{error}</div> : null}
          {!view && !error ? <div className="pa-card pa-muted">Loading…</div> : null}
          {view && tab === "today" ? <TodayChoice v2={v2} view={view} name={name} colour={colour} total={total} how={how} pending={pending} busy={busy} run={run} afterSend={afterSend} say={say} api={api} childId={childId} onSetup={() => { setTab("settings"); window.scrollTo({ top: 0 }); }} stopped={stopped} onReapprove={() => { setSheet("permission"); }} onAllPayments={() => { setTab("money"); window.scrollTo({ top: 0 }); }} family={family} onWriteRules={writeRules} ch={ch} lib={lib} onGrade={setGrade} tonight={tonightOn ? <TonightCard key={`tonight-${childId}`} api={api} childId={childId} name={name} say={say} /> : null} reportEntry={reportOn ? <ReportEntry key={`report-${childId}`} api={api} childId={childId} name={name} onOpen={(month) => { setReport({ month, start: "summary" }); }} /> : null} /> : null}
          {view && tab === "money" ? <Money v2={v2} view={view} name={name} colour={colour} total={total} how={how} paused={!!paused} flying={flying} onSend={() => { setSheet("send"); }} onPocket={() => { setSheet("pocket"); }} story={reportOn ? <StoryEntry name={name} onOpen={() => { setReport({ month: "latest", start: "story" }); }} /> : null} /> : null}
          {view && tab === "money" && view.card ? <CardPanel view={view} name={name} busy={busy}
            onFreeze={(frozen) => void run("card", async () => { await api.setFrozen(childId, frozen); return frozen ? `${name}'s card is frozen` : `${name}'s card works again`; })}
            onTry={() => void run("spend", async () => { const r = await api.simulatedSpend(childId, 6.5, "Canteen"); return r.transaction ? `${name} paid ${aed(6.5)} at the canteen` : "The card said no"; })} /> : null}
          {view && tab === "rewards" ? <Rewards view={view} name={name} onNew={() => { setSheet("reward"); }} onOpen={setDetail} extra={<StoryLink lib={lib} />} /> : null}
          {view && tab === "settings" ? <Settings v2={v2} view={view} name={name} api={api} childId={childId} mine={mine} busy={busy} run={run} onPermission={() => { setSheet("permission"); }} guardianLabel={guardianLabel} onSwitchGuardian={onSwitchGuardian} onConnectChild={onConnectChild} family={family} me={me} onWriteRules={writeRules} onAgree={(fam) => void run("agree", async () => { setFamily((await api.agreeToAgreement(fam.familyId, fam.version)).family); return "You agreed to your family's rules"; })} onGrade={setGrade} extra={<SeasonsLink lib={lib} />} /> : null}
        </main>
        <nav className="pa-tabs" aria-label="Sections">
          {(["today", "money", "give", "rewards", "settings"] as const).map((t) => t === "give" ? (
            <div key={t} className="pa-givewrap"><button type="button" className="pa-give" aria-label="Give" disabled={!view} onClick={() => { setSheet("give"); }}><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg></button>Give</div>
          ) : (
            <button key={t} type="button" className="pa-tab" aria-current={tab === t ? "page" : undefined} onClick={() => { setTab(t); window.scrollTo({ top: 0 }); }}>
              <TabIcon t={t} />{t === "today" ? "Today" : t === "money" ? "Money" : t === "rewards" ? "Rewards" : "Settings"}
            </button>
          ))}
        </nav>
      </div>

      {sheet === "give" && view ? <GiveSheet view={view} name={name} how={how} challenge={ch.available || lib.available} library={lib.available} onClose={() => { setSheet(null); }} onPick={(s) => { if (s === "challenge") { setSheet(null); if (lib.available) lib.open({ kind: "browse" }); else ch.start(); } else setSheet(s); }} /> : null}
      {detail && view ? <RewardDetail view={view} name={name} id={detail} guardianLabel={guardianLabel} busy={busy} onClose={() => { setDetail(null); }} onCancel={(id) => { setDetail(null); void run(`cancel-${id}`, async () => { await api.cancelPledge(childId, id); return "Reward cancelled"; }); }} onCheer={(id) => void run(`cheer-${id}`, async () => { await api.cheer(childId, id); return `${name} got your heart`; })} /> : null}
      {sheet === "send" && view ? <SendSheet name={name} how={how} onClose={() => { setSheet(null); }} onSend={(amount, note) => { setSheet(null); void run("send", async () => { const r = await api.topUp(childId, amount, topUpNote(note)); afterSend(r.payment); }); }} /> : null}
      {sheet === "pocket" && view ? <PocketSheet view={view} onClose={() => { setSheet(null); }} onSave={(amount, when) => { setSheet(null); void run("pocket", async () => { await api.setAllowance(childId, amount, when); return `${aed(amount)} ${whenWords(when)}`; }); }} onStop={() => { setSheet(null); void run("pocket", async () => { await api.clearAllowance(childId); return "Pocket money stopped"; }); }} /> : null}
      {sheet === "reward" && view ? <RewardPicker api={api} childId={childId} name={name} view={view} guardianLabel={guardianLabel} autoLimit={active ? active.limits.maxPerPayment : null} onClose={() => { setSheet(null); }} onSaved={(msg) => { setSheet(null); setTab("rewards"); say(msg); void load(); }} /> : null}
      {sheet === "permission" && view ? <PermissionSheet name={name} onClose={() => { setSheet(null); }} onStart={(pp, pw, wk) => { setSheet(null); void run("mandate", async () => { const r = await api.createMandate([childId], pp, pw, wk); window.open(r.mandate.authorisationUrl, "_blank", "noopener"); return "Your bank has opened in a new tab. Approve there, then come back."; }); }} /> : null}

      {rulesOpen && family ? <RulesBuilder api={api} kids={kids} family={family} onClose={() => { setRulesOpen(false); }} onSaved={(fam) => { setFamily(fam); setRulesOpen(false); setTab("settings"); say(`Saved. ${kids.length === 1 ? `${name} sees it` : "Your children see it"} and can agree in the Suited app`); }} /> : null}
      <ChallengeLayer ch={ch} />
      {report && reportOn ? <MonthlyReportView key={`${childId}-${report.month}-${report.start}`} api={api} childId={childId} name={name} colour={colour} month={report.month} start={report.start} onClose={() => { setReport(null); }} onTurnOn={async (n) => { await api.startChallenge(childId, { domain: n.domain, thread: n.thread, title: n.title, task: n.task, amount: n.amount }); say(`On. ${name} can see it`); await load(); }} /> : null}
      <LibraryLayer lib={lib} />
      {toast ? <div className="pa-toast" role="status"><span className="pa-grow"><Txt s={toast.msg} />{toast.sim ? <><br /><SimulatedNote tone="dark" /></> : null}</span>{toast.undo ? <button type="button" onClick={() => { toast.undo?.(); setToast(null); }}>Undo</button> : null}</div> : null}
      {ready === childId && view && !celebration ? <ReadyMoment name={name} view={view} onClose={() => { setReady(null); }} /> : null}
      {celebration ? <Celebrate name={name} amount={celebration.amount} line={celebration.line} onClose={() => { setCelebration(null); }} /> : null}
    </div>
    </Me.Provider>
  );
}

/** The child's account is the first step whenever the payments side can take one and none is added yet. */
const needsAccount = (v: CapabilitiesView): boolean => !!v.setup?.acceptsAccounts && !v.payee;
/**
 * One calm line after a move down a grade. Into Grades 1-3 there is no card, so the card features are off; down within
 * Grades 4-7 nothing earned is taken away. Stays on Today until the parent taps Got it.
 */
function GradeNoticeCard({ notice, name, busy, onSeen }: { notice: GradeNotice; name: string; busy: boolean; onSeen: () => void }) {
  return (
    <article className="pa-post">
      <Seen name={name} child={false} when={day(notice.at)} />
      <div className="pa-say">{name} is in <em>Grade {notice.to}</em> now</div>
      <div className="pa-why">{notice.kind === "noCard"
        ? `There's no card in Grades 1 to 3, so ${name}'s card features are off for now. What ${name} has earned is kept for later.`
        : `Everything ${name} earned in Grade ${notice.from} stays on, and new rewards follow Grade ${notice.to}.`}</div>
      <div className="pa-acts"><button type="button" className="pa-btn ghost" disabled={busy} onClick={onSeen}>Got it</button></div>
    </article>
  );
}

/** Asked once: until a parent has said the grade is right (or changed it). A Money service too old to say asks nothing. */
const needsGradeCheck = (v: CapabilitiesView): boolean => !!v.grade && !v.grade.confirmedByParentAt;
const GRADES = [1, 2, 3, 4, 5, 6, 7];

/**
 * The child's grade, with a calm way to change it. On Today it asks once ("Check Omar's grade"); in Settings it
 * always shows. A change is confirmed before it is sent; rewards already set keep their own grade and keep counting.
 */
function GradeEditor({ name, grade, busy, onSet, check }: { name: string; grade: number; busy: boolean; onSet: (g: number) => void; check: boolean }) {
  const [picking, setPicking] = useState(false);
  const [to, setTo] = useState<number | null>(null);
  const close = (): void => { setPicking(false); setTo(null); };
  const picker = (
    <>
      <div className="pa-why" style={{ marginTop: 10 }}>Which grade is {name} in?</div>
      <div className="pa-amounts" role="group" aria-label="Grade" style={{ display: "grid", gridTemplateColumns: `repeat(${GRADES.length}, minmax(0, 1fr))` }}>{GRADES.map((g) => <button key={g} type="button" className="pa-amt" aria-pressed={to === g} aria-label={`Grade ${g}`} style={{ minWidth: 0, padding: 0 }} onClick={() => { setTo(g); }}>{g}</button>)}</div>
      {to !== null && to !== grade ? <div className="pa-why">Move {name} to Grade {to}? Rewards you've already set keep counting.</div> : null}
      <div className="pa-acts">
        <button type="button" className="pa-btn small" disabled={busy || to === null} onClick={() => { if (to !== null) { onSet(to); close(); } }}>{to === null || to === grade ? `Keep Grade ${grade}` : `Move to Grade ${to}`}</button>
        <button type="button" className="pa-btn ghost small" onClick={close}>Cancel</button>
      </div>
    </>
  );
  if (check) {
    return (
      <article className="pa-post">
        <Seen name={name} child={false} when="Just once" />
        <div className="pa-say">Check {name}'s <em>grade</em></div>
        {!picking ? (
          <>
            <div className="pa-why">{name} is in Grade {grade}. Rewards follow {name}'s grade, so it's worth a quick look.</div>
            <div className="pa-acts">
              <button type="button" className="pa-btn" disabled={busy} onClick={() => { onSet(grade); }}>Yes, Grade {grade} is right</button>
              <button type="button" className="pa-btn ghost" onClick={() => { setPicking(true); }}>Change it</button>
            </div>
          </>
        ) : picker}
      </article>
    );
  }
  return (
    <div className="pa-card">
      <span className="pa-eyebrow">{name}'s grade</span>
      {!picking ? (
        <div className="pa-row" style={{ marginTop: 6 }}><div className="pa-grow pa-muted">{name} is in Grade {grade}. Not right?</div><button type="button" className="pa-btn ghost small" onClick={() => { setPicking(true); }}>Change it</button></div>
      ) : picker}
    </div>
  );
}

function decisionsCount(v: CapabilitiesView, how: How, pending: Mandate | undefined, stopped = false): number {
  return (needsAccount(v) ? 1 : 0) + (needsGradeCheck(v) ? 1 : 0) + (stopped ? 1 : 0) + (v.pledges ?? []).filter((p) => p.status === "due").length + (v.requests ?? []).filter((r) => r.status === "pending").length + (how === "manual" ? (v.payments ?? []).filter((p) => p.status === "due").length : 0) + (pending ? 1 : 0);
}

/* ───────────── Today ───────────── */

const Eye = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>;
const Lock = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>;

/** Who sees a card: the child, or only the parent. Then when, then anything on the right. */
function Seen({ name, child, when, end }: { name: string; child: boolean; when?: string; end?: React.ReactNode }) {
  return <div className="pa-meta">{child ? <Eye /> : <Lock />}{child ? `${name} sees this` : "Only you"}{when ? ` · ${when}` : ""}{end ? <span className="end">{end}</span> : null}</div>;
}

/** A colour panel: the art on a tilted tile, the thread's progress on a tilted card. */
function Panel({ colour, art, title, line, done, total, height }: { colour: string; art: string; title: string; line: string; done: number; total: number; height?: number }) {
  return (
    <div className="pa-panel" style={{ background: colour, ...(height ? { height } : {}) }} aria-hidden="true">
      <div className="pa-tile art" style={{ background: tileFor(colour) }}><img src={art} alt="" /></div>
      <div className="pa-tile card"><b>{title}</b><small>{line}</small>{total ? <div className="pa-dots">{Array.from({ length: Math.min(total, 12) }, (_, i) => <i key={i} className={i < Math.round((done / total) * Math.min(total, 12)) ? "on" : ""} />)}</div> : null}</div>
    </div>
  );
}

function Today({ view, name, colour, total, how, pending, busy, run, afterSend, say, api, childId, onSetup, stopped, onReapprove, onAllPayments, family, onWriteRules, ch, lib, onGrade, tonight, reportEntry }: { view: CapabilitiesView; name: string; colour: string; total: number; how: How; pending: Mandate | undefined; busy: string | null; run: (k: string, fn: () => Promise<unknown>) => Promise<void>; afterSend: (p: Payment | undefined) => void; say: (m: string, undo?: () => void) => void; api: MoneyApi; childId: string; onSetup: () => void; stopped: boolean; onReapprove: () => void; onAllPayments: () => void; family: FamilyAgreement | null | undefined; onWriteRules: () => void; ch: Challenges; lib: Library; onGrade: (grade: number) => void; tonight?: React.ReactNode; reportEntry?: React.ReactNode }) {
  // Reading the child's own account (the one money is sent to): money landing is spotted, nobody needs to confirm.
  const reading = view.bank?.status === "active" && !!view.bank.balance && view.bank.matchesAccount !== false;
  const due = (view.pledges ?? []).filter((p) => p.status === "due");
  const asks = (view.requests ?? []).filter((r) => r.status === "pending");
  const toSend = how === "manual" ? (view.payments ?? []).filter((p) => p.status === "due") : [];
  const waiting = (view.payments ?? []).filter((p) => p.status === "sent" && p.parentSaidSentAt);
  const recent = [...(view.payments ?? [])].filter((p) => p.status !== "due").sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 3);
  const weekAgo = Date.now() - 7 * 86_400_000;
  const inThisWeek = (view.payments ?? []).filter((p) => p.status === "confirmed" && new Date(p.createdAt).getTime() > weekAgo).reduce((s, p) => s + p.amount, 0);
  const saved = (view.jars ?? []).reduce((s, j) => s + j.balance, 0);
  // Every lesson finished (the Money service counts what the learning API reported). Gate progress is only the fallback for an
  // older service: it misses lessons outside a gate and is always 0 in Grades 1-3.
  const lessons = view.lessonsCompleted ?? view.capabilities.reduce((s, c) => s + (c.progress?.done ?? 0), 0);
  const open = (view.pledges ?? []).filter((p) => p.status === "open");
  const setupStep = needsAccount(view);
  const gradeCheck = needsGradeCheck(view);
  const gradeNotice = view.grade?.notice ?? null;
  const count = (setupStep ? 1 : 0) + (gradeCheck ? 1 : 0) + (gradeNotice ? 1 : 0) + (stopped ? 1 : 0) + due.length + asks.length + toSend.length + (pending ? 1 : 0) + ch.count + lib.count;
  const rulesStep = family !== undefined && (!family || family.version === 0) && !setupStep;
  // A challenge just turned on reads as done, unless another card is still waiting here.
  const justOn = !!ch.justOn && !rulesStep;
  const capOf = (p: Pledge): Progressed => progressed(view, p);

  return (
    <div className="pa-stack">
      <div className="pa-hero">
        <img className="art" src={ART.coins} alt="" />
        <div className="lbl">{reading && view.bank?.balance ? `In ${name}'s bank account · ${ago(view.bank.balance.asOf)}` : `${name}'s money`}</div>
        <div className="num"><Amt n={reading && view.bank?.balance ? view.bank.balance.amount : total} /></div>
        <div className="pills">
          <span className="pill"><Amt n={Math.round(inThisWeek)} plus />&nbsp;this week</span>
          <span className="pill"><Amt n={Math.round(saved)} />&nbsp;saved</span>
          <span className="pill">{lessons} {lessons === 1 ? "lesson" : "lessons"}</span>
        </div>
        {view.simulated ? <SimulatedNote /> : null}
        <div className="pa-trust"><Lock />You set the limits · Stop any time</div>
      </div>

      <div className="pa-section"><span>{count ? `Your call · ${count}` : justOn ? "Done" : "Your call"}</span>{count ? <small>Takes a minute</small> : justOn ? <small>Just now</small> : null}</div>

      {stopped ? (
        <article className="pa-post">
          <Seen name={name} child={false} end={<span className="pa-chip due">Stopped</span>} />
          <div className="pa-say">Approve {name}'s new account <em>at your bank</em></div>
          <div className="pa-why">{name}'s account changed, so your bank needs to approve sending to the new one. Until then, you send payments yourself.</div>
          <div className="pa-acts"><button type="button" className="pa-btn" onClick={onReapprove}>Turn back on</button></div>
        </article>
      ) : null}

      {rulesStep ? (
        <article className="pa-post">
          <Seen name={name} child={false} when="Takes two minutes" />
          <div className="pa-say">Agree your family's <em>money rules</em></div>
          <div className="pa-why">Pocket money, fun money, big buys. Agree them once with {name}, and every ask shows you what you all said.</div>
          <div className="pa-acts"><button type="button" className="pa-btn" disabled={busy === "rules"} onClick={onWriteRules}>Write our rules</button></div>
        </article>
      ) : null}

      {setupStep ? (
        <article className="pa-post">
          <Seen name={name} child={false} when="First step" />
          <div className="pa-say">Add {name}'s account</div>
          <div className="pa-why">{name}'s own savings account at your bank, so pocket money and rewards go straight to {name}. Takes a minute.</div>
          <div className="pa-acts"><button type="button" className="pa-btn" onClick={onSetup}>Add {name}'s account</button></div>
        </article>
      ) : null}

      {gradeCheck && view.grade ? <GradeEditor name={name} grade={view.grade.current} busy={busy === "grade"} onSet={onGrade} check /> : null}

      {gradeNotice ? <GradeNoticeCard notice={gradeNotice} name={name} busy={busy === "grade-notice"} onSeen={() => void run("grade-notice", async () => { await api.seeGradeNotice(childId); })} /> : null}

      {pending ? (
        <article className="pa-post">
          <Seen name={name} child={false} when="Waiting for your bank" />
          <div className="pa-say">Finish approving <em>automatic payments</em></div>
          <div className="pa-why"><Txt s={`Up to ${aed(pending.limits.maxPerPayment)} a payment, ${aed(pending.limits.maxPerWeek)} a week.`} /></div>
          <div className="pa-acts"><a className="pa-btn grow" href={pending.authorisationUrl} target="_blank" rel="noreferrer">Approve at my bank</a>
            <button type="button" className="pa-btn ghost" disabled={busy === "mandate"} onClick={() => void run("mandate", async () => { await api.cancelMandate(pending.id); return "Cancelled. Check the account in Settings, then try again"; })}>Cancel</button></div>
          <div className="pa-small" style={{ marginTop: 10 }}>Bank couldn't find the account? Cancel, check {name}'s account in Settings, and start again.</div>
        </article>
      ) : null}

      <ChallengeCalls ch={ch} />
      <LibraryCalls lib={lib} />

      {due.map((p) => {
        const c = capOf(p); const tot = c.progress?.total ?? 0;
        const panel = panelFor(p.capability);
        return (
          <article key={p.id} className="pa-post">
            <Seen name={name} child when={p.dueAt ? day(p.dueAt) : "just now"} />
            <div className="pa-say"><span className="pa-av sm" style={{ background: colour }}>{name.slice(0, 1).toUpperCase()}</span>{name} <em>finished</em> {p.gateName} <em>{p.reward?.kind === "cheer" ? "· you said you'd cheer" : "· you promised"}</em>{p.reward?.kind === "cheer" ? null : <> {prizeOf(p)}</>}</div>
            <Panel colour={panel} art={ART.trophy} title={p.gateName} line={tot ? `${tot} of ${tot} lessons` : "Finished"} done={tot} total={tot} />
            <div className="pa-acts"><button type="button" className="pa-btn" disabled={busy === p.id} onClick={() => void run(p.id, async () => {
              const r = await api.releasePledge(childId, p.id);
              if (r.pledge.reward?.kind === "promise") return `Kept: ${r.pledge.reward.title}`;
              if (r.pledge.reward?.kind === "cheer") return `You sent ${name} a heart`;
              const pays = (await api.payments(childId)).payments;
              afterSend(pays.find((x) => x.id === r.pledge.paymentId));
            })}>{p.reward?.kind === "promise" ? "Kept it" : p.reward?.kind === "cheer" ? <><HeartIcon size={16} />&nbsp;Send a heart</> : how === "manual" ? <>I'll send <Amt n={p.amount} /></> : <>Send <Amt n={p.amount} /></>}</button>
              <CheerButton p={p} name={name} busy={busy} onCheer={() => void run(`cheer-${p.id}`, async () => { await api.cheer(childId, p.id); return `${name} got your heart`; })} /></div>
          </article>
        );
      })}

      {asks.map((r) => <AskCard key={r.id} r={r} name={name} colour={colour} busy={busy === r.id} onDecide={(yes, amount) => void run(r.id, async () => {
        const out = await api.decideRequest(childId, r.id, yes, amount);
        if (!yes) { say(`Told ${name} not now`); return; }
        const pays = (await api.payments(childId)).payments;
        afterSend(pays.find((x) => x.id === out.request.paymentId));
      })} />)}

      {toSend.map((p) => (
        <article key={p.id} className="pa-post">
          <Seen name={name} child={false} when="Waiting for you" />
          <div className="pa-say">Send <Amt n={p.amount} /> <em>from your banking app</em></div>
          <div className="pa-why">{paymentTitle(p)}. Copy the details, pay in your bank, then tap below.</div>
          {view.payee ? <CopyRow label={`To · ${view.payee.label}`} value={`Account ending ${view.payee.last4}`} copy={view.payee.last4} /> : null}
          <CopyRow label="Amount" value={aed(p.amount)} copy={p.amount.toFixed(2)} />
          <CopyRow label="Reference" value={`Suited ${paymentTitle(p)}`.slice(0, 34)} copy={`Suited ${paymentTitle(p)}`.slice(0, 34)} />
          <div className="pa-acts"><button type="button" className="pa-btn block" disabled={busy === p.id} onClick={() => void run(p.id, async () => { const r = await api.markSent(childId, p.id); return r.payment.status === "confirmed" ? `${name} already said it arrived` : `Thanks. ${name} will confirm when it lands`; })}>I've sent it</button></div>
        </article>
      ))}

      {tonight}

      {count === 0 && !ch.justOn ? (
        <div className="pa-card pa-done"><img src={FRANK} alt="Frank" /><div className="pa-h2">All caught up</div><div className="pa-muted" style={{ marginTop: 4 }}>Nothing needs you right now. We'll tell you when {name} finishes something.</div></div>
      ) : null}

      {waiting.length ? <div className="pa-card"><div className="pa-small"><Txt s={`${reading ? `Waiting for it to land in ${name}'s account` : `Waiting for ${name} to confirm`}: ${waiting.map((p) => aed(p.amount)).join(", ")}`} /></div></div> : null}

      <ChallengeFeed ch={ch} />
      <LibraryFeed lib={lib} />
      <LibraryEntryCard lib={lib} quiet={count > 0} />

      {reportEntry}

      <FrankNote name={name} lessons={lessons} saved={saved} next={open[0]} cap={open[0] ? capOf(open[0]) : undefined} />

      {open.length ? <div className="pa-section"><span>Learning to earning</span></div> : null}
      {open.slice(0, 2).map((p) => <LearnCard key={p.id} p={p} cap={capOf(p)} name={name} />)}

      {recent.length ? <div className="pa-section"><span>Recent</span><button type="button" onClick={onAllPayments}>See all</button></div> : null}
      {recent.map((p) => <RecentPost key={p.id} p={p} name={name} />)}
    </div>
  );
}

/** One payment as a sentence: "You sent Maya ⃃30 pocket money". */
function RecentPost({ p, name }: { p: Payment; name: string }) {
  const st = payState(p, name);
  const who = payerLabel(p, useContext(Me));
  const title = paymentTitle(p);
  const gate = /^Pledge kept: (.*) done$/.exec(title)?.[1];
  const note = p.kind === "ask" ? title.replace(/^Top-up from [^:]*:\s*/, "") : title;
  return (
    <div className="pa-post quiet">
      <Seen name={name} child when={day(p.createdAt)} end={<span className={`pa-chip ${st[0]}`}>{st[1]}</span>} />
      <div className="pa-say">
        {p.kind === "allowance" ? <>{who} <em>sent</em> {name} <Amt n={p.amount} /> <em>pocket money</em></>
          : p.kind === "pledge" ? <>{who} <em>sent</em> <Amt n={p.amount} /> <em>for finishing</em> {gate ?? "a reward"}</>
          : p.kind === "ask" ? <>{who} <em>said yes to</em> <Amt n={p.amount} /> <em>for</em> {note}</>
          : p.kind === "challenge" ? <>{who} <em>sent</em> {name} <Amt n={p.amount} /> <em>of</em> task money <em>·</em> {note.replace(/^Task money:\s*/, "")}</>
          : <>{who} <em>sent</em> {name} <Amt n={p.amount} />{note && !/^From /.test(note) && note !== "Top-up" && note !== "Pocket money" ? <> <em>·</em> {note}</> : null}</>}
      </div>
    </div>
  );
}

/** Uncle Frank's weekly read on the child: something to be proud of, and what is coming up. Always there, never noisy. */
function FrankNote({ name, lessons, saved, next, cap }: { name: string; lessons: number; saved: number; next: Pledge | undefined; cap: Progressed | undefined }) {
  const left = cap?.progress ? Math.max(0, cap.progress.total - cap.progress.done) : null;
  const proud = lessons > 0 ? `${name} has finished ${lessons} ${lessons === 1 ? "lesson" : "lessons"}${saved > 0 ? ` and has ${aed(saved)} put away in jars` : ""}.` : `${name} hasn't started a lesson yet. The first one takes about five minutes.`;
  const coming = next && left !== null ? ` ${left === 1 ? "One lesson" : `${left} lessons`} left in ${next.gateName}, then ${next.reward?.kind === "promise" ? "your promise is due" : next.reward?.kind === "cheer" ? "you get to cheer" : `${aed(next.amount)} comes ${name}'s way`}.` : next ? ` Next up: ${next.gateName}.` : " Set a reward for what's next and I'll keep cheering.";
  return (
    <div className="pa-frank"><img src={FRANK} alt="Uncle Frank" />
      <div className="bub"><b>Uncle Frank · this week</b><p><Txt s={proud + coming} /></p></div>
    </div>
  );
}

function AskCard({ r, name, colour, busy, onDecide }: { r: TopUpRequest; name: string; colour: string; busy: boolean; onDecide: (yes: boolean, amount?: number) => void }) {
  const base = r.amount ?? 10;
  const options = Array.from(new Set([Math.max(5, base - 5), base, base + 5, base + 10])).sort((a, b) => a - b);
  const [amount, setAmount] = useState<number>(base);
  return (
    <article className="pa-post">
      <Seen name={name} child when={day(r.at)} />
      <div className="pa-say"><span className="pa-av sm" style={{ background: colour }}>{name.slice(0, 1).toUpperCase()}</span>{name} <em>asked for</em> {r.amount !== undefined ? <Amt n={r.amount} /> : "money"} <em>for</em> {r.note}</div>
      {r.context && r.context.rules.length ? <AskRules ctx={r.context} amount={amount} /> : null}
      <div className="pa-why">{r.amount !== undefined ? "Change the amount if you like." : `${name} left the amount to you.`}</div>
      <div className="pa-amounts" role="group" aria-label="Amount">{options.map((v) => <button key={v} type="button" className="pa-amt" aria-pressed={amount === v} onClick={() => { setAmount(v); }}>{v}</button>)}</div>
      <div className="pa-acts"><button type="button" className="pa-btn grow" disabled={busy} onClick={() => { onDecide(true, amount); }}>Yes, <Amt n={amount} /></button><button type="button" className="pa-btn ghost" disabled={busy} onClick={() => { onDecide(false); }}>Not now</button></div>
    </article>
  );
}

/** What the family agreed, beside an ask: the rule in words and, for fun money, what's left this month. Context, never a block. */
function AskRules({ ctx, amount }: { ctx: AskContext; amount: number }) {
  const fb = ctx.funBudget;
  const after = fb ? Math.round((fb.remaining - amount) * 100) / 100 : null;
  return (
    <div className="pa-askrules">
      <div className="hd"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 11l3 3 8-8" /><path d="M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9" /></svg>Your family agreed</div>
      {ctx.rules.map((x) => <div key={x.type} className="rl"><b>{x.title}</b><span><Txt s={x.sentence} /></span></div>)}
      {fb ? (
        <div className="fb">
          <div className="pa-row" style={{ justifyContent: "space-between" }}><span className="din"><Amt n={fb.used} /> of <Amt n={fb.budget} /> used</span><b className="din"><Amt n={fb.remaining} /> left</b></div>
          <div className="pa-bar" style={{ ["--c" as string]: "#CE82FF" }}><i style={{ width: `${Math.min(100, Math.round((fb.used / Math.max(1, fb.budget)) * 100))}%` }} /></div>
          <div className="pa-small" style={{ marginTop: 6 }}>{after === null ? "" : after >= 0 ? <>Yes would leave <Amt n={after} /> for the month.</> : <>Yes would go <Amt n={-after} /> over this month's fun money.</>} Counts money sent through Suited this month.</div>
        </div>
      ) : null}
    </div>
  );
}

/** A reward in progress: what the child can see, with the thread's progress on a colour panel. */
function LearnCard({ p, cap, name }: { p: Pledge; cap: Progressed | undefined; name: string }) {
  const done = cap?.progress?.done ?? 0, totalL = cap?.progress?.total ?? 0;
  const left = totalL - done;
  return (
    <article className="pa-post">
      <Seen name={name} child when={`set ${day(p.madeAt).toLowerCase() === "today" ? "today" : day(p.madeAt)}`} />
      <div className="pa-say">{p.reward?.kind === "cheer" ? <>A cheer <em>when {name} finishes</em> {p.gateName}</> : <>{prizeOf(p)} <em>when {name} finishes</em> {p.gateName}</>}</div>
      <Panel colour={panelFor(p.capability)} art={artFor(p)} title={p.gateName} line={totalL ? `${done} of ${totalL} lessons` : "Not started"} done={done} total={totalL} height={136} />
      <div className="pa-why">{totalL ? (left === 1 ? "One lesson to go." : `${left} lessons to go.`) : ""}{p.reward?.kind === "promise" ? " You tap Kept it when you've done it." : p.reward?.kind === "cheer" ? " You send a heart when it's done." : p.autoRelease ? " Sent automatically when it's done." : " You send it with one tap when it's done."}</div>
    </article>
  );
}

function CopyRow({ label, value, copy }: { label: string; value: string; copy: string }) {
  const [done, setDone] = useState(false);
  const go = (): void => {
    const ok = (): void => { setDone(true); setTimeout(() => { setDone(false); }, 1400); };
    try { void navigator.clipboard.writeText(copy).then(ok, ok); } catch { ok(); }
  };
  return <div className="pa-copy"><span><small>{label}</small><Txt s={value} /></span><button type="button" onClick={go}>{done ? "Copied" : "Copy"}</button></div>;
}

/** The simpler Today with parentTodayV2, today's Today without it. */
function TodayChoice({ v2, ...props }: { v2: boolean } & React.ComponentProps<typeof Today>) {
  return v2 ? <TodayV2 {...props} /> : <Today {...props} />;
}

/* ───────────── Today, simpler (feature parentTodayV2) ─────────────
 * Karl, 3 Dec: "a bit cluttered", and it needs good colour. The same cards and words the parent
 * already knows, arranged so one thing needs them at a time:
 * - what the child did comes first (challenge results and progress);
 * - one decision is open; the rest wait in a short "Next" list;
 * - set-up jobs (rules, grade, account, bank) fold into one "Finish setting up" row;
 * - a new topic's offer waits while a real challenge is still going;
 * - task money is blue and rewards are gold, as real card colours;
 * - Frank's note follows what is happening now.
 */

type CallV2 = { key: string; label: string; tone: "task" | "reward" | "ask" | "setup" | "alert"; node: React.ReactNode };

function TodayV2({ view, name, colour, total, how, pending, busy, run, afterSend, say, api, childId, onSetup, stopped, onReapprove, onAllPayments, family, onWriteRules, ch, lib, onGrade, tonight, reportEntry }: { view: CapabilitiesView; name: string; colour: string; total: number; how: How; pending: Mandate | undefined; busy: string | null; run: (k: string, fn: () => Promise<unknown>) => Promise<void>; afterSend: (p: Payment | undefined) => void; say: (m: string, undo?: () => void) => void; api: MoneyApi; childId: string; onSetup: () => void; stopped: boolean; onReapprove: () => void; onAllPayments: () => void; family: FamilyAgreement | null | undefined; onWriteRules: () => void; ch: Challenges; lib: Library; onGrade: (grade: number) => void; tonight?: React.ReactNode; reportEntry?: React.ReactNode }) {
  const [pick, setPick] = useState<string | null>(null);
  const [choresOpen, setChoresOpen] = useState(false);
  const [chorePick, setChorePick] = useState<string | null>(null);
  const reading = view.bank?.status === "active" && !!view.bank.balance && view.bank.matchesAccount !== false;
  const due = (view.pledges ?? []).filter((p) => p.status === "due");
  const asks = (view.requests ?? []).filter((r) => r.status === "pending");
  const toSend = how === "manual" ? (view.payments ?? []).filter((p) => p.status === "due") : [];
  const waiting = (view.payments ?? []).filter((p) => p.status === "sent" && p.parentSaidSentAt);
  const recent = [...(view.payments ?? [])].filter((p) => p.status !== "due").sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 3);
  const weekAgo = Date.now() - 7 * 86_400_000;
  const inThisWeek = (view.payments ?? []).filter((p) => p.status === "confirmed" && new Date(p.createdAt).getTime() > weekAgo).reduce((s, p) => s + p.amount, 0);
  const saved = (view.jars ?? []).reduce((s, j) => s + j.balance, 0);
  const lessons = view.lessonsCompleted ?? view.capabilities.reduce((s, c) => s + (c.progress?.done ?? 0), 0);
  const open = (view.pledges ?? []).filter((p) => p.status === "open");
  const capOf = (p: Pledge): Progressed => progressed(view, p);
  const chv: Challenges = { ...ch, compact: true };
  const moment = challengeMoment(chv);

  // The child's moments that need a decision, most pressing first.
  const calls: CallV2[] = [];
  if (stopped) calls.push({ key: "stopped", label: `Approve ${name}'s new account`, tone: "alert", node: (
    <article className="pa-post">
      <Seen name={name} child={false} end={<span className="pa-chip due">Stopped</span>} />
      <div className="pa-say">Approve {name}'s new account <em>at your bank</em></div>
      <div className="pa-why">Until then, you send payments yourself.</div>
      <div className="pa-acts"><button type="button" className="pa-btn" onClick={onReapprove}>Turn back on</button></div>
    </article>
  ) });
  for (const c of challengeCalls(chv, true)) calls.push({ key: c.key, label: c.label, tone: c.key.startsWith("approve-") ? "task" : c.key.startsWith("failed-") ? "alert" : "task", node: c.node });
  for (const p of due) {
    const c = capOf(p); const tot = c.progress?.total ?? 0;
    calls.push({ key: p.id, label: `${p.gateName}: ${p.reward?.kind === "cheer" ? "a heart" : p.reward?.kind === "promise" ? "your promise" : "the reward"}`, tone: "reward", node: (
      <article className="pa-post">
        <Seen name={name} child when={p.dueAt ? day(p.dueAt) : "just now"} />
        <div className="pa-say"><span className="pa-av sm" style={{ background: colour }}>{name.slice(0, 1).toUpperCase()}</span>{name} <em>finished</em> {p.gateName}</div>
        <Panel colour="#FFC800" art={ART.trophy} title={p.gateName} line={tot ? `${tot} of ${tot} lessons` : "Finished"} done={tot} total={tot} />
        <div className="pa-acts"><button type="button" className="pa-btn" disabled={busy === p.id} onClick={() => void run(p.id, async () => {
          const r = await api.releasePledge(childId, p.id);
          if (r.pledge.reward?.kind === "promise") return `Kept: ${r.pledge.reward.title}`;
          if (r.pledge.reward?.kind === "cheer") return `You sent ${name} a heart`;
          const pays = (await api.payments(childId)).payments;
          afterSend(pays.find((x) => x.id === r.pledge.paymentId));
        })}>{p.reward?.kind === "promise" ? <>Kept it · {prizeOf(p)}</> : p.reward?.kind === "cheer" ? <><HeartIcon size={16} />&nbsp;Send a heart</> : how === "manual" ? <>I'll send <Amt n={p.amount} /></> : <>Send <Amt n={p.amount} /></>}</button>
          <CheerButton p={p} name={name} busy={busy} onCheer={() => void run(`cheer-${p.id}`, async () => { await api.cheer(childId, p.id); return `${name} got your heart`; })} /></div>
      </article>
    ) });
  }
  for (const r of asks) calls.push({ key: r.id, label: `${name} asked: ${r.note}`, tone: "ask", node: <AskCard key={r.id} r={r} name={name} colour={colour} busy={busy === r.id} onDecide={(yes, amount) => void run(r.id, async () => {
    const out = await api.decideRequest(childId, r.id, yes, amount);
    if (!yes) { say(`Told ${name} not now`); return; }
    const pays = (await api.payments(childId)).payments;
    afterSend(pays.find((x) => x.id === out.request.paymentId));
  })} /> });
  for (const p of toSend) calls.push({ key: p.id, label: `Send ${aed(p.amount)}: ${paymentTitle(p)}`, tone: "task", node: <SendCardV2 key={p.id} p={p} view={view} name={name} childId={childId} api={api} busy={busy} run={run} say={say} /> });

  // Set-up jobs: one row until opened.
  const gradeCheck = needsGradeCheck(view);
  const setupStep = needsAccount(view);
  const rulesStep = family !== undefined && (!family || family.version === 0);
  const chores: CallV2[] = [];
  if (setupStep) chores.push({ key: "account", label: `Add ${name}'s account`, tone: "setup", node: (
    <article className="pa-post">
      <div className="pa-say">Add {name}'s <em>account</em></div>
      <div className="pa-why">So pocket money and rewards go straight to {name}.</div>
      <div className="pa-acts"><button type="button" className="pa-btn" onClick={onSetup}>Add {name}'s account</button></div>
    </article>
  ) });
  if (pending) chores.push({ key: "pending", label: "Approve automatic payments at your bank", tone: "setup", node: (
    <article className="pa-post">
      <div className="pa-say">Finish approving <em>automatic payments</em></div>
      <div className="pa-why"><Txt s={`Up to ${aed(pending.limits.maxPerPayment)} a payment, ${aed(pending.limits.maxPerWeek)} a week.`} /></div>
      <div className="pa-acts"><a className="pa-btn grow" href={pending.authorisationUrl} target="_blank" rel="noreferrer">Approve at my bank</a>
        <button type="button" className="pa-btn ghost" disabled={busy === "mandate"} onClick={() => void run("mandate", async () => { await api.cancelMandate(pending.id); return "Cancelled. Check the account in Settings, then try again"; })}>Cancel</button></div>
    </article>
  ) });
  if (gradeCheck && view.grade) chores.push({ key: "grade", label: `Check ${name}'s grade`, tone: "setup", node: <GradeEditor name={name} grade={view.grade.current} busy={busy === "grade"} onSet={onGrade} check /> });
  if (rulesStep) chores.push({ key: "rules", label: "Agree your family's money rules", tone: "setup", node: (
    <article className="pa-post">
      <div className="pa-say">Agree your family's <em>money rules</em></div>
      <div className="pa-why">Agree them once with {name}. Every ask then shows what you all said.</div>
      <div className="pa-acts"><button type="button" className="pa-btn" disabled={busy === "rules"} onClick={onWriteRules}>Write our rules</button></div>
    </article>
  ) });

  const current = calls.find((c) => c.key === pick) ?? calls[0];
  const rest = calls.filter((c) => c !== current);
  const chore = chores.find((c) => c.key === chorePick) ?? chores[0];
  const otherChores = chores.filter((c) => c !== chore);

  return (
    <div className="pa-v2 pa-v2-today">
      <div className="pa-v2-main pa-stack">
      <div className="pa-hero">
        <img className="art" src={ART.coins} alt="" />
        <div className="lbl">{reading && view.bank?.balance ? `In ${name}'s bank account · ${ago(view.bank.balance.asOf)}` : `${name}'s money`}</div>
        <div className="num"><Amt n={reading && view.bank?.balance ? view.bank.balance.amount : total} /></div>
        <div className="pills">
          <span className="pill"><Amt n={Math.round(inThisWeek)} plus />&nbsp;this week</span>
          <span className="pill"><Amt n={Math.round(saved)} />&nbsp;saved</span>
          <span className="pill">{lessons} {lessons === 1 ? "lesson" : "lessons"}</span>
        </div>
        {view.simulated ? <SimulatedNote /> : null}
        <div className="pa-trust"><Lock />You set the limits · Stop any time</div>
      </div>

      <JustOnCard ch={chv} />
      {view.grade?.notice ? <GradeNoticeCard notice={view.grade.notice} name={name} busy={busy === "grade-notice"} onSeen={() => void run("grade-notice", async () => { await api.seeGradeNotice(childId); })} /> : null}
      <ChallengeFeed ch={chv} />
      <LibraryCalls lib={lib} />
      <LibraryFeed lib={lib} />
      <LibraryEntryCard lib={lib} quiet={calls.length > 0 || lib.count > 0} />

      {current ? (
        <>
          <div className="pa-section"><span>Your call{calls.length > 1 ? ` · ${calls.length}` : ""}</span></div>
          <div key={current.key} className={`pa-v2-call tone-${current.tone}`}>{current.node}</div>
        </>
      ) : null}

      {tonight}


      </div>
      <div className="pa-v2-side pa-stack">
      {rest.length ? (
        <div className="pa-card pa-v2-next" role="list" aria-label="Next">
          <span className="pa-eyebrow">Next</span>
          {rest.map((c) => (
            <button key={c.key} type="button" role="listitem" className="pa-v2-row" onClick={() => { setPick(c.key); window.scrollTo({ top: 0, behavior: reduceMotion() ? "auto" : "smooth" }); }}>
              <i className={`dot tone-${c.tone}`} aria-hidden="true" /><span className="pa-grow"><Txt s={c.label} /></span><Chevron />
            </button>
          ))}
        </div>
      ) : null}
      {chores.length ? (
        choresOpen && chore ? (
          <>
            <div className="pa-section"><span>Finish setting up</span><button type="button" onClick={() => { setChoresOpen(false); }}>Later</button></div>
            <div key={chore.key} className="pa-v2-call tone-setup">{chore.node}</div>
            {otherChores.length ? (
              <div className="pa-card pa-v2-next" role="list" aria-label="Also to set up">
                {otherChores.map((c) => <button key={c.key} type="button" role="listitem" className="pa-v2-row" onClick={() => { setChorePick(c.key); }}><i className="dot tone-setup" aria-hidden="true" /><span className="pa-grow">{c.label}</span><Chevron /></button>)}
              </div>
            ) : null}
          </>
        ) : (
          <button type="button" className="pa-card pa-v2-setup" onClick={() => { setChoresOpen(true); }}>
            <span className="tile" aria-hidden="true"><img src={ART.key} alt="" /></span>
            <span className="pa-grow"><b>Finish setting up</b><small>{chores.length === 1 ? chores[0]?.label : `${chores.length} quick things · ${chores.map((c) => c.label.replace(/^(Add|Check|Agree|Approve) /, "")).slice(0, 2).join(", ")}${chores.length > 2 ? "…" : ""}`}</small></span>
            <Chevron />
          </button>
        )
      ) : null}
      {!current && !chores.length && !moment && !ch.justOn ? (
        <div className="pa-card pa-done"><img src={FRANK} alt="Frank" /><div className="pa-h2">All caught up</div><div className="pa-muted" style={{ marginTop: 4 }}>We'll tell you when {name} finishes something.</div></div>
      ) : null}

      {waiting.length ? <div className="pa-card"><div className="pa-small"><Txt s={`${reading ? `Waiting for it to land in ${name}'s account` : `Waiting for ${name} to confirm`}: ${waiting.map((p) => aed(p.amount)).join(", ")}`} /></div></div> : null}

      {reportEntry}

      <FrankNoteV2 name={name} moment={moment} lessons={lessons} saved={saved} next={open[0]} cap={open[0] ? capOf(open[0]) : undefined} />

      {open.length ? <div className="pa-section"><span>Learning to earning</span></div> : null}
      {open.slice(0, 1).map((p) => <LearnCard key={p.id} p={p} cap={capOf(p)} name={name} />)}

      {recent.length ? <div className="pa-section"><span>Recent</span><button type="button" onClick={onAllPayments}>See all</button></div> : null}
      {recent.map((p) => <RecentPost key={p.id} p={p} name={name} />)}
      </div>
    </div>
  );
}

const Chevron = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>;

/** Frank speaks to what is happening now: a result to cheer, a plan to look at, a shop under way. Otherwise the week. */
function FrankNoteV2({ name, moment, lessons, saved, next, cap }: { name: string; moment: ChallengeMoment | null; lessons: number; saved: number; next: Pledge | undefined; cap: Progressed | undefined }) {
  let line: string | null = null;
  if (moment?.kind === "result") line = `${name} planned ${aed(moment.planned)} and spent ${aed(moment.spent)} on ${moment.task}. ${moment.head} A cheer from you closes it.`;
  else if (moment?.kind === "plan") line = `${name}'s plan for ${moment.task} is in: ${aed(moment.total)}. Have a look when you can. Nothing moves until you say yes.`;
  else if (moment?.kind === "shopping") line = moment.till ? `You're paying at the till for ${moment.task}. ${name} leads the shop from the list.` : `${name} is shopping for ${moment.task}. The receipt comes back to you.`;
  else if (moment?.kind === "learning") line = `${moment.left === 1 ? "One lesson" : `${moment.left} lessons`} left in ${moment.topic}, then ${name} plans ${moment.task}.`;
  else if (moment?.kind === "planning") line = `${name} is planning ${moment.task}. You'll see the list before any money moves.`;
  if (line) {
    return <div className="pa-frank"><img src={FRANK} alt="Uncle Frank" /><div className="bub"><b>Uncle Frank · now</b><p><Txt s={line} /></p></div></div>;
  }
  return <FrankNote name={name} lessons={lessons} saved={saved} next={next} cap={cap} />;
}

/**
 * A payment the parent sends. With "Approve each payment" (the payments side says approvesEach), their bank
 * opens with everything filled in and they only confirm; otherwise they copy the details into their banking app.
 */
function SendCardV2({ p, view, name, childId, api, busy, run, say }: { p: Payment; view: CapabilitiesView; name: string; childId: string; api: MoneyApi; busy: string | null; run: (k: string, fn: () => Promise<unknown>) => Promise<void>; say: (m: string) => void }) {
  const inBank = !!view.setup?.approvesEach && approveEachPicked(childId);
  const [copying, setCopying] = useState(!inBank);
  const [bank, setBank] = useState<BankApproval | null>(null);
  const openBank = (): void => void run(`bank-${p.id}`, async () => {
    const b = await api.bankApproval(childId, p.id);
    if (!b.available) { setCopying(true); return "Approving in your bank isn't available for this payment. Copy the details instead"; }
    if (b.simulated) { setBank(b); return; }
    const r = await api.approveInBank(childId, p.id);
    if (r.authUrl) { window.open(r.authUrl, "_blank", "noopener"); return "Your bank has opened in a new tab. Confirm there, then come back."; }
  });
  return (
    <article className="pa-post">
      <Seen name={name} child={false} when="Waiting for you" />
      <div className="pa-say">Send <Amt n={p.amount} /> <em>to</em> {name}</div>
      <div className="pa-why">{paymentTitle(p)}.</div>
      {copying ? (
        <>
          {view.payee ? <CopyRow label={`To · ${view.payee.label}`} value={`Account ending ${view.payee.last4}`} copy={view.payee.last4} /> : null}
          <CopyRow label="Amount" value={aed(p.amount)} copy={p.amount.toFixed(2)} />
          <CopyRow label="Reference" value={`Suited ${paymentTitle(p)}`.slice(0, 34)} copy={`Suited ${paymentTitle(p)}`.slice(0, 34)} />
          <div className="pa-acts"><button type="button" className="pa-btn block" disabled={busy === p.id} onClick={() => void run(p.id, async () => { const r = await api.markSent(childId, p.id); return r.payment.status === "confirmed" ? `${name} already said it arrived` : `Thanks. ${name} will confirm when it lands`; })}>I've sent it</button></div>
          {inBank ? <div className="pa-links"><button type="button" className="pa-link" onClick={() => { setCopying(false); }}>Approve in my bank instead</button></div> : null}
        </>
      ) : (
        <>
          <div className="pa-acts"><button type="button" className="pa-btn block" disabled={busy === `bank-${p.id}`} onClick={openBank}>Approve in my bank</button></div>
          <div className="pa-links"><button type="button" className="pa-link quiet" onClick={() => { setCopying(true); }}>I'll send it myself</button></div>
        </>
      )}
      {bank ? <BankSheet bank={bank} busy={busy === `confirm-${p.id}`} onCancel={() => { setBank(null); say("Cancelled. Nothing was sent"); }} onConfirm={() => void run(`confirm-${p.id}`, async () => {
        const r = await api.approveInBank(childId, p.id);
        setBank(null);
        return r.payment.status === "confirmed" ? `${aed(p.amount)} sent to ${name}` : `${aed(p.amount)} on its way to ${name}`;
      })} /> : null}
    </article>
  );
}

/** The parent's choice between approving each payment in their bank and copying the details. Kept on this device. */
const approveEachKey = (childId: string): string => `pa.approveEach.${childId}`;
function approveEachPicked(childId: string): boolean {
  try { return localStorage.getItem(approveEachKey(childId)) !== "no"; } catch { return true; }
}
function setApproveEach(childId: string, on: boolean): void {
  try { localStorage.setItem(approveEachKey(childId), on ? "yes" : "no"); } catch { /* private mode: the default stays */ }
}

/**
 * The parent's bank, as it opens with the payment filled in (the approved prototype's screen). Shown only while the
 * provider is simulated; with the real provider the bank's own page opens instead.
 */
function BankSheet({ bank, busy, onCancel, onConfirm }: { bank: BankApproval; busy: boolean; onCancel: () => void; onConfirm: () => void }) {
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => { btn.current?.focus(); }, []);
  const f = bank.prefill;
  // Above everything: a card's rise animation would otherwise trap a fixed layer inside it.
  const host = typeof document !== "undefined" ? document.querySelector(".pa") ?? document.body : null;
  if (!host) return null;
  return createPortal(
    <div className="pa-bank" role="dialog" aria-modal="true" aria-label="Your bank">
      <div className="pa-bank-bar"><span>Your bank</span><small>Payment request from Suited</small></div>
      <div className="body">
        <div className="hd">Confirm this payment</div>
        <div className="box">
          <div><span>Pay</span><b className="din"><Amt n={f.amount} /></b></div>
          <div><span>To</span><b>{f.to}{f.accountEnding ? ` · ending ${f.accountEnding}` : ""}</b></div>
          <div><span>Reference</span><b>{f.reference}</b></div>
          <div><span>From</span><b>Your current account</b></div>
        </div>
        <div className="faceid" aria-hidden="true"><svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M9 9v1M15 9v1M12 9v4h-1M9 16c1.5 1.2 4.5 1.2 6 0" /></svg></div>
        <button ref={btn} type="button" className="approve" disabled={busy} onClick={onConfirm}>{busy ? "Confirming…" : "Confirm with Face ID"}</button>
        <button type="button" className="cancel" onClick={onCancel}>Cancel</button>
        {bank.simulated ? <div className="sim"><SimulatedNote /></div> : null}
      </div>
    </div>,
    host,
  );
}

/** "Suited Money is ready": once per child, when money can reach them (the approved first-time moment). */
function ReadyMoment({ name, view, onClose }: { name: string; view: CapabilitiesView; onClose: () => void }) {
  const pieces = useMemo(() => Array.from({ length: reduceMotion() ? 0 : 40 }, (_, i) => ({ left: Math.random() * 100, delay: Math.random() * 0.5, dur: 1.4 + Math.random(), colour: ["#FFC800", "#1CB0F6", "#FF9600", "#CE82FF", "#FFFFFF"][i % 5] })), []);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => { btn.current?.focus(); }, []);
  const r = refer(name, view.pronoun);
  const a = view.allowance;
  const when = a?.next.on ? new Date(a.next.on).toLocaleDateString("en-GB", { weekday: "long" }) : null;
  const line = a ? `${name}'s first pocket money arrives${when ? ` on ${when}` : " soon"}. I'll help ${r.them} decide what goes in ${r.their} jars.` : `Set ${name}'s pocket money from Give, and I'll help ${r.them} decide what goes in ${r.their} jars.`;
  return (
    <div className="pa-celebrate" role="dialog" aria-label="Suited Money is ready">
      <div className="pa-confetti">{pieces.map((p, i) => <i key={i} style={{ left: `${p.left}%`, background: p.colour, animationDelay: `${p.delay}s`, animationDuration: `${p.dur}s` }} />)}</div>
      <div className="inner">
        <img className="coin" src={ART.trophy} alt="" />
        <div className="big">Suited Money is ready</div>
        <div className="pa-says"><img src={FRANK} alt="Frank" /><div className="bub"><b>Frank</b>{line}</div></div>
        <button ref={btn} type="button" className="pa-btn ghost" style={{ marginTop: 8 }} onClick={onClose}>Done</button>
      </div>
    </div>
  );
}

/** Money can reach the child: the account and the bank permission where the payments side uses them, else pocket money set. */
function moneyReady(view: CapabilitiesView, mine: Mandate[]): boolean {
  const s = view.setup;
  if (!s) return false;
  if (s.acceptsAccounts && !view.payee) return false;
  if (s.automatic) return mine.some((m) => m.status === "active");
  return !!view.allowance;
}
const readyKey = (childId: string): string => `pa.ready.${childId}`;
function readySeen(childId: string): boolean { try { return localStorage.getItem(readyKey(childId)) !== null; } catch { return true; } }
function markReadySeen(childId: string): void { try { localStorage.setItem(readyKey(childId), new Date().toISOString()); } catch { /* private mode: shows again next time */ } }

/** Settings, simpler: one row per area, opened one at a time. Without parentTodayV2 the cards show as before. */
function Fold({ on, id, open, setOpen, tile, art, title, status, children }: { on: boolean; id: string; open: string | null; setOpen: (id: string | null) => void; tile: string; art: string; title: string; status: React.ReactNode; children: React.ReactNode }) {
  if (!on) return <>{children}</>;
  const isOpen = open === id;
  return (
    <div className={`pa-fold${isOpen ? " open" : ""}`}>
      <button type="button" className="pa-fold-row" aria-expanded={isOpen} onClick={() => { setOpen(isOpen ? null : id); }}>
        <span className="tile" style={{ background: tile }} aria-hidden="true"><img src={art} alt="" /></span>
        <span className="pa-grow"><b>{title}</b><small>{status}</small></span>
        <Chevron />
      </button>
      {isOpen ? <div className="pa-fold-body">{children}</div> : null}
    </div>
  );
}


/* ───────────── Money ───────────── */

function Money({ v2 = false, view, name, colour, total, how, paused, flying, onSend, onPocket, story }: { v2?: boolean; view: CapabilitiesView; name: string; colour: string; total: number; how: How; paused: boolean; flying: number; onSend: () => void; onPocket: () => void; story?: React.ReactNode }) {
  const a = view.allowance ?? null;
  const pays = [...(view.payments ?? [])];
  const jars = [{ id: "spend", name: "Spend", balance: view.account?.balance ?? 0, target: undefined as number | undefined }, ...(view.jars ?? []).map((j) => ({ id: j.id, name: j.name, balance: j.balance, target: j.target }))];
  const max = Math.max(1, ...jars.map((j) => j.target ?? j.balance));
  const coin = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!flying || !coin.current) return;
    // Restart the flight: drop the class, force a reflow, add it back.
    coin.current.classList.remove("go"); coin.current.getBoundingClientRect(); coin.current.classList.add("go");
  }, [flying]);
  const chip = how === "auto" ? ["ok", "Automatic"] : paused ? ["off", "Paused"] : ["wait", "You send it"];
  const [allPays, setAllPays] = useState(false);
  if (v2) {
    const shown = allPays ? pays : pays.slice(0, 4);
    return (
      <div className="pa-stack pa-v2 pa-v2-money">
        <h1 className="pa-h1" style={{ padding: "4px 4px 0" }}>Money</h1>
        {story}
        <div className="pa-card pa-v2-flow">
          <div className="pa-row" style={{ justifyContent: "space-between" }}><span className="pa-eyebrow">How money reaches {name}</span><span className={`pa-chip ${chip[0]}`}>{chip[1]}</span></div>
          <div className="pa-flow">
            <div className="pa-node"><div className="bubble" style={{ background: "#111A14" }}>You</div>Your bank</div>
            <div className="pa-track"><div className="pa-coin" ref={coin}><Dirham /></div></div>
            <div className="pa-node"><div className="bubble" style={{ background: colour }}>{name.slice(0, 1)}</div>{view.payee ? view.payee.label : `${name}'s account`}</div>
          </div>
          {view.simulated ? <div style={{ textAlign: "center", marginBottom: 10 }}><SimulatedNote /></div> : null}
          <button type="button" className="pa-btn block" onClick={onSend}>Send money</button>
        </div>
        <button type="button" className="pa-v2-pocket" onClick={onPocket}>
          <span className="tile" aria-hidden="true"><img src={ART.coins} alt="" /></span>
          <span className="pa-grow"><b>Pocket money</b><small>{a ? <Txt s={`${aed(a.amount)} ${allowanceWhen(a)}`} /> : "Not set yet"}</small></span>
          <span className="go">{a ? "Change" : "Set up"}</span>
        </button>
        <div className="pa-section"><span>{name}'s jars</span><small><Amt n={total} /></small></div>
        <div className="pa-v2-jars">
          {jars.map((j, i) => {
            const pct = Math.min(100, Math.round((j.balance / (j.target ?? max)) * 100));
            const c = i === 0 ? "#1CB0F6" : JAR_COLOURS[(i - 1) % JAR_COLOURS.length] ?? "#FF9600";
            return <div key={j.id} className="pa-v2-jar" style={{ background: c }}><b>{j.name}</b><span className="din"><Amt n={j.balance} />{j.target ? <small> of <Amt n={j.target} /></small> : null}</span>{j.target ? <i className="bar"><i style={{ width: `${pct}%` }} /></i> : null}</div>;
          })}
        </div>
        <div className="pa-small" style={{ padding: "0 4px" }}>{name} decides what goes where. {view.account?.source === "suited-record" ? "Suited's record, not a bank balance." : "Read from the bank."}</div>
        <div className="pa-card">
          <div className="pa-h2" style={{ marginBottom: 4 }}>Payments</div>
          {shown.map((p) => <PayRow key={p.id} p={p} name={name} />)}
          {pays.length === 0 ? <div className="pa-muted" style={{ paddingTop: 8 }}>Nothing yet.</div> : null}
          {pays.length > 4 && !allPays ? <button type="button" className="pa-link" onClick={() => { setAllPays(true); }}>See all {pays.length}</button> : null}
        </div>
      </div>
    );
  }
  return (
    <div className="pa-stack">
      <h1 className="pa-h1" style={{ padding: "4px 4px 0" }}>Money</h1>
      {story}
      <div className="pa-card">
        <div className="pa-row" style={{ justifyContent: "space-between" }}><span className="pa-eyebrow">How money reaches {name}</span><span className={`pa-chip ${chip[0]}`}>{chip[1]}</span></div>
        <div className="pa-flow">
          <div className="pa-node"><div className="bubble" style={{ background: "#111A14" }}>You</div>Your bank</div>
          <div className="pa-track"><div className="pa-coin" ref={coin}><Dirham /></div></div>
          <div className="pa-node"><div className="bubble" style={{ background: colour }}>{name.slice(0, 1)}</div>{view.payee ? view.payee.label : `${name}'s account`}</div>
        </div>
        <div className="pa-muted" style={{ textAlign: "center" }}>{how === "auto" ? "Bank to bank, within the limits you approved." : `You send from your banking app; ${name} confirms when it lands.`}</div>
        {view.simulated ? <div style={{ textAlign: "center", marginTop: 10 }}><SimulatedNote /></div> : null}
        <button type="button" className="pa-btn block" style={{ marginTop: 14 }} onClick={onSend}>Send money</button>
      </div>
      <div className="pa-card">
        <div className="pa-row" style={{ justifyContent: "space-between" }}><div className="pa-h2">{name}'s jars</div><b className="din" style={{ fontSize: 18 }}><Amt n={total} /></b></div>
        <div className="pa-muted" style={{ marginBottom: 6 }}>{name} decides what goes where. {view.account?.source === "suited-record" ? "Suited's record, not a bank balance." : "Read from the bank."}</div>
        {jars.map((j, i) => {
          const pct = Math.min(100, Math.round((j.balance / (j.target ?? max)) * 100));
          return <div key={j.id} className="pa-jar"><span>{j.name}{j.target ? ` · ${pct}%` : ""}</span><b><Amt n={j.balance} /></b><div className="bar"><i style={{ width: `${pct}%`, background: i === 0 ? "#1CB0F6" : JAR_COLOURS[(i - 1) % JAR_COLOURS.length] }} /></div></div>;
        })}
      </div>
      <div className="pa-card"><div className="pa-row">
        <div className="pa-lrow" style={{ padding: 0, border: 0 }}><div className="ic" style={{ background: "#FFC800" }}><img src={ART.coins} alt="" /></div></div>
        <div className="pa-grow"><b className="din" style={{ fontSize: 16 }}>Pocket money</b><div className="pa-muted">{a ? <Txt s={`${aed(a.amount)} ${allowanceWhen(a)}${how === "auto" ? ", sent automatically" : ", you send it"}`} /> : "Not set yet"}</div></div>
        <button type="button" className="pa-btn ghost small" onClick={onPocket}>{a ? "Change" : "Set up"}</button></div></div>
      <div className="pa-card">
        <div className="pa-h2" style={{ marginBottom: 4 }}>Payments</div>
        {pays.map((p) => <PayRow key={p.id} p={p} name={name} />)}
        {pays.length === 0 ? <div className="pa-muted" style={{ paddingTop: 8 }}>No payments yet. Pocket money, rewards and anything you send appear here.</div> : null}
      </div>
    </div>
  );
}

/** The parent's words for where a payment is, and its chip colour. */
function payState(p: Payment, name: string): [string, string] {
  return p.status === "confirmed" ? ["ok", "Arrived"] : p.status === "failed" ? ["bad", "Didn't go through"] : p.status === "sent" ? (p.parentSaidSentAt ? ["wait", `Waiting for ${name}`] : ["way", "On its way"]) : p.status === "detected" ? ["way", "Seen at your bank"] : ["due", "Due"];
}

function PayRow({ p, name }: { p: Payment; name: string }) {
  const st = payState(p, name);
  const who = payerLabel(p, useContext(Me));
  const [art, bg] = p.kind === "pledge" ? [ART.trophy, "#FFC800"] : p.kind === "allowance" ? [ART.coins, "#58CC02"] : [ART.gift, "#1CB0F6"];
  return (
    <div className="pa-lrow"><div className="ic" style={{ background: bg }}><img src={art} alt="" /></div>
      <div className="pa-grow"><b>{paymentTitle(p)}</b><small>{who === "You" ? "You sent it" : `From ${who}`} · {day(p.createdAt)}{p.status === "failed" && p.failureReason ? ` · ${p.failureReason}` : ""}</small></div>
      <div style={{ display: "grid", justifyItems: "end", gap: 4 }}><span className="amt"><Amt n={p.amount} plus /></span><span className={`pa-chip ${st[0]}`}>{st[1]}</span></div>
    </div>
  );
}

/* ───────────── Rewards ───────────── */

/** The reward itself, set apart from what it's for: a green pill for money, a yellow one for a promise. */
function Prize({ p }: { p: Pledge }) {
  const promise = p.reward?.kind === "promise";
  if (p.reward?.kind === "cheer") return <span className="pa-prize cheer"><HeartIcon /><span className="t">A cheer</span></span>;
  return (
    <span className={`pa-prize ${promise ? "promise" : "money"}`}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="8" width="18" height="5" rx="1" /><path d="M5 13v7h14v-7M12 8v12M12 8S10.5 3.5 8 4.5 9 8 12 8zm0 0s1.5-4.5 4-3.5S15 8 12 8z" /></svg>
      <span className="t">{promise && p.reward?.kind === "promise" ? p.reward.title : <Amt n={p.amount} />}</span>
    </span>
  );
}

/** "Sent automatically when finished", or what happens next for this reward. */
function rewardLine(p: Pledge): string {
  if (p.reward?.kind === "cheer") return p.status === "paid" ? "You cheered" : p.status === "due" ? "Finished. Send your heart from Today" : "You send a heart when finished";
  return p.status === "paid" ? (p.reward?.kind === "promise" ? "Kept" : "Sent") : p.status === "due" ? "Finished. It's on Today for you" : p.reward?.kind === "promise" ? "You tap Kept it when you've done it" : p.autoRelease ? "Sent automatically when finished" : "You send it with one tap when finished";
}

function Rewards({ view, name, onNew, onOpen, extra }: { view: CapabilitiesView; name: string; onNew: () => void; onOpen: (id: string) => void; extra?: React.ReactNode }) {
  const all = (view.pledges ?? []).filter((p) => p.status !== "cancelled");
  const working = all.filter((p) => p.status === "open" || p.status === "due");
  const finished = all.filter((p) => p.status === "paid");
  const [seg, setSeg] = useState<"working" | "finished">("working");
  const list = seg === "working" ? working : finished;
  const capOf = (p: Pledge): Progressed => progressed(view, p);
  return (
    <div className="pa-stack">
      <div className="pa-row" style={{ justifyContent: "space-between", padding: "4px 4px 0" }}><h1 className="pa-h1">Rewards</h1><button type="button" className="pa-btn small" onClick={onNew}>New reward</button></div>
      {all.length ? (
        <div className="pa-segs" role="group" aria-label="Show">
          <button type="button" className="pa-seg" aria-pressed={seg === "working"} onClick={() => { setSeg("working"); }}>Working on · {working.length}</button>
          <button type="button" className="pa-seg" aria-pressed={seg === "finished"} onClick={() => { setSeg("finished"); }}>Finished · {finished.length}</button>
        </div>
      ) : null}
      {list.map((p) => {
        const c = capOf(p); const done = c.progress?.done ?? 0, tot = c.progress?.total ?? 0;
        return (
          <button key={p.id} type="button" className="pa-reward" onClick={() => { onOpen(p.id); }}>
            <div className="sw" style={{ background: panelFor(p.capability) }}><img src={artFor(p)} alt="" /><span>{p.status === "open" ? `${done}/${tot || "?"}` : "✓"}</span></div>
            <div className="pa-grow"><div className="pa-say">{p.gateName}</div><Prize p={p} /><small>{rewardLine(p)}{p.goal && view.grade && p.goal.grade !== view.grade.current ? ` · Grade ${p.goal.grade}` : ""}</small></div>
            <svg className="chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>
          </button>
        );
      })}
      {all.length === 0 ? <div className="pa-card pa-muted">No rewards yet. Pick something {name} is learning and promise something for finishing it.</div>
        : list.length === 0 ? <div className="pa-card pa-muted">{seg === "working" ? `Nothing in progress. Tap New reward to give ${name} something to work towards.` : "Nothing finished yet. Kept promises and sent rewards show up here."}</div> : null}
      {working.length > 0 ? <div className="pa-frank" style={{ marginTop: 4 }}><img src={FRANK} alt="Uncle Frank" /><div className="bub"><b>Tip from Frank</b><p>One reward per subject works best. Too many at once and none of them feel special.</p></div></div> : null}
      {extra}
    </div>
  );
}

/** Cheer: a heart for something the child finished, no money involved. Each grown-up sends one. A cheer-only reward's own button is already the heart. */
function CheerButton({ p, name, busy, onCheer }: { p: Pledge; name: string; busy: string | null; onCheer: () => void }) {
  if (p.reward?.kind === "cheer") return null;
  const done = !!p.cheeredByMe;
  return (
    <button type="button" className="pa-cheer" aria-pressed={done} disabled={done || busy === `cheer-${p.id}`} onClick={onCheer} aria-label={done ? `You sent ${name} a heart` : `Send ${name} a heart`}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" /></svg>
      {done ? "Cheered" : "Cheer"}
    </button>
  );
}

/** One reward, as the child sees it, with the parent's way out while it's still open. */
function RewardDetail({ view, name, id, guardianLabel, busy, onClose, onCancel, onCheer }: { view: CapabilitiesView; name: string; id: string; guardianLabel: string; busy: string | null; onClose: () => void; onCancel: (id: string) => void; onCheer: (id: string) => void }) {
  const p = (view.pledges ?? []).find((x) => x.id === id);
  if (!p) return null;
  const c = progressed(view, p);
  const done = c.progress?.done ?? 0, tot = c.progress?.total ?? 0;
  const who = guardianLabel.includes("@") ? "You" : guardianLabel;
  return (
    <Sheet onClose={onClose}>
      <h3 className="c">What {name} sees</h3>
      <div className="pa-muted c">In {name}'s Money tab</div>
      <div className="pa-kidcard">
        <div className="e">{p.reward?.kind === "cheer" ? `${who === "You" ? "You'll" : `${who} will`} cheer` : `${who} promised`}</div>
        <div className="n">{p.reward?.kind === "promise" ? p.reward.title : p.reward?.kind === "cheer" ? <span className="pa-heartline"><HeartIcon size={28} /> A heart from {who === "You" ? "you" : who}</span> : <Amt n={p.amount} />}</div>
        <div className="w">when you finish {p.gateName}{tot ? ` · ${done} of ${tot}` : ""}</div>
        {tot ? <div className="pa-dots">{Array.from({ length: Math.min(tot, 12) }, (_, i) => <i key={i} className={i < Math.round((done / tot) * Math.min(tot, 12)) ? "on" : ""} />)}</div> : null}
      </div>
      <div className="pa-muted c">{rewardLine(p)}.</div>
      {(p.status === "due" || p.status === "paid") && p.reward?.kind !== "cheer" ? (
        <div className="pa-row" style={{ justifyContent: "center", marginTop: 14 }}><CheerButton p={p} name={name} busy={busy} onCheer={() => { onCheer(p.id); }} /></div>
      ) : null}
      {p.status === "open" ? <button type="button" className="pa-btn danger block" style={{ marginTop: 16 }} disabled={busy === `cancel-${p.id}`} onClick={() => { onCancel(p.id); }}>Cancel this reward</button> : null}
      <button type="button" className="pa-btn ghost block" style={{ marginTop: 8 }} onClick={onClose}>Done</button>
    </Sheet>
  );
}

/* ───────────── Settings ───────────── */

/**
 * The child's real balance: read-only access at the child's bank, approved once by the account holder.
 * Suited can never move money with it. Shows the balance on Today and spots money landing.
 */
function BankBalance({ view, name, api, childId, busy, run }: { view: CapabilitiesView; name: string; api: MoneyApi; childId: string; busy: string | null; run: (k: string, fn: () => Promise<unknown>) => Promise<void> }) {
  const [banks, setBanks] = useState<Bank[] | null>(null);
  const [bankId, setBankId] = useState("");
  const [open, setOpen] = useState(false);
  const bank = view.bank ?? null;
  const live = bank && (bank.status === "active" || bank.status === "pending");
  useEffect(() => {
    if (!open || banks) return;
    void api.banks().then((r) => { setBanks(r.banks); if (r.banks.length === 1 && r.banks[0]) setBankId(r.banks[0].id); }).catch(() => { setBanks([]); });
  }, [open, banks, api]);
  const until = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");
  return (
    <div className="pa-card">
      <span className="pa-eyebrow">{name}'s real balance</span>
      {bank?.status === "active" && bank.matchesAccount === false && !open ? (
        <>
          <div className="pa-check warn"><b>We're looking at the wrong account</b><span>We send {name}'s money to the account ending {view.payee?.last4}, but when you approved at your bank you let us see the account ending {bank.balance?.last4 ?? "in other digits"}. Payments still work. To show {name}'s real balance, approve again and tick the account ending {view.payee?.last4}.</span></div>
          <div className="pa-row" style={{ gap: 8, marginTop: 12 }}>
            <button type="button" className="pa-btn small" onClick={() => { setOpen(true); }}>Share the right account</button>
            <button type="button" className="pa-btn ghost small" disabled={busy === "bank"} onClick={() => void run("bank", async () => { await api.stopBankRead(childId); return `Stopped reading. Remove the access for good in your banking app.`; })}>Stop reading</button>
          </div>
        </>
      ) : bank?.status === "active" ? (
        <>
          <div className="pa-row" style={{ marginTop: 8 }}>
            <div className="pa-grow"><b className="din" style={{ fontSize: 15 }}>{bank.balance ? <Amt n={bank.balance.amount} /> : "Reading…"}</b>
              <div className="pa-small">{bank.bankName ?? "Bank"}{bank.balance ? ` · ending ${bank.balance.last4} · ${ago(bank.balance.asOf)}` : ""}{bank.expiresAt ? ` · until ${until(bank.expiresAt)}` : ""}</div></div>
            <span className="pa-chip ok">Read-only</span>
          </div>
          <button type="button" className="pa-btn ghost small" style={{ marginTop: 12 }} disabled={busy === "bank"} onClick={() => void run("bank", async () => { await api.stopBankRead(childId); return `Stopped reading ${name}'s balance. Remove the access for good in your banking app.`; })}>Stop reading</button>
        </>
      ) : bank?.status === "pending" && !open ? (
        <>
          <div className="pa-muted" style={{ marginTop: 6 }}>Waiting for {name}'s bank. Approve in the tab that opened; this updates by itself.</div>
          <button type="button" className="pa-btn ghost small" style={{ marginTop: 10 }} onClick={() => { setOpen(true); }}>Start again</button>
        </>
      ) : !open ? (
        <>
          <div className="pa-muted" style={{ marginTop: 6 }}>Show {name}'s real bank balance here and in {name}'s app, and know the moment money lands, with nothing to check. Read-only: Suited can never move money with it.</div>
          <button type="button" className="pa-btn block" style={{ marginTop: 12 }} onClick={() => { setOpen(true); }}>Connect {name}'s bank</button>
        </>
      ) : (
        <>
          <div className="pa-muted" style={{ marginTop: 6 }}>Choose {name}'s bank. You'll approve read-only access there, once.</div>
          <div className="pa-banks" role="radiogroup" aria-label="Bank">
            {banks === null ? <div className="pa-small">Loading banks…</div> : banks.length === 0 ? <div className="pa-small">No banks are available right now.</div>
              : banks.map((b) => <button key={b.id} type="button" role="radio" aria-checked={bankId === b.id} className="pa-choice" onClick={() => { setBankId(b.id); }}><div className="pa-grow"><b>{b.name}</b></div></button>)}
          </div>
          <div className="pa-small" style={{ marginTop: 10 }}>Your bank receives the email you signed in to Suited with, so it knows the request is yours. Nothing else about you or {name}.</div>
          <button type="button" className="pa-btn block" style={{ marginTop: 14 }} disabled={busy === "bank" || !bankId} onClick={() => void run("bank", async () => {
            const r = await api.connectBankRead(childId, bankId);
            setOpen(false);
            window.open(r.authorisationUrl, "_blank", "noopener");
            return "Your bank has opened in a new tab. Approve read-only access there.";
          })}>Continue to the bank</button>
          {live ? null : <button type="button" className="pa-btn ghost block" style={{ marginTop: 8 }} onClick={() => { setOpen(false); }}>Not now</button>}
        </>
      )}
    </div>
  );
}

function Settings({ v2 = false, view, name, api, childId, mine, busy, run, onPermission, guardianLabel, onSwitchGuardian, onConnectChild, family, me, onWriteRules, onAgree, onGrade, extra }: { v2?: boolean; view: CapabilitiesView; name: string; api: MoneyApi; childId: string; mine: Mandate[]; busy: string | null; run: (k: string, fn: () => Promise<unknown>) => Promise<void>; onPermission: () => void; guardianLabel: string; onSwitchGuardian?: () => void; onConnectChild?: () => void; family: FamilyAgreement | null | undefined; me: string | null; onWriteRules: () => void; onAgree: (f: FamilyAgreement) => void; onGrade: (grade: number) => void; extra?: React.ReactNode }) {
  const photosOn = useFeature("missionPhotos");
  const [holder, setHolder] = useState(name);
  const [iban, setIban] = useState("");
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const [changing, setChanging] = useState(false);
  // Confirmation of payee: the bank's (masked) holder name, checked before the account is added.
  const [check, setCheck] = useState<PayeeCheck | null>(null);
  const addAccount = (confirmed: boolean) => run("payee", async () => {
    const r = await api.setPayee(childId, iban, holder.trim(), "Savings", confirmed);
    setChanging(false); setCheck(null);
    return r.payee ? `${r.payee.label} added, ending ${r.payee.last4}` : "Account added";
  });
  const current = [...mine].reverse().find((m) => m.status === "active" || m.status === "paused" || m.status === "pending");
  const setup = view.setup;
  const consent = view.consent ?? null;
  const until = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const [fold, setFold] = useState<string | null>(null);
  const [eachOn, setEachOn] = useState(() => approveEachPicked(childId));
  const F = { on: v2, open: fold, setOpen: setFold };
  const pronounWords = view.pronoun === "he" ? "He / him" : view.pronoun === "she" ? "She / her" : view.pronoun === "they" ? "They / them" : view.pronoun === "name" ? "Just the name" : "Not chosen";
  return (
    <div className={`pa-stack${v2 ? " pa-v2" : ""}`}>
      <h1 className="pa-h1">Settings</h1>
      {v2 ? <div className="pa-section"><span>{name}</span></div> : null}
      {family !== undefined ? <Fold {...F} id="rules" tile="#CE82FF" art={ART.padlock} title="Family rules" status={family && family.version > 0 ? `Version ${family.version}` : "Not written yet"}><AgreementCard family={family} me={me} busy={busy === "agree" || busy === "rules"} onWrite={onWriteRules} onAgree={() => { if (family) onAgree(family); }} /></Fold> : null}
      {view.grade ? <Fold {...F} id="grade" tile="#2B70C9" art={ART.metro} title={`${name}'s grade`} status={`Grade ${view.grade.current}`}><GradeEditor name={name} grade={view.grade.current} busy={busy === "grade"} onSet={onGrade} check={false} /></Fold> : null}
      <Fold {...F} id="pronoun" tile="#FF9600" art={ART.headphones} title={`How we talk about ${name}`} status={pronounWords}><PronounCard key={childId} name={name} value={view.pronoun} onSave={async (p) => { await api.setPronoun(childId, p); }} /></Fold>
      {photosOn ? <Fold {...F} id="photos" tile="#1CB0F6" art={ART.key} title={`${name}'s mission photos`} status="Kept privately · you can delete them"><MissionPhotos api={api} childId={childId} name={name} /></Fold> : null}
      {extra}
      {v2 ? <div className="pa-section"><span>Money</span></div> : null}
      <Fold {...F} id="account" tile="#58CC02" art={ART.vault} title={`${name}'s account`} status={view.payee ? `${view.payee.label} · ending ${view.payee.last4}` : setup?.acceptsAccounts ? "Not added yet" : "You send from your banking app"}>
      <div className="pa-card">
        <span className="pa-eyebrow">{name}'s account</span>
        {view.payee && !changing ? (
          <div className="pa-lrow" style={{ border: 0 }}><div className="ic"><img src={ART.vault} alt="" /></div><div className="pa-grow"><b>{view.payee.label}</b><small>Ending {view.payee.last4}{view.payee.check?.maskedName ? ` · held by ${view.payee.check.maskedName}` : ""}{view.payee.check?.bankName ? ` at ${view.payee.check.bankName}` : ""} · money goes straight here</small></div>
            {setup?.acceptsAccounts ? <button type="button" className="pa-btn ghost small" onClick={() => { setIban(""); setChanging(true); }}>Change</button> : <span className="pa-chip ok">Ready</span>}</div>
        ) : setup?.acceptsAccounts ? (
          <>
            <div className="pa-muted" style={{ marginTop: 6 }}>{name}'s own savings account, so money goes straight to {name}. Suited keeps only the last four digits.</div>
            {changing && current ? <div className="pa-small" style={{ marginTop: 8 }}>Automatic payments stop when you change the account. You approve them again for the new one.</div> : null}
            <div className="pa-field"><label htmlFor="acct-name">Name on the account</label><input id="acct-name" value={holder} onChange={(e) => { setHolder(e.target.value); setCheck(null); }} maxLength={70} /></div>
            <div className="pa-field"><label htmlFor="acct-iban">IBAN</label><input id="acct-iban" value={iban} onChange={(e) => { setIban(e.target.value); setCheck(null); }} maxLength={40} placeholder="AE07 0331 2345 6789 0123 456" /></div>
            {!check ? (
              <button type="button" className="pa-btn block" style={{ marginTop: 14 }} disabled={busy === "payee" || !/^[A-Za-z0-9 ]{8,40}$/.test(iban.trim()) || !holder.trim()} onClick={() => void run("payee", async () => { setCheck((await api.checkPayee(childId, iban, holder.trim())).check); })}>Check account</button>
            ) : check.result === "match" || check.result === "probable" ? (
              <>
                <div className="pa-check ok"><b>{check.maskedName ?? holder}</b><span>Account holder at {check.bankName ?? "the bank"}{check.result === "probable" ? " · close match" : " · name matches"}</span></div>
                <button type="button" className="pa-btn block" style={{ marginTop: 12 }} disabled={busy === "payee"} onClick={() => void addAccount(false)}>{changing ? "Use this account" : "Add account"}</button>
              </>
            ) : check.result === "review" ? (
              <>
                <div className="pa-check warn"><b>{check.maskedName ?? "Name partly matches"}</b><span>Only partly matches "{holder}" at {check.bankName ?? "the bank"}. Make sure this is {name}'s account.</span></div>
                <button type="button" className="pa-btn block" style={{ marginTop: 12 }} disabled={busy === "payee"} onClick={() => void addAccount(true)}>Yes, it's {name}'s account</button>
              </>
            ) : check.result === "no_match" ? (
              <div className="pa-check bad"><b>{check.maskedName ?? "Someone else's account"}</b><span>This account is in someone else's name at {check.bankName ?? "the bank"}. Check the IBAN and try again.</span></div>
            ) : (
              <>
                <div className="pa-check"><b>We couldn't check the name right now</b><span>The bank didn't answer. You can add the account anyway; check the IBAN carefully first.</span></div>
                <button type="button" className="pa-btn ghost block" style={{ marginTop: 12 }} disabled={busy === "payee"} onClick={() => void addAccount(false)}>Add anyway</button>
              </>
            )}
            {changing ? <button type="button" className="pa-btn ghost block" style={{ marginTop: 8 }} onClick={() => { setChanging(false); }}>Keep the current account</button> : null}
          </>
        ) : <div className="pa-muted" style={{ marginTop: 6 }}>You send each payment from your own banking app to {name}'s account, and {name} confirms it arrived.</div>}
      </div>
      </Fold>

      {v2 && setup?.approvesEach && !(setup.automatic && current?.status === "active") ? (
        <Fold {...F} id="each" tile="#1CB0F6" art={ART.coins} title="How payments are sent" status={eachOn ? "Approve each payment" : "I'll send it myself"}>
          <div className="pa-card">
            <button type="button" className="pa-choice" aria-pressed={eachOn} onClick={() => { setApproveEach(childId, true); setEachOn(true); }}>
              <div className="pa-grow"><b>Approve each payment</b><small>Your bank opens with everything filled in. Confirm there.</small></div></button>
            <button type="button" className="pa-choice" aria-pressed={!eachOn} onClick={() => { setApproveEach(childId, false); setEachOn(false); }}>
              <div className="pa-grow"><b>I'll send it myself</b><small>Copy the details into your banking app. {name} confirms it arrived.</small></div></button>
          </div>
        </Fold>
      ) : null}

      {setup?.automatic && view.payee ? (
        <Fold {...F} id="auto" tile="#1CB0F6" art={ART.coins} title="Automatic payments" status={current?.status === "active" ? "On" : current?.status === "paused" ? "Paused" : current?.status === "pending" ? "Waiting for your bank" : "Off"}>
        <div className="pa-card">
          <span className="pa-eyebrow">How payments are sent</span>
          <button type="button" className="pa-choice" aria-pressed={current?.status === "active"} onClick={() => { if (!current) onPermission(); }}>
            <div className="pa-grow"><b>Automatic</b><small>Approve once at your bank. Suited sends pocket money and rewards within your limits.</small></div><span className="pa-chip ok">Recommended</span></button>
          <button type="button" className="pa-choice" aria-pressed={!current || current.status === "paused"} onClick={() => { if (current?.status === "active") void run("mandate", async () => { await api.setMandatePaused(current.id, true); return "You'll send each payment yourself"; }); }}>
            <div className="pa-grow"><b>I'll send it myself</b><small>Copy the details into your banking app. {name} confirms it arrived.</small></div></button>
          {current ? (
            <div className="pa-row" style={{ marginTop: 14 }}>
              <div className="pa-grow"><b className="din" style={{ fontSize: 15 }}>{current.status === "pending" ? "Waiting for your bank" : current.status === "paused" ? "Automatic payments paused" : "Automatic payments on"}</b>
                <div className="pa-small"><Txt s={`Up to ${aed(current.limits.maxPerPayment)} a payment and ${aed(current.limits.maxPerWeek)} a week, until ${until(current.limits.endDate)}.${current.status === "active" ? " Cancel for good in your banking app." : ""}`} /></div></div>
              {current.status === "pending" ? <div className="pa-row" style={{ gap: 8 }}><button type="button" className="pa-btn ghost small" disabled={busy === "mandate"} onClick={() => void run("mandate", async () => { await api.cancelMandate(current.id); return "Cancelled. Check the account, then try again"; })}>Cancel</button><a className="pa-btn small" href={current.authorisationUrl} target="_blank" rel="noreferrer">Approve</a></div>
                : <button type="button" className="pa-switch" role="switch" aria-checked={current.status === "active"} aria-label="Automatic payments" disabled={busy === "mandate"} onClick={() => void run("mandate", async () => { await api.setMandatePaused(current.id, current.status === "active"); return current.status === "active" ? "Automatic payments paused" : "Automatic payments back on"; })} />}
            </div>
          ) : null}
        </div>
        </Fold>
      ) : null}

      {setup?.readsBalances ? <Fold {...F} id="balance" tile="#FFC800" art={ART.piggy} title={`${name}'s balance`} status={view.bank?.status === "active" ? "Shared with Suited" : "Not shared"}><BankBalance view={view} name={name} api={api} childId={childId} busy={busy} run={run} /></Fold> : null}

      <Fold {...F} id="consent" tile="#FF4B4B" art={ART.trophy} title="Learning and money" status={consent?.withdrawnAt ? "Consent withdrawn" : "Lessons can unlock rewards you approve"}>
      <div className="pa-card">
        <span className="pa-eyebrow">Learning and money</span>
        <div className="pa-muted" style={{ marginTop: 6 }}>{consent?.withdrawnAt ? `Withdrawn. ${name}'s lessons no longer unlock rewards. What ${name} earned stays earned.` : `You agreed that ${name}'s lessons can unlock rewards you approve. You can take this back any time; what ${name} earned stays earned.`}</div>
        {consent?.withdrawnAt ? <button type="button" className="pa-btn small" style={{ marginTop: 10 }} disabled={busy === "consent"} onClick={() => void run("consent", async () => { await api.setConsent(childId, true); return "Consent given again"; })}>Give consent again</button>
          : !confirmWithdraw ? <button type="button" className="pa-btn danger small" style={{ marginTop: 10 }} onClick={() => { setConfirmWithdraw(true); }}>Withdraw consent</button>
          : <div className="pa-row" style={{ marginTop: 10, gap: 8 }}><button type="button" className="pa-btn danger small" disabled={busy === "consent"} onClick={() => void run("consent", async () => { await api.setConsent(childId, false); setConfirmWithdraw(false); return "Consent withdrawn"; })}>Yes, withdraw</button><button type="button" className="pa-btn ghost small" onClick={() => { setConfirmWithdraw(false); }}>Keep it</button></div>}
      </div>
      </Fold>
      {v2 ? <div className="pa-section"><span>You</span></div> : null}

      {onConnectChild ? (
        <div className="pa-card pa-row"><div className="pa-grow"><b className="din" style={{ fontSize: 15 }}>Another child?</b><div className="pa-small">Sit with them and enter the code from their Money tab.</div></div><button type="button" className="pa-btn ghost small" onClick={onConnectChild}>Connect</button></div>
      ) : null}

      <div className="pa-card pa-row"><div className="pa-grow"><b className="din" style={{ fontSize: 15 }}>Signed in</b><div className="pa-small">{guardianLabel}</div></div>{onSwitchGuardian ? <button type="button" className="pa-btn ghost small" onClick={onSwitchGuardian}>Switch</button> : null}</div>
    </div>
  );
}

/* ───────────── Sheets ───────────── */

function Sheet({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k); return () => { window.removeEventListener("keydown", k); };
  }, [onClose]);
  return <><div className="pa-scrim" onClick={onClose} /><div className="pa-sheet" role="dialog" aria-modal="true"><div className="grab" />{children}</div></>;
}

/** The Give button: every way to give, one tap away from any tab. */
function GiveSheet({ view, name, how, challenge, library = false, onClose, onPick }: { view: CapabilitiesView; name: string; how: How; challenge: boolean; library?: boolean; onClose: () => void; onPick: (s: "send" | "pocket" | "reward" | "challenge") => void }) {
  const a = view.allowance ?? null;
  return (
    <Sheet onClose={onClose}>
      <h3 className="c">Give {name}</h3>
      <div className="pa-muted c">{how === "auto" ? "Sent bank to bank within your limits" : "You send it from your banking app"}</div>
      <div style={{ marginTop: 10 }}>
        <button type="button" className="pa-opt" onClick={() => { onPick("send"); }}><span className="ic" style={{ background: "#1CB0F6" }}><img src={ART.gift} alt="" /></span><span className="pa-grow"><b>Send money</b><small>Once, now, with a note {name} sees</small></span></button>
        <button type="button" className="pa-opt" onClick={() => { onPick("pocket"); }}><span className="ic" style={{ background: "#58CC02" }}><img src={ART.coins} alt="" /></span><span className="pa-grow"><b>Pocket money</b><small>{a ? <Txt s={`${aed(a.amount)} ${allowanceWhen(a)}. Change it`} /> : "The same amount, every week or every month"}</small></span></button>
        <button type="button" className="pa-opt" onClick={() => { onPick("reward"); }}><span className="ic" style={{ background: "#FFC800" }}><img src={ART.trophy} alt="" /></span><span className="pa-grow"><b>A reward for learning</b><small>For finishing something {name} is learning</small></span></button>
        {challenge ? <button type="button" className="pa-opt" onClick={() => { onPick("challenge"); }}><span className="ic" style={{ background: "#1CB0F6" }}><img src="/money/art/bag.webp" alt="" /></span><span className="pa-grow"><b>A challenge with real money</b><small>{library ? `From the challenge library. ${name} plans it, you approve every payment` : `${name} plans a real shop at the end of a topic, you approve it`}</small></span></button> : null}
      </div>
    </Sheet>
  );
}

function SendSheet({ name, how, onClose, onSend }: { name: string; how: How; onClose: () => void; onSend: (amount: number, note: string) => void }) {
  const [amount, setAmount] = useState(20);
  const [note, setNote] = useState("");
  return (
    <Sheet onClose={onClose}>
      <h3>Send to {name}</h3><div className="pa-muted">From your account to {name}'s.</div>
      <div className="pa-bignum"><Amt n={amount} /></div>
      <div className="pa-amounts" style={{ justifyContent: "center" }}>{[10, 20, 50, 100].map((v) => <button key={v} type="button" className="pa-amt" aria-pressed={amount === v} onClick={() => { setAmount(v); }}>{v}</button>)}</div>
      <div className="pa-field"><label htmlFor="send-note">A note {name} sees</label><input id="send-note" maxLength={60} value={note} onChange={(e) => { setNote(e.target.value); }} placeholder="Well done this week" /></div>
      <button type="button" className="pa-btn block" style={{ marginTop: 16 }} onClick={() => { onSend(amount, note.trim()); }}>Send <Amt n={amount} /></button>
      <div className="pa-note">{how === "auto" ? "Sent under your permission. Your bank shows every payment." : "We'll give you the details to copy into your banking app."}</div>
    </Sheet>
  );
}

/** Weekly amounts and monthly amounts read differently: a month is about four weeks. */
const POCKET_AMOUNTS = { weekly: [10, 15, 20, 30, 50], monthly: [50, 100, 150, 200, 300] } as const;

function PocketSheet({ view, onClose, onSave, onStop }: { view: CapabilitiesView; onClose: () => void; onSave: (amount: number, when: AllowanceSchedule) => void; onStop: () => void }) {
  const a = view.allowance ?? null;
  const [amount, setAmount] = useState(a?.amount ?? 20);
  const [when, setWhen] = useState<AllowanceSchedule>(a ? scheduleOf(a) : { cadence: "weekly", dayOfWeek: 5 });
  const monthly = when.cadence === "monthly";
  const pick = (cadence: "weekly" | "monthly"): void => {
    if (cadence === when.cadence) return;
    setWhen(cadence === "monthly" ? { cadence, dayOfMonth: 1 } : { cadence, dayOfWeek: 5 });
    // Keep it about the same money: four weeks to a month, and back.
    setAmount((n) => (cadence === "monthly" ? Math.round((n * 4) / 10) * 10 || 50 : Math.max(5, Math.round(n / 4 / 5) * 5)));
  };
  return (
    <Sheet onClose={onClose}>
      <h3>Pocket money</h3><div className="pa-muted">{monthly ? "Same amount, same date, every month." : "Same amount, same day, every week."}</div>
      <div className="pa-seg2" style={{ marginTop: 14 }} role="group" aria-label="How often">
        <button type="button" aria-pressed={!monthly} onClick={() => { pick("weekly"); }}>Every week</button>
        <button type="button" aria-pressed={monthly} onClick={() => { pick("monthly"); }}>Every month</button>
      </div>
      <div className="pa-eyebrow" style={{ marginTop: 14 }}>How much</div>
      <div className="pa-amounts">{POCKET_AMOUNTS[when.cadence].map((v) => <button key={v} type="button" className="pa-amt" aria-pressed={amount === v} onClick={() => { setAmount(v); }}>{v}</button>)}</div>
      <div className="pa-eyebrow" style={{ marginTop: 14 }}>{monthly ? "Which date" : "Which day"}</div>
      {when.cadence === "weekly"
        ? <div className="pa-amounts">{DAYS.map((x, i) => <button key={x} type="button" className="pa-amt" aria-pressed={when.dayOfWeek === i} onClick={() => { setWhen({ cadence: "weekly", dayOfWeek: i }); }}>{x.slice(0, 3)}</button>)}</div>
        : <><div className="pa-dates" role="group" aria-label="Which date">{MONTH_DATES.map((n) => <button key={n} type="button" aria-pressed={when.dayOfMonth === n} aria-label={`The ${ordinal(n)}`} onClick={() => { setWhen({ cadence: "monthly", dayOfMonth: n }); }}>{n}</button>)}</div>
          <div className="pa-small" style={{ margin: "8px 4px 0" }}>Up to the 28th, so it lands every month, February too.</div></>}
      <button type="button" className="pa-btn block" style={{ marginTop: 18 }} onClick={() => { onSave(amount, when); }}><Amt n={amount} /> {whenWords(when)}</button>
      {a ? <button type="button" className="pa-btn danger block" style={{ marginTop: 10 }} onClick={onStop}>Stop pocket money</button> : null}
    </Sheet>
  );
}

function PermissionSheet({ name, onClose, onStart }: { name: string; onClose: () => void; onStart: (perPayment: number, perWeek: number, weeks: number) => void }) {
  const [pp, setPp] = useState(100);
  const [pw, setPw] = useState(200);
  const [wk, setWk] = useState(12);
  return (
    <Sheet onClose={onClose}>
      <h3>Send automatically</h3><div className="pa-muted">Approve once at your bank and Suited sends pocket money and rewards to {name} within these limits. Your bank shows every payment.</div>
      <div className="pa-eyebrow" style={{ marginTop: 14 }}>Most per payment</div>
      <div className="pa-amounts">{[50, 100, 200].map((v) => <button key={v} type="button" className="pa-amt" aria-pressed={pp === v} onClick={() => { setPp(v); if (pw < v) setPw(v); }}><Amt n={v} /></button>)}</div>
      <div className="pa-eyebrow" style={{ marginTop: 14 }}>Most per week</div>
      <div className="pa-amounts">{[100, 200, 400].filter((v) => v >= pp).map((v) => <button key={v} type="button" className="pa-amt" aria-pressed={pw === v} onClick={() => { setPw(v); }}><Amt n={v} /></button>)}</div>
      <div className="pa-eyebrow" style={{ marginTop: 14 }}>For</div>
      <div className="pa-amounts">{[4, 12, 26].map((v) => <button key={v} type="button" className="pa-amt" aria-pressed={wk === v} onClick={() => { setWk(v); }}>{v} weeks</button>)}</div>
      <button type="button" className="pa-btn block" style={{ marginTop: 18 }} onClick={() => { onStart(pp, pw, wk); }}>Continue to my bank</button>
      <div className="pa-note">Pause it here any time, or cancel it in your banking app.</div>
    </Sheet>
  );
}

/* ───────────── The moment money lands ───────────── */

function Celebrate({ name, amount, line, onClose }: { name: string; amount: number; line: string; onClose: () => void }) {
  const pieces = useMemo(() => Array.from({ length: reduceMotion() ? 0 : 40 }, (_, i) => ({ left: Math.random() * 100, delay: Math.random() * 0.5, dur: 1.4 + Math.random(), colour: ["#FFC800", "#1CB0F6", "#FF9600", "#CE82FF", "#FFFFFF"][i % 5] })), []);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => { btn.current?.focus(); }, []);
  return (
    <div className="pa-celebrate" role="dialog" aria-label="Money arrived">
      <div className="pa-confetti">{pieces.map((p, i) => <i key={i} style={{ left: `${p.left}%`, background: p.colour, animationDelay: `${p.delay}s`, animationDuration: `${p.dur}s` }} />)}</div>
      <div className="inner">
        <img className="coin" src={ART.coins} alt="" />
        <div className="big">{name} got <Amt n={amount} /></div>
        <div className="pa-says"><img src={FRANK} alt="Frank" /><div className="bub"><b>Frank</b>{line}</div></div>
        <button ref={btn} type="button" className="pa-btn ghost" style={{ marginTop: 8 }} onClick={onClose}>Nice</button>
      </div>
    </div>
  );
}

function TabIcon({ t }: { t: Tab }) {
  const p = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  if (t === "today") return <svg {...p}><path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z" /></svg>;
  if (t === "money") return <svg {...p}><rect x="3" y="6" width="18" height="13" rx="3" /><path d="M3 10h18M16 15h2" /></svg>;
  if (t === "rewards") return <svg {...p}><path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 21h8M10 17h4" /></svg>;
  return <svg {...p}><circle cx="12" cy="12" r="3" /><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12a7 7 0 0 0 .1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6A7 7 0 0 0 19 12z" /></svg>;
}

/**
 * The child's card, when the bank behind Money has one (today only the Lean simulator for tester families; real Lean
 * has no card controls, so this never shows for it). Freeze in one tap, recent card payments, and what the card refused.
 */
function CardPanel({ view, name, busy, onFreeze, onTry }: { view: CapabilitiesView; name: string; busy: string | null; onFreeze: (frozen: boolean) => void; onTry: () => void }) {
  const frozen = view.card?.frozen === true;
  const paid = (view.account?.transactions ?? []).filter((t) => t.amount < 0 && t.control !== undefined).slice(0, 4);
  const refused = (view.account?.declines ?? []).slice(0, 3);
  const why = (r: string): string => (r === "frozen" ? "card frozen" : r === "control_off" ? "that kind of payment is off" : r === "insufficient" ? "not enough money" : "over the weekly limit");
  return (
    <div className="pa-card" style={{ marginTop: 12 }}>
      <div className="pa-row" style={{ justifyContent: "space-between" }}><div className="pa-h2">{name}'s card</div><span className={`pa-chip ${frozen ? "off" : "ok"}`}>{frozen ? "Frozen" : "On"}</span></div>
      <div className="pa-muted" style={{ marginTop: 4 }}>{frozen ? `Nothing can be paid with it until you unfreeze it.` : `Freeze it in one tap if it goes missing.`}</div>
      {paid.map((t) => <div key={t.id} className="pa-lrow"><div className="pa-grow"><b>{t.description}</b><div className="pa-muted">{ago(t.at)}</div></div><b className="din"><Amt n={-t.amount} /></b></div>)}
      {refused.map((d) => <div key={d.id} className="pa-lrow"><div className="pa-grow"><b>{d.description}</b><div className="pa-muted">Refused: {why(d.reason)}</div></div><b className="din" style={{ color: "var(--ink-3)" }}><Amt n={d.amount} /></b></div>)}
      <div className="pa-row" style={{ gap: 8, marginTop: 12 }}>
        <button type="button" className={`pa-btn ${frozen ? "" : "ghost "}small`} disabled={busy === "card"} onClick={() => { onFreeze(!frozen); }}>{frozen ? "Unfreeze" : "Freeze"}</button>
        {view.simulated ? <button type="button" className="pa-btn ghost small" disabled={busy === "spend"} onClick={onTry}>Try a canteen payment</button> : null}
      </div>
      {view.simulated ? <div style={{ marginTop: 10 }}><SimulatedNote /></div> : null}
    </div>
  );
}
