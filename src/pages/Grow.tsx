/**
 * Growing the child's money, the parent's side:
 *   - BoostsDue (Today): what Suited worked out (family interest for last month, a goal match), each paid with one tap.
 *   - GrowCard (Money): set family interest and match a goal jar.
 *   - EidiyaCard (Money): make an Eidiya link to share with family, see every gift, turn a link off.
 * Behind the familyInterest and eidiyaLinks features. Nothing here moves money on its own: the parent taps Pay, and
 * the payment goes the usual way (parent-pays: copy the details into the banking app).
 */
import { useCallback, useEffect, useState } from "react";
import { ApiError, type BoostDue, type BoostsView, type GiftLink, type GiftsView, type MoneyApi, type Payment } from "../api";
import { aed, Amt, Txt } from "../dirham";

type Run = (k: string, fn: () => Promise<unknown>) => Promise<void>;
interface JarLite { id: string; name: string; balance: number; target?: number }

const SIM = "Waiting on Lean: this step is simulated";
/** The shared simulated note (lean-sim answers only, after a success). */
export function SimNote({ on }: { on: boolean }) {
  return on ? <div className="pa-note" role="status">{SIM}</div> : null;
}

function useBoosts(api: MoneyApi, childId: string, enabled: boolean): [BoostsView | null, (b: BoostsView) => void, () => Promise<void>] {
  const [b, setB] = useState<BoostsView | null>(null);
  const load = useCallback(async () => {
    try { setB((await api.boosts(childId)).boosts); } catch { setB(null); }
  }, [api, childId]);
  useEffect(() => { if (enabled) void load(); }, [enabled, load]);
  return [b, setB, load];
}

/* ───────────── Today: what is waiting to be paid ───────────── */

export function BoostsDue({ api, childId, name, busy, run, afterSend, on }: { api: MoneyApi; childId: string; name: string; busy: string | null; run: Run; afterSend: (p: Payment | undefined) => void; on: boolean }) {
  const [b, setB] = useBoosts(api, childId, on);
  const [sim, setSim] = useState(false);
  if (!on || !b || b.due.length === 0) return sim ? <SimNote on /> : null;
  const pay = (d: BoostDue) => void run(`boost-${d.id}`, async () => {
    const r = await api.payBoost(childId, d.id);
    setB(r.boosts); setSim(!!r.simulated);
    afterSend(r.payment);
  });
  const skip = (d: BoostDue) => void run(`boost-${d.id}`, async () => { setB((await api.skipBoost(childId, d.id)).boosts); return "Skipped"; });
  return (
    <>
      {b.due.map((d) => (
        <article key={d.id} className="pa-post">
          <div className="pa-meta">Only you · worked out by Suited</div>
          <div className="pa-say">{d.kind === "interest" ? <>{name} earned <em><Amt n={d.amount} /></em> family interest</> : <>{name} saved: you owe <em><Amt n={d.amount} /></em></>}</div>
          <div className="pa-why"><Txt s={d.kind === "interest" && d.base !== undefined ? `For ${d.month ? monthName(d.month) : "last month"}, on ${aed(d.base)} ${name} kept saved the whole month.` : d.line} /></div>
          <div className="pa-acts">
            <button type="button" className="pa-btn" disabled={busy === `boost-${d.id}`} onClick={() => { pay(d); }}>Pay <Amt n={d.amount} /></button>
            <button type="button" className="pa-btn ghost" disabled={busy === `boost-${d.id}`} onClick={() => { skip(d); }}>Skip this one</button>
          </div>
        </article>
      ))}
      <SimNote on={sim} />
    </>
  );
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthName = (m: string): string => MONTHS[Number(m.slice(5, 7)) - 1] ?? m;

/* ───────────── Money: family interest and goal matching ───────────── */

export function GrowCard({ api, childId, name, jars, busy, run, on }: { api: MoneyApi; childId: string; name: string; jars: JarLite[]; busy: string | null; run: Run; on: boolean }) {
  const [b, setB] = useBoosts(api, childId, on);
  const [editing, setEditing] = useState<null | "interest" | string>(null);
  const [rate, setRate] = useState(5);
  const [cap, setCap] = useState(25);
  const [kind, setKind] = useState<"ratio" | "bonus">("ratio");
  const [per, setPer] = useState(2);
  const [bonus, setBonus] = useState(20);
  const [mcap, setMcap] = useState(50);
  const [sim, setSim] = useState(false);
  if (!on || !b) return null;
  const i = b.interest;
  const goalJars = jars.filter((j) => j.id !== "spend");
  const saveInterest = () => void run("interest", async () => { const r = await api.setInterest(childId, { ratePct: rate, capPerMonth: cap }); setB(r.boosts); setSim(!!r.simulated); setEditing(null); return `Family interest is on from next month: ${String(rate)}% a month`; });
  const stopInterest = () => void run("interest", async () => { setB((await api.stopInterest(childId)).boosts); return "Family interest is off"; });
  const saveMatch = (jarId: string) => void run(`match-${jarId}`, async () => {
    const r = await api.addMatch(childId, kind === "ratio" ? { jarId, kind, add: 1, per, cap: mcap } : { jarId, kind, add: bonus, cap: bonus });
    setB(r.boosts); setSim(!!r.simulated); setEditing(null); return `Matched. ${name} will see it on the jar`;
  });
  const stopMatch = (id: string) => void run(`match-${id}`, async () => { setB((await api.stopMatch(childId, id)).boosts); return "Match stopped"; });
  return (
    <div className="pa-card">
      <div className="pa-row" style={{ justifyContent: "space-between" }}><div className="pa-h2">Grow {name}'s savings</div>{b.earned.interest + b.earned.match > 0 ? <span className="pa-chip ok"><Amt n={b.earned.interest + b.earned.match} /> added</span> : null}</div>
      <div className="pa-muted" style={{ marginBottom: 10 }}>Suited works it out. You see it on Today and pay it with one tap. Nothing is sent on its own.</div>

      <div className="pa-lrow" style={{ alignItems: "flex-start" }}>
        <div className="pa-grow">
          <b className="din" style={{ fontSize: 16 }}>Family interest</b>
          <div className="pa-muted">{i ? <Txt s={`${String(i.ratePct)}% a month, up to ${aed(i.capPerMonth)}. Earned on the lowest ${name} keeps in the jars each month.${i.paused ? " Paused." : ""}`} /> : `Pay ${name} interest on what they keep saved, so they watch their money grow.`}</div>
        </div>
        {editing !== "interest" ? <button type="button" className="pa-btn ghost small" onClick={() => { setRate(i?.ratePct ?? 5); setCap(i?.capPerMonth ?? 25); setEditing("interest"); }}>{i ? "Change" : "Set up"}</button> : null}
      </div>
      {editing === "interest" ? (
        <div style={{ padding: "6px 0 12px" }}>
          <div className="pa-eyebrow">Rate a month</div>
          <div className="pa-amounts">{[1, 2, 5, 10].map((v) => <button key={v} type="button" className="pa-amt" aria-pressed={rate === v} onClick={() => { setRate(v); }}>{v}%</button>)}</div>
          <div className="pa-eyebrow" style={{ marginTop: 10 }}>Most it can earn in a month</div>
          <div className="pa-amounts">{[10, 25, 50, 100].map((v) => <button key={v} type="button" className="pa-amt" aria-pressed={cap === v} onClick={() => { setCap(v); }}><Amt n={v} /></button>)}</div>
          <div className="pa-muted" style={{ marginTop: 8 }}><Txt s={`On ${aed(100)} kept saved all month, ${name} earns ${aed(Math.min(cap, rate))}. Starts next month.`} /></div>
          <div className="pa-acts">
            <button type="button" className="pa-btn" disabled={busy === "interest"} onClick={saveInterest}>Save</button>
            {i ? <button type="button" className="pa-btn ghost" disabled={busy === "interest"} onClick={stopInterest}>Turn off</button> : null}
            <button type="button" className="pa-btn ghost" onClick={() => { setEditing(null); }}>Cancel</button>
          </div>
        </div>
      ) : null}

      <div className="pa-eyebrow" style={{ marginTop: 12 }}>Match a goal</div>
      {goalJars.length === 0 ? <div className="pa-muted">When {name} makes a jar for something, you can add to it here.</div> : null}
      {goalJars.map((j) => {
        const m = b.matches.find((x) => x.jarId === j.id);
        return (
          <div key={j.id}>
            <div className="pa-lrow">
              <div className="pa-grow"><b>{j.name}</b><div className="pa-muted">{m ? <Txt s={m.kind === "bonus" ? `You add ${aed(m.add)} when ${name} reaches the goal` : `You add 1 for every ${String(m.per ?? 1)} ${name} saves, up to ${aed(m.cap)}`} /> : j.target ? <Txt s={`${aed(j.balance)} of ${aed(j.target)}`} /> : <Txt s={aed(j.balance)} />}</div></div>
              {m ? <button type="button" className="pa-btn ghost small" disabled={busy === `match-${m.id}`} onClick={() => { stopMatch(m.id); }}>Stop</button>
                : editing !== j.id ? <button type="button" className="pa-btn ghost small" onClick={() => { setKind(j.target ? "bonus" : "ratio"); setEditing(j.id); }}>Match it</button> : null}
            </div>
            {editing === j.id ? (
              <div style={{ padding: "6px 0 12px" }}>
                <div className="pa-amounts">
                  <button type="button" className="pa-amt" aria-pressed={kind === "ratio"} onClick={() => { setKind("ratio"); }}>As {name} saves</button>
                  {j.target ? <button type="button" className="pa-amt" aria-pressed={kind === "bonus"} onClick={() => { setKind("bonus"); }}>At the goal</button> : null}
                </div>
                {kind === "ratio" ? (
                  <>
                    <div className="pa-amounts" style={{ marginTop: 8 }}>{[2, 1].map((v) => <button key={v} type="button" className="pa-amt" aria-pressed={per === v} onClick={() => { setPer(v); }}>1 for every {v}</button>)}</div>
                    <div className="pa-eyebrow" style={{ marginTop: 8 }}>Up to</div>
                    <div className="pa-amounts">{[25, 50, 100].map((v) => <button key={v} type="button" className="pa-amt" aria-pressed={mcap === v} onClick={() => { setMcap(v); }}><Amt n={v} /></button>)}</div>
                  </>
                ) : (
                  <div className="pa-amounts" style={{ marginTop: 8 }}>{[10, 20, 50].map((v) => <button key={v} type="button" className="pa-amt" aria-pressed={bonus === v} onClick={() => { setBonus(v); }}><Amt n={v} /></button>)}</div>
                )}
                <div className="pa-acts">
                  <button type="button" className="pa-btn" disabled={busy === `match-${j.id}`} onClick={() => { saveMatch(j.id); }}>Match {j.name}</button>
                  <button type="button" className="pa-btn ghost" onClick={() => { setEditing(null); }}>Cancel</button>
                </div>
              </div>
            ) : null}
          </div>
        );
      })}
      <SimNote on={sim} />
    </div>
  );
}

/* ───────────── Money: Eidiya links ───────────── */

export function EidiyaCard({ api, childId, name, busy, run, on }: { api: MoneyApi; childId: string; name: string; busy: string | null; run: Run; on: boolean }) {
  const [g, setG] = useState<GiftsView | null>(null);
  const [making, setMaking] = useState(false);
  const [occasion, setOccasion] = useState("Eid al-Fitr");
  const [suggest, setSuggest] = useState<number | null>(100);
  const [sim, setSim] = useState(false);
  const [fresh, setFresh] = useState<GiftLink | null>(null);
  const load = useCallback(async () => { try { setG(await api.gifts(childId)); } catch { setG(null); } }, [api, childId]);
  useEffect(() => { if (on) void load(); }, [on, load]);
  if (!on || !g) return null;
  if (!g.available) {
    return (
      <div className="pa-card">
        <div className="pa-h2">Eidiya links</div>
        <div className="pa-muted">Coming with Suited Money: a link you share with family so they can send {name} Eidiya straight to {name}'s own account, from their own bank. You'll see every gift.</div>
      </div>
    );
  }
  const make = () => void run("gift-make", async () => {
    try {
      const r = await api.createGiftLink(childId, { occasion, ...(suggest ? { suggestedAmount: suggest } : {}) });
      setFresh(r.link); setSim(!!r.simulated); setMaking(false); await load();
      return "Link ready to share";
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) { await load(); }
      throw e;
    }
  });
  const close = (l: GiftLink) => void run(`gift-${l.id}`, async () => { await api.closeGiftLink(childId, l.id); await load(); return "Link turned off. Gifts already sent stay"; });
  const share = (l: GiftLink) => `https://wa.me/?text=${encodeURIComponent(`Send ${name} ${l.occasion} money, straight to ${name}'s own account: ${l.paymentUrl}`)}`;
  const ends = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return (
    <div className="pa-card">
      <div className="pa-row" style={{ justifyContent: "space-between" }}><div className="pa-h2">Eidiya links</div>{!making ? <button type="button" className="pa-btn ghost small" onClick={() => { setMaking(true); }}>New link</button> : null}</div>
      <div className="pa-muted" style={{ marginBottom: 8 }}>Share a link with family. They send {name} a gift from their own bank, once. They see only {name}'s first name.</div>
      {making ? (
        <div style={{ padding: "4px 0 12px" }}>
          <div className="pa-eyebrow">Occasion</div>
          <div className="pa-amounts">{g.occasions.map((o) => <button key={o} type="button" className="pa-amt" aria-pressed={occasion === o} onClick={() => { setOccasion(o); }}>{o}</button>)}</div>
          <div className="pa-eyebrow" style={{ marginTop: 10 }}>Suggested amount</div>
          <div className="pa-amounts">{[50, 100, 200].map((v) => <button key={v} type="button" className="pa-amt" aria-pressed={suggest === v} onClick={() => { setSuggest(v); }}><Amt n={v} /></button>)}<button type="button" className="pa-amt" aria-pressed={suggest === null} onClick={() => { setSuggest(null); }}>Let them choose</button></div>
          <div className="pa-muted" style={{ marginTop: 8 }}><Txt s={`Up to ${aed(1000)} a gift. The link ends after 14 days, or when you turn it off.`} /></div>
          <div className="pa-acts">
            <button type="button" className="pa-btn" disabled={busy === "gift-make"} onClick={make}>Make the link</button>
            <button type="button" className="pa-btn ghost" onClick={() => { setMaking(false); }}>Cancel</button>
          </div>
        </div>
      ) : null}
      {fresh ? <ShareRow link={fresh} wa={share(fresh)} /> : null}
      <SimNote on={sim} />
      {g.links.map((l) => (
        <div key={l.id} className="pa-lrow" style={{ alignItems: "flex-start" }}>
          <div className="pa-grow">
            <b>{l.occasion}</b> <span className={`pa-chip ${l.status === "open" ? "ok" : "off"}`}>{l.status === "open" ? `Open until ${ends(l.expiresAt)}` : l.status === "closed" ? "Turned off" : "Ended"}</span>
            {l.received.filter((x) => x.status === "confirmed").map((x) => (
              <div key={x.id} className="pa-muted" style={{ marginTop: 4 }}><b><Amt n={x.amount} /></b> from {x.fromName}{x.note ? <> · “{x.note}”</> : null}</div>
            ))}
            {l.received.length === 0 ? <div className="pa-muted" style={{ marginTop: 4 }}>No gifts yet</div> : <div className="pa-muted" style={{ marginTop: 4 }}>Total <Amt n={l.total} /></div>}
          </div>
          {l.status === "open" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <a className="pa-btn ghost small" href={share(l)} target="_blank" rel="noreferrer">Share</a>
              <button type="button" className="pa-btn ghost small" disabled={busy === `gift-${l.id}`} onClick={() => { close(l); }}>Turn off</button>
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function ShareRow({ link, wa }: { link: GiftLink; wa: string }) {
  const [done, setDone] = useState(false);
  const copy = () => { const ok = () => { setDone(true); setTimeout(() => { setDone(false); }, 1400); }; try { void navigator.clipboard.writeText(link.paymentUrl).then(ok, ok); } catch { ok(); } };
  return (
    <div className="pa-card" style={{ background: "#F2FBEA", margin: "6px 0 10px" }}>
      <div className="pa-eyebrow">Your {link.occasion} link</div>
      <div className="pa-copy"><span><small>Link</small>{link.paymentUrl.replace(/^https?:\/\//, "").slice(0, 44)}…</span><button type="button" onClick={copy}>{done ? "Copied" : "Copy"}</button></div>
      <a className="pa-btn block" href={wa} target="_blank" rel="noreferrer" style={{ marginTop: 10, textAlign: "center" }}>Share on WhatsApp</a>
    </div>
  );
}
