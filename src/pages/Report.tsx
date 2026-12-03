/**
 * The monthly report, parent version: "Omar's month in 30 seconds", every detail one tap
 * away, and the money story so far. Approved prototype (frozen):
 * suited-marketing/fintech/screens/monthly-report, v2 (Karl, 2 Dec: summary first).
 *
 * Every figure comes from the Money service's report document; nothing is worked out
 * here. Sentences carry amounts as "AED n" and <Txt> draws the dirham sign. Figures from
 * lean-sim data carry the "Waiting on Lean" note. Behind useFeature("monthlyReport").
 */
import { useEffect, useRef, useState } from "react";
import { ApiError, type MoneyApi, type MonthlyReport, type MoneyStory, type ReportSection, type VoiceNote } from "../api";
import { Amt, Txt } from "../dirham";
import { SimulatedNote } from "../simulated";
import { amountOptions } from "./Challenges";
import "../report.css";

type Page = "summary" | ReportSection | "story";
const SECT: Record<ReportSection, { t: string; a: string; s: string; ink: string; row: string }> = {
  learn: { t: "What {he} learned", a: "#8F66D1", s: "#F3EDFC", ink: "#5B3A93", row: "See what {he} learned" },
  chal: { t: "{His} challenges", a: "#58A700", s: "#EAF8DD", ink: "#3D7300", row: "See {his} challenges" },
  money: { t: "Where the money went", a: "#E5B400", s: "#FFF5D1", ink: "#7A5E00", row: "Where the money went" },
  band: { t: "{His} readiness band", a: "#1899D6", s: "#E3F4FD", ink: "#0B6A99", row: "{His} readiness band" },
  words: { t: "In {his} own words", a: "#FF4B4B", s: "#FFEDED", ink: "#B33030", row: "In {his} own words" },
  next: { t: "Next month's challenge", a: "#FF9600", s: "#FFF0DB", ink: "#A35800", row: "Next month" },
  talk: { t: "Tonight's 2-minute chat", a: "#111A14", s: "#E9ECE8", ink: "#111A14", row: "Tonight's 2-minute chat" },
};
const COL = { saved: "#58A700", spent: "#1CB0F6", gave: "#FF9600" };

const I = {
  back: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>,
  chev: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>,
  doc: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true"><path d="M6 3h8l4 4v14H6z" /><path d="M9 12h6M9 16h6" /></svg>,
  check: (c = "#fff", s = 14) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>,
  star: (c: string, s = 16) => <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6L12 16.7 6.6 19.6l1.1-6L3.2 9.4l6.1-.8z" fill={c} /></svg>,
  up: (c: string, s = 18) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg>,
  play: <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12-7.5z" fill="#fff" /></svg>,
  pause: <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="4.5" width="4" height="15" rx="1.5" fill="#fff" /><rect x="14" y="4.5" width="4" height="15" rx="1.5" fill="#fff" /></svg>,
  quote: (c: string) => <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 18c0-5 1.5-9 6-11l1 2c-2.4 1.3-3.4 3-3.5 5H11v4zM13 18c0-5 1.5-9 6-11l1 2c-2.4 1.3-3.4 3-3.5 5H19v4z" fill={c} /></svg>,
  receipt: (c: string) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6" /></svg>,
  tag: (c: string) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true"><path d="M3 12V4h8l10 10-8 8z" /><circle cx="7.5" cy="8.5" r="1.6" fill={c} /></svg>,
  book: (c: string) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true"><path d="M3 5.5c2.6-1.4 5.6-1.4 9 .8 3.4-2.2 6.4-2.2 9-.8V19c-2.6-1.4-5.6-1.4-9 .8-3.4-2.2-6.4-2.2-9-.8z" /><path d="M12 6.3v13.5" /></svg>,
  chat: (c: string) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z" /></svg>,
  lock: (c: string) => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>,
};
const PIC: Record<ReportSection | "story", (c: string) => React.JSX.Element> = {
  learn: I.book, chal: I.receipt, talk: I.chat, words: I.quote, band: (c) => I.up(c),
  money: (c) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.2" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /></svg>,
  next: (c) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="9" width="16" height="11" rx="2" /><path d="M3 9h18M12 9v11M12 9c-2-4-6-4-6-1.5S10 9 12 9c2 0 6-.5 6-1.5S14 5 12 9" /></svg>,
  story: (c) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 18 9 12l4 3 7-8" /></svg>,
};

/** He/his for the parent's headings: from the report (the parent's choice, then the roster), else the name. */
const words = (r: MonthlyReport): { he: string; him: string; his: string } => r.refer;
const fill = (s: string, w: { he: string; him: string; his: string }): string => s.replace("{he}", w.he).replace("{His}", w.his.charAt(0).toUpperCase() + w.his.slice(1)).replace("{his}", w.his);

export function MonthlyReportView({ api, childId, name, colour, month = "latest", start = "summary", onClose, onTurnOn }: { api: MoneyApi; childId: string; name: string; colour: string; month?: string; start?: "summary" | "story"; onClose: () => void; onTurnOn: (n: NonNullable<MonthlyReport["next"]>) => Promise<void> }) {
  const [r, setR] = useState<MonthlyReport | null>(null);
  const [story, setStory] = useState<MoneyStory | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [page, setPage] = useState<Page>(start);
  const [busy, setBusy] = useState(false);
  const top = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let live = true;
    api.report(childId, month).then((x) => { if (live) setR(x.report); }, (e: unknown) => { if (live) setErr(e instanceof ApiError && e.status === 404 ? `${name}'s report isn't ready yet.` : "The report couldn't load. Try again in a minute."); });
    return () => { live = false; };
  }, [api, childId, month, name]);
  useEffect(() => {
    if (page !== "story" || story) return;
    let live = true;
    api.story(childId).then((x) => { if (live) setStory(x); }, () => { if (live) setErr("The money story couldn't load. Try again in a minute."); });
    return () => { live = false; };
  }, [api, childId, page, story]);
  useEffect(() => { top.current?.scrollTo({ top: 0 }); }, [page]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); };
  }, [onClose]);

  const back = (): void => { if (page === "summary" || (page === "story" && start === "story")) onClose(); else setPage("summary"); };
  const talked = async (done: boolean): Promise<void> => {
    if (!r) return;
    setBusy(true);
    try { const x = await api.reportTalked(childId, r.month, done); setR({ ...r, talked: x.talked }); } finally { setBusy(false); }
  };
  const turnOn = async (amount: number): Promise<void> => {
    if (!r?.next) return;
    setBusy(true);
    try { await onTurnOn({ ...r.next, amount }); setR({ ...r, next: { ...r.next, amount, status: "on" } }); } finally { setBusy(false); }
  };

  const title = r ? (r.status === "live" ? `${r.monthName} so far` : r.monthName) : "";
  return (
    <div className="mr" role="dialog" aria-modal="true" aria-label={`${name}'s monthly report`}>
      <div className="mr-col" ref={top}>
        <div className="mr-nav">
          <button className="bk" type="button" onClick={back} aria-label={page === "summary" ? "Close the report" : `Back to ${title}`}>{I.back}</button>
          <b>{page === "story" ? "Money story" : title}</b>
          <div className="r"><span className="av" style={{ background: colour }}>{name.slice(0, 1).toUpperCase()}</span></div>
        </div>
        {err && !r ? <div className="sec"><p className="para">{err}</p></div> : null}
        {!r && !err ? <div className="sec"><p className="para" style={{ color: "var(--ink-2)" }}>Loading {name}'s month…</p></div> : null}
        {r && page === "summary" ? <Summary r={r} onOpen={setPage} /> : null}
        {r && page !== "summary" && page !== "story" ? <Detail r={r} d={page} api={api} childId={childId} busy={busy} onTalked={talked} onTurnOn={turnOn} /> : null}
        {page === "story" ? (story ? <Story s={story} name={name} /> : err ? null : <div className="sec"><p className="para" style={{ color: "var(--ink-2)" }}>Loading…</p></div>) : null}
      </div>
    </div>
  );
}

function Tile({ t, onOpen }: { t: MonthlyReport["tiles"][number]; onOpen: (d: ReportSection) => void }) {
  const c = SECT[t.key];
  return (
    <button type="button" className="kti" onClick={() => { onOpen(t.key); }} style={{ ["--a" as string]: c.a, ["--s" as string]: c.s, ["--ink" as string]: c.ink }}>
      <span className="ki">{PIC[t.key](c.ink)}</span><small>{t.label}</small><b><Txt s={t.value} /></b><span className="kn"><Txt s={t.note} /></span><i className="kc">{I.chev}</i>
    </button>
  );
}

function Row({ d, r, onOpen, extra }: { d: ReportSection; r: MonthlyReport; onOpen: (d: ReportSection) => void; extra?: React.ReactNode }) {
  const c = SECT[d];
  return (
    <button type="button" className="rw" onClick={() => { onOpen(d); }} style={{ ["--a" as string]: c.a, ["--s" as string]: c.s, ["--ink" as string]: c.ink }}>
      <span className="ri">{PIC[d](c.ink)}</span><span><b>{fill(c.row, words(r))}</b><span><Txt s={r.hints[d] ?? ""} /></span></span>{extra ?? <span />}<i className="rc">{I.chev}</i>
    </button>
  );
}

function Summary({ r, onOpen }: { r: MonthlyReport; onOpen: (p: Page) => void }) {
  const name = r.child.name;
  return (
    <>
      <div className="mr-sumgrid"><div className="mr-a">
      <header className="sum"><div className="e30">{I.doc} {name}'s month in 30 seconds</div><h1>{name}'s month</h1><p><Txt s={r.lede} /></p></header>
      <div className="kt">{r.tiles.map((t, i) => <Tile key={`${t.key}-${i}`} t={t} onOpen={onOpen} />)}</div>
      {r.simulated && r.money ? <SimulatedNote /> : null}
      {r.proud ? <div className="proud2"><div className="tg">{I.star("#E5B400")}Proud moment</div><p><Txt s={r.proud} /></p></div> : null}
      {r.ask ? (
        <div className="act"><div className="tg">One thing to do tonight</div><p>Ask {words(r).him}: <Txt s={r.ask} /></p><span className="sub">About 2 minutes. We've written the questions.</span>
          <button type="button" className="pillbtn light wide" onClick={() => { onOpen("talk"); }}>{r.talked ? <>{I.check("#111A14", 15)} Done · see the questions</> : "Open the 2-minute chat"}</button></div>
      ) : null}
      </div><div className="mr-b">
      <div className="lbl2">More from {r.monthName}</div>
      <div className="grp">
        <Row d="learn" r={r} onOpen={onOpen} />
        {r.challenges ? <Row d="chal" r={r} onOpen={onOpen} /> : null}
        {r.money ? <Row d="money" r={r} onOpen={onOpen} /> : null}
        <Row d="band" r={r} onOpen={onOpen} />
        {r.words || r.workOn ? <Row d="words" r={r} onOpen={onOpen} /> : null}
        {r.next ? <Row d="next" r={r} onOpen={onOpen} extra={<span className={`bdg${r.next.status === "on" ? " on" : ""}`}>{r.next.status === "on" ? "On" : "Suggested"}</span>} /> : null}
      </div>
      <div className="grp">
        <button type="button" className="rw" onClick={() => { onOpen("story"); }} style={{ ["--s" as string]: "#EAF8DD" }}><span className="ri">{PIC.story("#3D7300")}</span><span><b>{name}'s money story so far</b><span>Always up to date; each month adds a chapter</span></span><span /><i className="rc">{I.chev}</i></button>
        <div className="rw static"><span className="ri faces2"><img src="/cast/amara.webp" alt="Amara" style={{ ["--c" as string]: "#8F66D1" }} /><img src="/cast/ziggy.webp" alt="Ziggy" style={{ ["--c" as string]: "#FFB100" }} /></span><span><b>{name}'s version</b><span>Told by the Suited cast, in {name}'s Suited app</span></span><span /><span /></div>
      </div>
      <div className="prov0">{I.doc} {r.provenance}</div>
      </div></div>
    </>
  );
}

function Detail({ r, d, api, childId, busy, onTalked, onTurnOn }: { r: MonthlyReport; d: ReportSection; api: MoneyApi; childId: string; busy: boolean; onTalked: (done: boolean) => Promise<void>; onTurnOn: (amount: number) => Promise<void> }) {
  const c = SECT[d];
  const w = words(r);
  return (
    <div className="pushin">
      <div className="dhead" style={{ ["--a" as string]: c.a, ["--s" as string]: c.s, ["--ink" as string]: c.ink }}><span className="di">{PIC[d]("#fff")}</span><h1>{fill(c.t, w)}</h1><p><Txt s={r.heads[d] ?? ""} /></p></div>
      <div className="stack">{body(r, d, w, api, childId, busy, onTalked, onTurnOn)}</div>
    </div>
  );
}

function body(r: MonthlyReport, d: ReportSection, w: { he: string; him: string; his: string }, api: MoneyApi, childId: string, busy: boolean, onTalked: (done: boolean) => Promise<void>, onTurnOn: (amount: number) => Promise<void>): React.ReactNode {
  if (d === "learn") return (
    <>
      <section className="sec"><div className="sub3 first">{r.learning.topics.some((t) => t.finished) ? "Topics finished" : "Topics this month"}</div>
        {r.learning.topics.length ? r.learning.topics.map((t) => <div className="tp" key={t.name}><i style={t.finished ? undefined : { background: "#E5E9E4" }}>{t.finished ? I.check("#fff", 12) : null}</i>{t.name}<small>{t.finished ? t.domain : `${t.domain} · ${t.done} of ${t.total}`}</small></div>) : <p className="para">{r.learningMissing ? "The lessons couldn't be read just now." : "No lessons yet this month."}</p>}
      </section>
      {r.learning.skills.length ? (
        <section className="sec"><div className="sub3 first">Skills {w.he} showed</div>
          {r.learning.skills.map((s) => <div className="sk" key={s.title}><b>{s.title}</b><div className="ev">{s.kind === "explain" ? I.quote("#A0AAA3") : s.kind === "quiz" ? I.chat("#A0AAA3") : s.kind === "challenge" ? I.receipt("#A0AAA3") : I.star("#A0AAA3", 18)}<span>{s.evidence}</span></div></div>)}
          <div className="prov">{I.doc} From {w.his} {plural(r.learning.lessons, "lesson")}{r.learning.answers ? ` and ${plural(r.learning.answers, "answer")}` : ""} this month.</div>
        </section>
      ) : null}
    </>
  );
  if (d === "chal" && r.challenges) return (
    <>
      <section className="sec live">
        {r.challenges.list.map((x, n) => (
          <div key={x.id} className={`ch ${n === 0 ? "g" : "g2"}`} style={n === 0 ? { marginTop: 10 } : undefined}>{x.sticker ? <span className="sticker">{x.sticker}</span> : null}
            <div className="ct"><b>{x.name}</b><small><Amt n={x.budget} /> to plan with</small></div>
            <div className="bars2">
              <div className="b2"><span>PLANNED</span><span className="bt"><i style={{ ["--w" as string]: `${Math.min(100, (x.planned / Math.max(x.budget, x.planned, x.spent)) * 100)}%` }} /></span><b><Amt n={x.planned} /></b></div>
              <div className="b2"><span>SPENT</span><span className="bt"><i className="sp" style={{ ["--w" as string]: `${Math.min(100, (x.spent / Math.max(x.budget, x.planned, x.spent)) * 100)}%` }} /></span><b><Amt n={x.spent} /></b></div>
            </div>
            {x.swaps.length ? <div className="swaps">{x.swaps.map((s) => <div className="sw" key={s.text}><i style={s.good ? { background: "#fff", color: "#58A700" } : { background: "#FFF0DB", color: "#E07C00" }}>{s.good ? I.check("#58A700", 13) : "!"}</i><span><Txt s={s.text} /></span></div>)}</div> : null}
          </div>
        ))}
      </section>
      <section className="sec"><div className="sub3 first">How close {w.he} got to {w.his} plan</div><div className="acc"><AccChart pts={r.challenges.accuracy} /></div><div className="fine">{r.challenges.fine}</div></section>
    </>
  );
  if (d === "money" && r.money) {
    const m = r.money; const g = m.goal;
    return (
      <>
        <section className="sec live"><div className="sub3 first">This month</div>
          <div className="tiles">
            <div className="tl"><small>Came in</small><b><Amt n={m.cameIn} /></b><span><Txt s={m.cameInLine} /></span></div>
            <div className="tl"><small><i style={{ background: COL.saved }} />Saved</small><b><Amt n={m.saved} /></b><span>{m.savedLine}</span></div>
            <div className="tl"><small><i style={{ background: COL.spent }} />Spent</small><b><Amt n={m.spent} /></b><span>{m.spentLine}</span></div>
            {m.gave ? <div className="tl"><small><i style={{ background: COL.gave }} />Gave</small><b><Amt n={m.gave} /></b><span>{m.gaveLine}</span></div> : null}
          </div>
          {m.saved + m.spent + m.gave > 0 ? <div className="split" role="img" aria-label={`Saved ${m.saved}, spent ${m.spent}, gave ${m.gave} dirhams`}>{m.saved ? <i style={{ flex: m.saved, background: COL.saved }} /> : null}{m.spent ? <i style={{ flex: m.spent, background: COL.spent }} /> : null}{m.gave ? <i style={{ flex: m.gave, background: COL.gave }} /> : null}</div> : null}
          {r.simulated ? <SimulatedNote /> : null}
        </section>
        {g ? (
          <section className="sec live"><div className="sub3 first">{w.his.charAt(0).toUpperCase() + w.his.slice(1)} goal</div>
            <div className="goalrow"><b>{g.name}</b><span><Amt n={g.now} /> of <Amt n={g.target} /></span></div>
            <div className="goalbar"><i style={{ ["--w" as string]: `${Math.min(100, (g.now / g.target) * 100)}%`, background: "#FFC800" }} /><i style={{ ["--w" as string]: `${Math.min(100, (g.start / g.target) * 100)}%`, background: "#E5B400" }} /></div>
            <div className="gl"><div><span>Start of {r.monthName}</span><b><Amt n={g.start} /></b></div><div><span>{r.child.name} saved</span><b><Amt n={g.added} plus /></b></div></div>
          </section>
        ) : null}
        <section className="sec"><div className="sub3 first">Where {w.his} spending went</div>
          <div className="consent">{I.lock("#5E6B63")}<span>Spending by category needs both your yes and {r.child.name}'s. Categories only, never shop names. Not switched on yet.</span></div>
        </section>
      </>
    );
  }
  if (d === "band") return (
    <>
      <section className="sec">
        <div className="band">{r.band.names.map((b, i) => <div key={b} className={`bd${i < r.band.index ? " done" : i === r.band.index ? " on" : ""}`}>{i === r.band.index ? <span className="pin">{r.child.name}{r.band.previous !== null && r.band.index > r.band.previous ? ` · up from ${r.band.names[r.band.previous] ?? ""}` : ""}</span> : null}</div>)}</div>
        <div className="bdl">{r.band.names.map((b, i) => <span key={b} className={i === r.band.index ? "on" : ""}>{b}</span>)}</div>
      </section>
      {r.band.moved.length || r.band.building ? (
        <section className="sec"><div className="sub3 first">What moved it</div>
          {r.band.moved.map((m) => <div className="mv" key={m.title}><i style={{ background: "#E3F4FD" }}>{I.up("#1899D6", 14)}</i><div><b>{m.title}</b><span>{m.text}</span></div></div>)}
          {r.band.building ? <div className="mv"><i style={{ background: "#F1F3F0", color: "#5E6B63", fontWeight: 800 }}>~</i><div><b>{r.band.building.title}</b><span>{r.band.building.text}</span></div></div> : null}
          <div className="fine">The band moves only when two kinds of evidence agree, such as lessons and real money, so one lucky week can't move it.</div>
        </section>
      ) : null}
    </>
  );
  if (d === "words") return (
    <>
      {r.words ? (
        <section className="sec">
          <p className="bigq" style={{ marginTop: 4 }}>"{r.words.quote}"</p>
          <Voice api={api} childId={childId} challengeId={r.words.challengeId} seconds={r.words.seconds ?? 0} />
        </section>
      ) : null}
      {r.workOn ? <section className="sec"><div className="sub3 first">One thing to work on</div><p className="para"><Txt s={r.workOn} /></p></section> : null}
    </>
  );
  if (d === "talk") return (
    <section className="sec talk">
      {r.talk.map((q, i) => <div className="tq" key={q.q}><i>{i + 1}</i><div><b><Txt s={q.q} /></b><span>{q.listen}</span></div></div>)}
      <button type="button" className={`pillbtn wide ${r.talked ? "donebtn" : "light"}`} style={{ marginTop: 8 }} disabled={busy} onClick={() => void onTalked(!r.talked)}>{r.talked ? <>{I.check("#0F2A12", 16)} You talked about it</> : "We talked about it"}</button>
    </section>
  );
  if (d === "next" && r.next) return <NextChallenge r={r} next={r.next} busy={busy} onTurnOn={onTurnOn} />;
  return null;
}

/** Next month's challenge: Turn it on, Change amount, Not this month (the prototype's three). The parent keeps authority. */
function NextChallenge({ r, next, busy, onTurnOn }: { r: MonthlyReport; next: NonNullable<MonthlyReport["next"]>; busy: boolean; onTurnOn: (amount: number) => Promise<void> }) {
  const key = `suited.report.notnow.${r.childId}.${r.month}`;
  const [amount, setAmount] = useState(next.amount);
  const [changing, setChanging] = useState(false);
  const [notNow, setNotNow] = useState<boolean>(() => { try { return localStorage.getItem(key) === "1"; } catch { return false; } });
  const skip = (v: boolean): void => { setNotNow(v); try { if (v) localStorage.setItem(key, "1"); else localStorage.removeItem(key); } catch { /* private mode */ } };
  return (
    <section className="sec">
      <div className="nextc"><img src="/money/art/gift.webp" alt="" />
        <b>{next.task}</b>
        <div className="lst">{next.steps.map((s, i) => <div key={s}><i>{i + 1}</i>{s}</div>)}</div>
      </div>
      <div className="fine">Builds on {next.title}. Suggested <Amt n={next.amount} />.</div>
      <div className="acts">{next.status === "on"
        ? <span className="chip ok">{I.check("#0F2A12", 12)} On · {r.child.name} can see it</span>
        : notNow
          ? <><span className="chip" style={{ background: "var(--ground)", color: "var(--ink-2)" }}>Not this month</span><button type="button" className="pillbtn out" style={{ height: 38, fontSize: 13.5 }} onClick={() => { skip(false); }}>Undo</button></>
          : <>
            <button type="button" className="pillbtn wide" disabled={busy} onClick={() => void onTurnOn(amount)}>Turn it on · <Amt n={amount} /></button>
            {changing ? <div className="amts" role="group" aria-label="Amount">{amountOptions(next.amount).concat(next.amount > 20 ? [Math.round(next.amount / 2)] : []).sort((a, b) => a - b).map((n) => <button key={n} type="button" aria-pressed={n === amount} onClick={() => { setAmount(n); setChanging(false); }}><Amt n={n} /></button>)}</div> : null}
            <button type="button" className="pillbtn out" style={{ flex: 1 }} onClick={() => { setChanging(!changing); }}>Change amount</button>
            <button type="button" className="pillbtn out" style={{ flex: 1 }} onClick={() => { skip(true); }}>Not this month</button>
          </>}
      </div>
    </section>
  );
}

/** Planning accuracy: one series, a line on a 60 to 100% scale (a line, so the non-zero base is honest). */
function AccChart({ pts }: { pts: { month: string; value: number; label: string }[] }) {
  const W = 300, H = 136;
  const x = (i: number): number => (pts.length === 1 ? 154 : 46 + (i * 216) / (pts.length - 1));
  const y = (v: number): number => 18 + (100 - Math.max(60, Math.min(100, v))) * 2.1;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Planning accuracy: ${pts.map((p) => `${p.month} ${p.value}%`).join(", ")}`}>
      {[100, 80, 60].map((g) => <g key={g}><line x1="40" x2="292" y1={y(g)} y2={y(g)} stroke="#E5E9E4" strokeWidth="1" /><text x="34" y={y(g) + 4} textAnchor="end" fontSize="10" fontWeight="700" fill="#8A958E" fontFamily="Manrope, sans-serif">{g}%</text></g>)}
      {pts.length > 1 ? <polyline points={pts.map((p, i) => `${x(i)},${y(p.value)}`).join(" ")} fill="none" stroke="#58A700" strokeWidth="2" strokeLinejoin="round" /> : null}
      {pts.map((p, i) => (
        <g key={p.month}><circle cx={x(i)} cy={y(p.value)} r="5.5" fill="#58A700" stroke="#fff" strokeWidth="2" />
          <text x={x(i)} y={y(p.value) - 11} textAnchor="middle" fontSize="13" fontWeight="700" fill="#111A14" fontFamily="DIN Round, sans-serif">{p.value}%</text>
          <text x={x(i)} y={H - 18} textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#111A14" fontFamily="Manrope, sans-serif">{p.month}</text>
          {p.label ? <text x={x(i)} y={H - 4} textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#5E6B63" fontFamily="Manrope, sans-serif">{p.label.length > 22 ? `${p.label.slice(0, 21)}…` : p.label}</text> : null}</g>
      ))}
    </svg>
  );
}

function Voice({ api, childId, challengeId, seconds }: { api: MoneyApi; childId: string; challengeId: string; seconds: number }) {
  const [note, setNote] = useState<VoiceNote | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "playing" | "paused" | "gone">("idle");
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => { audio.current?.pause(); audio.current = null; }, []);
  const toggle = async (): Promise<void> => {
    if (state === "playing") { audio.current?.pause(); setState("paused"); return; }
    let n = note;
    if (!n) {
      setState("loading");
      try { n = (await api.challengeVoiceNote(childId, challengeId)).voiceNote; setNote(n); } catch { setState("gone"); return; }
    }
    if (!audio.current) { const a = new Audio(`data:${n.mime};base64,${n.audio}`); a.onended = () => { setState("paused"); }; audio.current = a; }
    try { await audio.current.play(); setState("playing"); } catch { setState("gone"); }
  };
  const len = note?.seconds ?? seconds;
  return (
    <div className="vn">
      <button type="button" className="pl" onClick={() => void toggle()} disabled={state === "loading" || state === "gone"} aria-label={state === "playing" ? "Pause the voice note" : "Play the voice note"}>{state === "playing" ? I.pause : I.play}</button>
      <span className={`wave${state === "playing" ? " live" : ""}`}>{Array.from({ length: 26 }, (_, i) => <i key={i} style={{ height: `${6 + Math.round(Math.abs(Math.sin(i * 1.7)) * 18)}px`, animationDelay: `${(i % 7) * 0.08}s` }} />)}</span>
      <small>{state === "gone" ? "No longer kept" : `${Math.floor(len / 60)}:${String(len % 60).padStart(2, "0")}`}</small>
    </div>
  );
}

const MCOL = [["#FF9600", "#E07C00"], ["#1CB0F6", "#1899D6"], ["#58CC02", "#58A700"], ["#CE82FF", "#A568CC"]];
function Story({ s, name }: { s: MoneyStory; name: string }) {
  const BANDS = s.now.band.names;
  const chapters = [...s.months].reverse();
  const acc = s.months.filter((m) => m.accuracy !== null).map((m) => ({ month: new Date(`${m.month}-15`).toLocaleDateString("en-GB", { month: "short" }), value: m.accuracy as number, label: "" }));
  const goals = s.months.filter((m) => m.goalNow !== null);
  const target = goals[goals.length - 1]?.goalTarget ?? 0;
  const live = s.months.find((m) => m.status === "live");
  return (
    <>
      <div className="storygrid"><div className="mr-a">
      <div className="stitle"><h1>{name}'s money story so far</h1><p>Always up to date. Each monthly report adds a chapter.</p></div>
      {live ? <div className="nowline"><span className="dot" /><span><b>{s.now.monthName} so far:</b> <Txt s={live.line || "nothing yet"} />.</span></div> : null}
      <section className="sec live">
        <h3>Band by month</h3><div className="sh">{plural(s.months.length, "month")}</div>
        <div className="path3" style={{ gridTemplateColumns: `repeat(${Math.min(4, s.months.length)}, 1fr)` }}>{s.months.slice(-4).map((m, i, a) => <div key={m.month} className={`p3${i === a.length - 1 ? " on" : ""}`}><small>{new Date(`${m.month}-15`).toLocaleDateString("en-GB", { month: "short" }).toUpperCase()}</small><b>{BANDS[m.band] ?? ""}</b></div>)}</div>
        {acc.length ? <><div className="sub3">How close {name} gets to the plan</div><div className="acc"><AccChart pts={acc.slice(-4)} /></div></> : null}
        {goals.length && target ? <><div className="sub3">{goals[goals.length - 1]?.goalName ?? "Goal"}, end of each month · goal <Amt n={target} /></div>
          <div className="cols" role="img" aria-label={goals.map((g) => `${g.month}: ${g.goalNow ?? 0}`).join(", ")}>{goals.slice(-4).map((g, i, a) => <div className="cl" key={g.month}><b><Amt n={g.goalNow ?? 0} /></b><i className={i === a.length - 1 ? "now" : ""} style={{ ["--h" as string]: `${Math.min(88, ((g.goalNow ?? 0) / target) * 88)}px` }} />{new Date(`${g.month}-15`).toLocaleDateString("en-GB", { month: "short" })}</div>)}</div></> : null}
      </section>
      </div><div className="mr-b">
      <section className="sec">
        <h3>Chapters</h3><div className="sh">One for each monthly report</div>
        <div style={{ marginTop: 8 }}>{chapters.map((c, i) => { const col = MCOL[(Number(c.month.slice(5)) + 3) % MCOL.length] ?? ["#58CC02", "#58A700"]; return (
          <div className="chap" key={c.month}><span className="mo" style={{ ["--c" as string]: col[0], ["--d" as string]: col[1] }}>{new Date(`${c.month}-15`).toLocaleDateString("en-GB", { month: "short" }).toUpperCase()}</span><div><b>{c.title}</b><span><Txt s={c.line} /></span></div>{c.status === "live" ? <span className="new">So far</span> : i === 0 || (i === 1 && chapters[0]?.status === "live") ? <span className="new">New</span> : <span />}</div>
        ); })}</div>
      </section>
      </div></div>
    </>
  );
}
const plural = (n: number, w: string): string => `${n} ${w}${n === 1 ? "" : "s"}`;

/** The way in, on Today: the month just finished in its first week, then this month so far. */
export function ReportEntry({ api, childId, name, onOpen }: { api: MoneyApi; childId: string; name: string; onOpen: (month: string) => void }) {
  const [latest, setLatest] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setLatest(null);
    api.reportMonths(childId).then((r) => { if (live) setLatest(r.latest); }, () => { if (live) setLatest(null); });
    return () => { live = false; };
  }, [api, childId]);
  if (!latest) return null;
  const now = new Date();
  const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const monthName = new Date(`${latest}-15`).toLocaleDateString("en-GB", { month: "long" });
  const finished = latest < thisMonth;
  return (
    <button type="button" className="pa-repentry" onClick={() => { onOpen(latest); }}>
      <span className="ic">{I.doc}</span>
      <span><b>{finished ? `${name}'s ${monthName}` : `${name}'s ${monthName} so far`}{finished ? <span className="new">New</span> : null}</b><span>{finished ? "The monthly report · about three minutes" : "The monthly report, building as the month goes"}</span></span>
      <i className="rc">{I.chev}</i>
    </button>
  );
}

/** The money story's way in, on the Money tab. */
export function StoryEntry({ name, onOpen }: { name: string; onOpen: () => void }) {
  return (
    <button type="button" className="pa-repentry" onClick={onOpen}>
      <span className="ic" style={{ background: "#EAF8DD" }}>{PIC.story("#3D7300")}</span>
      <span><b>{name}'s money story so far</b><span>Always up to date; each monthly report adds a chapter</span></span>
      <i className="rc">{I.chev}</i>
    </button>
  );
}
