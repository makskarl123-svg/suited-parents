/**
 * Family onboarding, the PARENT lane (Karl approved 6 Dec 2026, "100% agree"; approved = frozen).
 * Built to the prototype: suited-marketing/fintech/screens/family-onboarding (template.html, review/round3 shots)
 * and launch/FAMILY_ONBOARDING_SPEC.md §3. Same markup and classes as the prototype, styles in onboarding.css.
 *
 *   welcome → account (Apple, Google, email) → add children → money rules → first topic → plan (Stripe on the web)
 *   → bank (Lean, simulated; UAE only) → each child's account (IBAN, simulated) → QR per child → home
 *
 * Reached only through /join?invite=<code> (main.tsx) by a guardian the Money service lets in (familyOnboarding).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { QRCodeSVG } from "qrcode.react";
import { SignIn } from "@clerk/clerk-react";
import { Dirham } from "../dirham";
import { OnboardingApi, type CallRole, type Day, type Kid, type LinkCode, type OnboardingRecord, type OnboardingState, type PocketMoney } from "./api";
import { askStore, type AskLink } from "./ask";
import { useParent } from "./auth";

export const MONEY_API: string = (import.meta.env["VITE_MONEY_API_URL"] as string | undefined) ?? "/api";
const LEARNER: string = ((import.meta.env["VITE_LEARNER_URL"] as string | undefined) ?? "https://suited.so").replace(/\/$/, "");
export const INVITE_KEY = "suited.invite";
const CONSENT_KEY = "suited.fob.consent";

type Step = "welcome" | "account" | "verify" | "signin" | "add" | "rules" | "topic" | "plan" | "bank" | "child" | "kids" | "home";
const PARENT_STEPS: Step[] = ["add", "rules", "topic", "plan", "bank", "child", "kids", "home"];

const KCOL = ["#FF9600", "#1CB0F6", "#CE82FF", "#58CC02"];
const TOPIC_SPR: Record<string, string> = { money: "coins", earning: "trophy", spending: "bag", saving: "target", giving: "heart", grow: "rocket", safety: "magnifier" };
const DAY_CHIPS: [string, Day][] = [["Mon", 1], ["Tue", 2], ["Wed", 3], ["Thu", 4], ["Fri", 5], ["Sat", 6], ["Sun", 0]];
const DAYN: Record<number, string> = { 0: "Sunday", 1: "Monday", 2: "Tuesday", 3: "Wednesday", 4: "Thursday", 5: "Friday", 6: "Saturday" };
const ORDER: Day[] = [1, 2, 3, 4, 5, 6, 0];
const DOMAINS = ["financial-literacy", "entrepreneurship", "critical-thinking", "communication", "career-path", "digital-presence", "life-infrastructure"];
const BANKS: [string, string, string][] = [["Emirates NBD", "EN", "#1CB0F6"], ["ADCB", "A", "#FF4B4B"], ["First Abu Dhabi Bank", "FA", "#58CC02"], ["Mashreq", "M", "#FF9600"], ["Dubai Islamic Bank", "DI", "#CE82FF"], ["RAKBANK", "R", "#111A14"]];
const WALL = Array.from({ length: 27 }, (_, i) => `/onboarding/wall/${String(i).padStart(2, "0")}.webp`);
const TILT = [-2.5, 1.5, -1.5, 2.5, -2, 2];
/** The child's goal pictures (the prototype's 13 bespoke goal sprites). */
const GOALS = new Set(["game", "headphones", "bike", "scooter", "trainers", "blocks", "art", "books", "ticket", "trip", "gift", "big", "other"]);
const FACES: [string, string][] = [["frank", "Frank"], ["amara", "Amara"], ["kaida", "Kaida"], ["keith", "Keith"], ["ziggy", "Ziggy"], ["camila", "Camila"], ["jono", "J'ono"]];

/** A child while the parent is still typing: son/daughter and grade start unpicked. */
type Draft = Omit<Kid, "rel" | "grade"> & { rel?: "son" | "daughter"; grade?: number };
const newDraft = (): Draft => ({ name: "", pm: { freq: "weekly", days: [5], dom: 1, amount: 20 }, rw: { amount: 20, per: "topic" }, topic: { key: "saving", reward: 25 } });
/** Who the grown-up is to the child, and the name each prefills (editable: Mum can become Mama, Dad can become Baba). */
const ROLES: [CallRole, string, string][] = [["mum", "Mum", "Mum"], ["dad", "Dad", "Dad"], ["grandma", "Grandma", "Grandma"], ["grandpa", "Grandpa", "Grandpa"], ["aunt", "Aunt", "Aunty"], ["uncle", "Uncle", "Uncle"], ["other", "Other", ""]];
const labelOk = (s: string | undefined): boolean => !!s && /^[\p{L}\p{M}' -]{1,20}$/u.test(s.trim()) && !!s.trim();
const complete = (d: Draft): d is Kid => !!d.name.trim() && !!d.rel && !!d.grade && !!d.callMe && labelOk(d.callMe.label);

const D = () => <Dirham />;
const ord = (n: number): string => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
const andList = (a: string[]): string => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1] ?? ""}`);
function when(pm: PocketMoney): string {
  if (pm.freq === "monthly") return pm.dom === "last" ? "on the last day of every month" : `on the ${ord(pm.dom)} of every month`;
  const ds = ORDER.filter((d) => pm.days.includes(d)).map((d) => DAYN[d] ?? "");
  return pm.freq === "biweekly" ? `every other ${ds[0] ?? "Friday"}` : `every ${andList(ds)}`;
}
const she = (k: Draft): string => (k.rel === "son" ? "he" : "she");
const her = (k: Draft): string => (k.rel === "son" ? "his" : "her");

function readInvite(): string { try { return localStorage.getItem(INVITE_KEY) ?? ""; } catch { return ""; } }

export function Flow() {
  const auth = useParent();
  const api = useMemo(() => new OnboardingApi(MONEY_API, auth.headers), [auth.headers]);
  const [step, setStepRaw] = useState<Step>("welcome");
  const [st, setSt] = useState<OnboardingState | null>(null);
  const [rec, setRec] = useState<OnboardingRecord | null>(null);
  // Child first: a child's ask link pre-fills the first child's name (the parent still picks the rest).
  const [ask, setAsk] = useState<AskLink | null>(() => askStore.get());
  const [kids, setKids] = useState<Draft[]>(() => [{ ...newDraft(), name: askStore.get()?.name ?? "" }]);
  const [sameAll, setSameAll] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [pendingName, setPendingName] = useState("");

  const setStep = useCallback((s: Step) => { setStepRaw(s); setErr(null); window.scrollTo(0, 0); }, []);
  const adopt = useCallback((r: OnboardingRecord | null) => {
    setRec(r);
    if (r?.children.length) setKids(r.children);
    if (r) setSameAll(r.sameForAll);
  }, []);

  // Signed in: what the service says about this guardian, then resume where they were.
  useEffect(() => {
    if (!auth.ready || !auth.signedIn) return;
    const alive = { v: true };
    const stillHere = (): boolean => alive.v;
    setLoading(true);
    void (async () => {
      try {
        const s = await api.state();
        if (!alive.v) return;
        setSt(s);
        if (!s.allowed) { setBlocked(true); return; }
        // Child first: forget an ask that has run out or was already used.
        const a = askStore.get();
        if (a && !a.accepted) {
          const ok = await api.ask(a.code).then((v) => v.ok).catch(() => false);
          if (!stillHere()) return;
          if (!ok) { askStore.clear(); setAsk(null); }
        }
        let r = s.record ?? null;
        let consented = false;
        try { consented = sessionStorage.getItem(CONSENT_KEY) === "1"; } catch { /* ignore */ }
        if (!r && consented) {
          r = (await api.start(readInvite(), pendingName || auth.firstName || undefined, "AE")).record;
          try { sessionStorage.removeItem(CONSENT_KEY); } catch { /* ignore */ }
        }
        if (!stillHere()) return;
        adopt(r);
        const sid = new URLSearchParams(window.location.search).get("checkout");
        if (!r) { setStepRaw("account"); return; }
        if (sid) { window.history.replaceState(null, "", "/join"); setStepRaw("plan"); return; }
        const resume = (PARENT_STEPS as string[]).includes(r.step) ? (r.step as Step) : "add";
        setStepRaw(r.doneAt ? "home" : resume);
      } catch (e) {
        if (alive.v) setErr(e instanceof Error ? e.message : "Something went wrong. Try again.");
      } finally { if (alive.v) setLoading(false); }
    })();
    return () => { alive.v = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per sign-in
  }, [auth.ready, auth.signedIn, api]);

  /** Save the children and the step, then move on. */
  const saveAnd = async (next: Step, extra?: { sameForAll?: boolean; region?: "AE" | "other" }) => {
    if (!kids.every(complete)) return;
    setBusy(true); setErr(null);
    try { const { record } = await api.save({ step: next, children: kids, ...(extra ?? {}) }); adopt(record); setStep(next); }
    catch (e) { setErr(e instanceof Error ? e.message : "Something went wrong."); }
    finally { setBusy(false); }
  };
  const uae = (rec?.region ?? "AE") === "AE";
  const afterPlan: Step = uae ? "bank" : "kids";

  const parentMode = PARENT_STEPS.includes(step);
  const fobMode = parentMode ? "parent" : "auth";

  if (auth.signedIn && blocked) {
    return (
      <div className="fob" data-mode="auth" data-pstep="none"><div className="app" data-mode="auth" data-step="invite"><Side />
        <section className="panel"><div className="panel-in"><div className="step on"><div className="mobile-mark">Suited</div>
          <div className="eyebrow">For the grown-up</div><h1>This sign-up is by invitation for now</h1>
          <p className="lead">Thanks for your interest in Suited. We'll let you know as soon as it opens.</p>
          <div className="actions"><a className="cta" href="https://www.suited.ae">Visit suited.ae</a></div>
          <div className="links"><button className="link muted" onClick={auth.signOut}>Sign out</button></div>
        </div></div></section></div></div>
    );
  }

  return (
    <div className="fob" data-mode={fobMode} data-pstep={step === "home" ? "p6" : step}>
      <div className="app" data-mode={parentMode ? "parent" : "auth"} data-step={step}>
        <Side />
        <section className="panel">
          <div className="panel-in">
            {step === "welcome" ? <Welcome onContinue={() => setStep(auth.signedIn ? (rec ? "add" : "account") : "account")} onLogin={() => setStep("signin")} /> : null}
            {step === "account" ? <Account signedIn={auth.signedIn} err={err} busy={busy || loading} onLogin={() => setStep("signin")}
              onSocial={async (p) => { setErr(null); try { await auth.social(p); } catch (e) { setErr((e as Error).message); } }}
              onConsent={async () => {
                // Already signed in (Log in, or back from Apple/Google without a record): open the family record now.
                setBusy(true); setErr(null);
                try { const { record } = await api.start(readInvite(), auth.firstName, "AE"); adopt(record); setStep("add"); }
                catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
              }}
              onEmail={async (first, email, pw) => {
                setBusy(true); setErr(null); setPendingName(first);
                try { const r = await auth.email(first, email, pw); if (r === "verify") setStep("verify"); }
                catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
              }} /> : null}
            {step === "verify" ? <Verify err={err} busy={busy} onVerify={async (code) => {
              setBusy(true); setErr(null);
              try { await auth.verify(code); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
            }} onBack={() => setStep("account")} /> : null}
            {step === "signin" ? <LogIn mode={auth.mode} onBack={() => setStep("welcome")} /> : null}
          </div>
        </section>
      </div>

      <div className="parent">
        <div className="pcol">
          {err && parentMode ? <p className="psub small" role="alert" style={{ color: "#C23B3B" }}>{err}</p> : null}
          {step === "add" ? <AddKids kids={kids} setKids={setKids} busy={busy} onNext={() => void saveAnd("rules")} /> : null}
          {step === "rules" && kids.every(complete) ? <Rules kids={kids} setKids={setKids} same={sameAll} setSame={setSameAll} busy={busy} onNext={() => void saveAnd("topic", { sameForAll: sameAll })} /> : null}
          {step === "topic" && kids.every(complete) && st ? <TopicStep kids={kids} setKids={setKids} st={st} busy={busy} onNext={() => void saveAnd("plan")} /> : null}
          {step === "plan" && st ? <Plan api={api} st={st} rec={rec} kids={kids.length} onRecord={adopt} onNext={() => void saveAnd(afterPlan)} /> : null}
          {step === "bank" ? <Bank api={api} rec={rec} onRecord={adopt} onNext={() => void saveAnd("child")} onNotUae={() => void saveAnd("kids", { region: "other" })} /> : null}
          {step === "child" ? <ChildAccounts api={api} kids={kids as Kid[]} onRecord={adopt} onNext={() => void saveAnd("kids")} /> : null}
          {step === "kids" ? <KidsQr api={api} kids={kids as Kid[]} ask={ask} onAsk={(a) => { setAsk(a); if (a) askStore.set(a); else askStore.clear(); }} onDone={async () => { try { adopt((await api.done()).record); setStep("home"); } catch (e) { setErr((e as Error).message); } }} /> : null}
          {step === "home" && rec && st ? <Home api={api} rec={rec} st={st} onRecord={adopt} /> : null}
        </div>
        <nav className="tabs" aria-label="Sections"><Tabs /></nav>
      </div>
      {st?.tester && auth.signedIn ? <TesterTools api={api} rec={rec} onReset={() => { adopt(null); setKids([{ ...newDraft(), name: ask?.name ?? "" }]); setStep("account"); }} onRecord={(r) => { adopt(r); setStep("home"); }} /> : null}
    </div>
  );
}

/* ── the green wall (iPad landscape and laptop), as the /auth page ── */
function Side() {
  const cols = [0, 1, 2].map((c) => WALL.filter((_, i) => i % 3 === c));
  return (
    <section className="side" aria-hidden="true">
      <div className="wall">
        {cols.map((tiles, c) => (
          <div className="wcol" key={c}><div className="wtrack" style={{ animation: `${c === 1 ? "fob-wDown" : "fob-wUp"} ${[34, 40, 46][c] ?? 40}s linear infinite` }}>
            {[...tiles, ...tiles].map((src, i) => <div className="wtile" key={i} style={{ transform: `rotate(${TILT[(c + i) % TILT.length] ?? 0}deg)` }}><img src={src} alt="" decoding="async" /></div>)}
          </div></div>
        ))}
      </div>
      <div className="mark">Suited</div>
      <div className="wallcard">
        <div className="eyebrow">Learn by doing</div>
        <h2>Real skills.<br /><span>Actually fun.</span></h2>
        <div className="faces">{FACES.map(([k, n]) => <img key={k} src={`/onboarding/faces/${k}.webp`} alt={n} title={n} />)}</div>
        <div className="chips"><span>7 domains</span><span>1,400+ lessons</span><span>Games + missions</span></div>
      </div>
    </section>
  );
}

const Spr = ({ k }: { k: string }) => <img className="spr" src={`/onboarding/spr/${k}.svg`} alt="" />;

/* ── P1 Welcome (everyone) ── */
function Welcome({ onContinue, onLogin }: { onContinue: () => void; onLogin: () => void }) {
  return (
    <div className="step on" id="welcome">
      <div className="whero"><div className="warch" /><img src="/onboarding/squad.webp" alt="The Suited Seven" /></div>
      <h1 className="wh1">Welcome to Suited<span>money and life skills, <mark>together.</mark></span></h1>
      <div className="wl">
        <div className="wli"><span className="ws"><Spr k="wallet" /></span><div><b>Pocket money, rewards and goals in one place</b><span>You set the rules</span></div></div>
        <div className="wli"><span className="ws"><Spr k="bulb" /></span><div><b>Your kids learn real money and life skills</b><span>1,400+ fun lessons, 7 life skills</span><i className="doms">{DOMAINS.map((d) => <img key={d} src={`/onboarding/dom/${d}.svg`} alt="" />)}</i></div></div>
        <div className="wli"><span className="ws"><Spr k="heart" /></span><div><b>Grow together</b><span>See their progress and habits every month</span></div></div>
      </div>
      <div className="actions"><button className="cta" onClick={onContinue}>Continue</button></div>
      <p className="wlogin">Already have an account? <button className="link" onClick={onLogin}>Log in</button></p>
      <div className="wfoot"><a href={`${LEARNER}/pair`}><button tabIndex={-1}>Child joining? Scan to join</button></a><span /><a href={`${LEARNER}/class-login`}><button tabIndex={-1}>School code</button></a><span /><a href={`${LEARNER}/teacher`}><button tabIndex={-1}>Teacher</button></a></div>
    </div>
  );
}

/* ── P2 Create account ── */
function Account({ signedIn, err, busy, onSocial, onEmail, onConsent, onLogin }: { signedIn: boolean; err: string | null; busy: boolean; onSocial: (p: "apple" | "google") => Promise<void>; onEmail: (first: string, email: string, pw: string) => Promise<void>; onConsent: () => Promise<void>; onLogin: () => void }) {
  const [first, setFirst] = useState("");
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [ok, setOk] = useState(false);
  const agree = (v: boolean) => { setOk(v); try { if (v) sessionStorage.setItem("suited.fob.consent", "1"); else sessionStorage.removeItem("suited.fob.consent"); } catch { /* ignore */ } };
  return (
    <div className="step on" id="p1">
      <div className="mobile-mark">Suited</div>
      <div className="eyebrow">For the grown-up</div>
      <h1>Create your family account</h1>
      {!signedIn ? (<>
        <div className="social">
          <button className="sbtn apple" disabled={!ok || busy} onClick={() => void onSocial("apple")}><svg width="18" height="20" viewBox="0 0 17 20" fill="#fff"><path d="M14.1 10.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9-1.7 0-3.3 1-4.2 2.6-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8s2 .8 3.4.8c1.4 0 2.3-1.3 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9 0 0-2.7-1-2.7-4.1zM11.6 3c.7-.9 1.2-2 1-3.2-1 0-2.3.7-3 1.6-.7.8-1.2 2-1.1 3.1 1.2.1 2.4-.6 3.1-1.5z" /></svg>Continue with Apple</button>
          <button className="sbtn" disabled={!ok || busy} onClick={() => void onSocial("google")}><svg width="18" height="18" viewBox="0 0 48 48"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" /><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" /><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" /><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" /></svg>Continue with Google</button>
        </div>
        <div className="or">or with email</div>
        <div className="fields two">
          <label className="field full"><span>Your first name</span><input value={first} onChange={(e) => setFirst(e.target.value)} autoComplete="given-name" maxLength={40} /></label>
          <label className="field full"><span>Email</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value.trim())} autoComplete="email" /></label>
          <label className="field full"><span>Password</span><input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /></label>
        </div>
      </>) : null}
      <label className="check"><input type="checkbox" checked={ok} onChange={(e) => agree(e.target.checked)} /><span>I'm the parent or carer, and I agree to the <a href="https://www.suited.ae/terms" target="_blank" rel="noreferrer">Terms</a> and <a href="https://www.suited.ae/privacy" target="_blank" rel="noreferrer">Privacy Policy</a></span></label>
      {err ? <p className="lead" role="alert" style={{ color: "#C23B3B", fontSize: 14 }}>{err}</p> : null}
      <div className="actions">
        {signedIn
          ? <button className="cta" disabled={!ok || busy} onClick={() => void onConsent()}>Continue</button>
          : <button className="cta" disabled={!ok || busy || !first.trim() || !/^\S+@\S+\.\S+$/.test(email) || pw.length < 8} onClick={() => void onEmail(first.trim(), email, pw)}>{busy ? "Creating..." : "Create account"}</button>}
      </div>
      {!signedIn ? <div className="links"><button className="link" onClick={onLogin}>I already have an account</button><a className="link muted" href={`${LEARNER}/pair`}>I'm not a grown-up</a></div> : null}
    </div>
  );
}

/* The emailed code (Clerk verifies the email before the account exists). */
function Verify({ err, busy, onVerify, onBack }: { err: string | null; busy: boolean; onVerify: (code: string) => Promise<void>; onBack: () => void }) {
  const [code, setCode] = useState("");
  return (
    <div className="step on" id="verify">
      <div className="mobile-mark">Suited</div>
      <div className="eyebrow">For the grown-up</div>
      <h1>Check your email</h1>
      <p className="lead">We sent you a 6-digit code. Type it here to finish your account.</p>
      <div className="fields"><label className="field full"><span>Code</span><input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} /></label></div>
      {err ? <p className="lead" role="alert" style={{ color: "#C23B3B", fontSize: 14 }}>{err}</p> : null}
      <div className="actions"><button className="cta" disabled={code.length !== 6 || busy} onClick={() => void onVerify(code)}>{busy ? "Checking..." : "Verify"}</button></div>
      <div className="links"><button className="link muted" onClick={onBack}>Back</button></div>
    </div>
  );
}

/* "Log in": today's sign-in, unchanged (Clerk). */
function LogIn({ mode, onBack }: { mode: "clerk" | "dev"; onBack: () => void }) {
  return (
    <div className="step on" id="signin">
      <div className="mobile-mark">Suited</div>
      {mode === "clerk" ? <SignIn routing="virtual" forceRedirectUrl="/join" signUpForceRedirectUrl="/join" /> : <p className="lead">Development: use the account step.</p>}
      <div className="links"><button className="link muted" onClick={onBack}>Back to welcome</button></div>
    </div>
  );
}

/* ── P3 Add your children ── */
function AddKids({ kids, setKids, busy, onNext }: { kids: Draft[]; setKids: (k: Draft[]) => void; busy: boolean; onNext: () => void }) {
  const set = (i: number, patch: Partial<Draft>) => setKids(kids.map((k, j) => (j === i ? { ...k, ...patch } : k)));
  const first = kids[0]?.name.trim() || "Noor";
  return (
    <div className="pstep on" id="p-add">
      <div className="h1">Add your child</div>
      <p className="psub">Their guide will greet them by name.</p>
      <div className="addhero" aria-hidden="true">
        <div className="addguides">{["ziggy", "camila", "kaida"].map((g) => <span key={g}><img src={`/onboarding/guides/${g}.webp`} alt="" /></span>)}</div>
        <div className="addcard"><small>A MESSAGE FROM THEIR GUIDE</small><b>Hi <span className="kn">{first}</span>! Ready for your first adventure?</b></div>
      </div>
      <div id="kidCards">
        {kids.map((k, i) => (
          <div className="kidcardp" key={k.id ?? `new-${i}`}>
            {kids.length > 1 ? <div className="kch"><b>Child {i + 1}</b><button className="krm" onClick={() => setKids(kids.filter((_, j) => j !== i))}>Remove</button></div> : null}
            <label className="addname"><span>Child's first name</span><div className="addfield"><i className="addav" style={{ background: KCOL[i % 4] }}>{(k.name || "?").charAt(0).toUpperCase()}</i><input value={k.name} maxLength={16} autoComplete="off" placeholder="First name" onChange={(e) => set(i, { name: e.target.value.replace(/^\s+/, "") })} /></div></label>
            <div className="segs">
              <button className="segbig" aria-pressed={k.rel === "son"} onClick={() => set(i, { rel: "son" })}>Son</button>
              <button className="segbig" aria-pressed={k.rel === "daughter"} onClick={() => set(i, { rel: "daughter" })}>Daughter</button>
            </div>
            <div className="lbl sm">Grade</div>
            <div className="gchips">{[1, 2, 3, 4, 5, 6, 7].map((g) => <button key={g} className="gchip" aria-pressed={k.grade === g} onClick={() => set(i, { grade: g, topic: { ...k.topic, key: k.grade === g ? k.topic.key : "saving" } })}>{g}</button>)}</div>
            <div className="lbl sm">You are <span className="kn">{k.name.trim() || "their"}</span>{k.name.trim() ? "'s" : ""}</div>
            <div className="rchips">{ROLES.map(([role, label, call]) => <button key={role} className="gchip" aria-pressed={k.callMe?.role === role} onClick={() => {
              if (k.callMe?.role === role) return;
              set(i, { callMe: { role, label: call } });
              if (role === "other") window.setTimeout(() => document.getElementById(`callme-${i}`)?.focus(), 30);
            }}>{label}</button>)}</div>
            {k.callMe ? <label className="addname callme"><span>What does {k.name.trim() || "your child"} call you?</span>
              <input id={`callme-${i}`} value={k.callMe.label} maxLength={20} autoComplete="off" placeholder="For example Mama"
                onChange={(e) => set(i, { callMe: { role: k.callMe?.role ?? "other", label: e.target.value.replace(/[^\p{L}\p{M}' -]/gu, "").replace(/^\s+/, "") } })} /></label> : null}
          </div>
        ))}
      </div>
      {kids.length < 4 ? <button className="addmore" onClick={() => setKids([...kids, newDraft()])}><i>+</i>Add another child</button> : null}
      <button className="bigbtn" disabled={busy || !kids.every(complete)} onClick={onNext}>Continue</button>
    </div>
  );
}

function KidTabs({ kids, cur, onPick }: { kids: Kid[]; cur: number; onPick: (i: number) => void }) {
  if (kids.length < 2) return null;
  return <div className="kidtabs">{kids.map((k, i) => <button key={k.id ?? i} aria-pressed={i === cur} onClick={() => onPick(i)}><i style={{ background: KCOL[i % 4] }}>{k.name.charAt(0)}</i>{k.name}</button>)}</div>;
}

/** Three preset amounts and "Other" (1 to 500). */
function Amounts({ presets, value, onPick, label }: { presets: number[]; value: number; onPick: (n: number) => void; label: string }) {
  const preset = presets.includes(value);
  const [typed, setTyped] = useState(preset ? "" : String(value));
  useEffect(() => { if (presets.includes(value)) setTyped(""); }, [value, presets]);
  return (
    <div className="amts">
      {presets.map((n) => <button key={n} className="amt" aria-pressed={value === n} onClick={() => onPick(n)}><D />{n}</button>)}
      <label className="amt custom" aria-pressed={!preset}><D /><input inputMode="numeric" maxLength={3} placeholder="Other" aria-label={label} value={preset ? typed : typed || String(value)}
        onChange={(e) => { const v = e.target.value.replace(/\D/g, "").slice(0, 3); setTyped(v); const n = Math.min(500, Number(v) || 0); if (n >= 1) onPick(n); }} /></label>
    </div>
  );
}

/* ── P4 Money rules, per child ── */
function Rules({ kids, setKids, same, setSame, busy, onNext }: { kids: Kid[]; setKids: (k: Kid[]) => void; same: boolean; setSame: (v: boolean) => void; busy: boolean; onNext: () => void }) {
  const [cur, setCur] = useState(0);
  const k = kids[cur] ?? kids[0];
  if (!k) return null;
  const pm = k.pm;
  const apply = (fn: (k: Kid) => Kid, all = same) => {
    const next = kids.map((x, i) => (i === cur ? fn(x) : x));
    const src = next[cur];
    setKids(all && src ? next.map((x) => ({ ...x, pm: { ...src.pm, days: [...src.pm.days] }, rw: { ...src.rw } })) : next);
  };
  const setPm = (p: Partial<PocketMoney>) => apply((x) => ({ ...x, pm: { ...x.pm, ...p } }));
  const tapDay = (d: Day) => {
    if (pm.freq === "biweekly") { setPm({ days: [d] }); return; }
    if (pm.days.includes(d)) { if (pm.days.length > 1) setPm({ days: pm.days.filter((x) => x !== d) }); }
    else setPm({ days: [...pm.days, d] });
  };
  const list = same ? kids : [k];
  return (
    <div className="pstep on" id="p-rules">
      <div className="h1">Money rules</div>
      <p className="psub">You set the rules. Change them any time.</p>
      <KidTabs kids={kids} cur={cur} onPick={setCur} />
      {kids.length > 1 ? <label className="same"><input type="checkbox" checked={same} onChange={(e) => { setSame(e.target.checked); if (e.target.checked) apply((x) => x, true); }} /><span>Use the same for all children</span></label> : null}
      <div className="rule"><div className="rh"><span className="sw" style={{ background: "#FFF4D1" }}><Spr k="coins" /></span><div><b>Pocket money</b><small>How often</small></div></div>
        <div className="seg3">
          {([["weekly", "Weekly"], ["biweekly", "Every two weeks"], ["monthly", "Monthly"]] as const).map(([f, l]) => <button key={f} aria-pressed={pm.freq === f} onClick={() => setPm({ freq: f, ...(f === "biweekly" ? { days: [pm.days[0] ?? 5] } : {}) })}>{l}</button>)}
        </div>
        {pm.freq !== "monthly" ? <div className="days">{DAY_CHIPS.map(([l, d]) => <button key={l} aria-pressed={pm.days.includes(d)} onClick={() => tapDay(d)}>{l}</button>)}</div> : (
          <div className="dom"><label><span>Day of the month</span><select value={String(pm.dom)} onChange={(e) => setPm({ dom: e.target.value === "last" ? "last" : Number(e.target.value) })}>
            {Array.from({ length: 28 }, (_, i) => <option key={i} value={i + 1}>{ord(i + 1)}</option>)}<option value="last">Last day of the month</option>
          </select></label></div>
        )}
        <small className="rl">How much</small>
        <Amounts presets={[10, 20, 50]} value={pm.amount} onPick={(n) => setPm({ amount: n })} label="Custom amount" />
      </div>
      <p className="hintline">Most families start with <D />20 a week.</p>
      <div className="rule"><div className="rh"><span className="sw" style={{ background: "#E8F7EA" }}><Spr k="trophy" /></span><div><b>Reward for learning</b><small>Sent when you approve it</small></div></div>
        <Amounts presets={[10, 20, 50]} value={k.rw.amount} onPick={(n) => apply((x) => ({ ...x, rw: { ...x.rw, amount: n } }))} label="Custom reward" />
        <div className="seg3 two">
          <button aria-pressed={k.rw.per === "topic"} onClick={() => apply((x) => ({ ...x, rw: { ...x.rw, per: "topic" } }))}>Per finished topic</button>
          <button aria-pressed={k.rw.per === "set"} onClick={() => apply((x) => ({ ...x, rw: { ...x.rw, per: "set" } }))}>Per lesson set</button>
        </div>
      </div>
      <div className="rulesum">{list.map((x) => <p key={x.id ?? x.name}><b>{x.name}</b> gets <D />{x.pm.amount} {when(x.pm)}, plus <D />{x.rw.amount} for every {x.rw.per === "topic" ? "topic" : "lesson set"} {she(x)} finishes.</p>)}</div>
      <button className="bigbtn" disabled={busy} onClick={onNext}>Continue</button>
    </div>
  );
}

/* ── P4b First topic and its reward, per child (only the grade's 3 or 4 recommended money topics) ── */
function TopicStep({ kids, setKids, st, busy, onNext }: { kids: Kid[]; setKids: (k: Kid[]) => void; st: OnboardingState; busy: boolean; onNext: () => void }) {
  const [cur, setCur] = useState(0);
  const k = kids[cur] ?? kids[0];
  const topics = st.topics ?? {};
  const recsOf = (x: Kid): string[] => st.topicsByGrade?.[String(x.grade)] ?? ["saving"];
  // A topic outside the grade's list (the grade changed) falls back to the first recommended.
  useEffect(() => {
    if (kids.some((x) => !recsOf(x).includes(x.topic.key))) setKids(kids.map((x) => (recsOf(x).includes(x.topic.key) ? x : { ...x, topic: { ...x.topic, key: recsOf(x)[0] ?? "saving" } })));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on entry
  }, []);
  if (!k) return null;
  const set = (patch: Partial<Kid["topic"]>) => setKids(kids.map((x, i) => (i === cur ? { ...x, topic: { ...x.topic, ...patch } } : x)));
  return (
    <div className="pstep on" id="p-topic">
      <div className="h1">Pick <span className="kn">{k.name}</span>'s first topic</div>
      <p className="psub">Recommended for Grade {k.grade}. <span className="kn">{k.name}</span> starts it straight away.</p>
      <KidTabs kids={kids} cur={cur} onPick={setCur} />
      <div className="topics">
        {recsOf(k).map((id) => {
          const T = topics[id];
          if (!T) return null;
          return <button key={id} className="topic" aria-pressed={k.topic.key === id} onClick={() => set({ key: id })}><span className="sw"><img src={`/onboarding/spr/${TOPIC_SPR[id] ?? "target"}.svg`} alt="" /></span><div><b>{T.name}</b><small>4 lessons · starts with "{T.first[k.grade - 1] ?? T.first[2]}"</small></div><i className="tick" /></button>;
        })}
      </div>
      <p className="topicmore"><i className="doms">{DOMAINS.map((d) => <img key={d} src={`/onboarding/dom/${d}.svg`} alt="" />)}</i><span>Suited covers 7 life skills. Assign more topics any time in the app.</span></p>
      <div className="rule"><div className="rh"><span className="sw" style={{ background: "#E8F7EA" }}><Spr k="trophy" /></span><div><b>Reward for finishing it</b><small>Sent when you approve it</small></div></div>
        <Amounts presets={[10, 25, 50]} value={k.topic.reward} onPick={(n) => set({ reward: n })} label="Custom topic reward" />
      </div>
      <div className="rulesum">{kids.map((x) => <p key={x.id ?? x.name}><D />{x.topic.reward} when <b>{x.name}</b> finishes {topics[x.topic.key]?.name ?? ""}.</p>)}</div>
      <button className="bigbtn" disabled={busy} onClick={onNext}>Continue</button>
    </div>
  );
}

/* ── P5 Choose your plan (Stripe Checkout on the web; founding members skip payment) ── */
function Plan({ api, st, rec, kids, onRecord, onNext }: { api: OnboardingApi; st: OnboardingState; rec: OnboardingRecord | null; kids: number; onRecord: (r: OnboardingRecord) => void; onNext: () => void }) {
  const prices = st.prices ?? { annual: 899, monthly: 89, founding: 499, extraChild: 149 };
  const [plan, setPlan] = useState<"annual" | "monthly" | "founding">(st.foundingOpen ? "founding" : "annual");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [paid, setPaid] = useState(rec?.plan?.status === "paid");
  const [deferred, setDeferred] = useState(false);
  const extra = Math.max(0, kids - 2);
  const done = rec?.plan?.status === "paid" || rec?.plan?.status === "founding";
  // Back from Stripe: confirm the session on the server, then "You're a member".
  useEffect(() => {
    const sid = new URLSearchParams(window.location.search).get("checkout") ?? sessionStorage.getItem("suited.fob.checkout");
    if (!sid || sid === "cancel") return;
    sessionStorage.removeItem("suited.fob.checkout");
    setBusy(true);
    api.confirm(sid).then((r) => { onRecord(r.record); if (r.paid) { setPaid(true); window.setTimeout(onNext, 1100); } else setErr("The payment didn't go through. Try again."); })
      .catch((e: unknown) => setErr((e as Error).message)).finally(() => setBusy(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on return
  }, []);
  const pay = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await api.plan(st.foundingMember ? "founding" : plan);
      if (r.record) onRecord(r.record);
      if (r.checkoutUrl) { const u = new URL(r.checkoutUrl); window.location.assign(u.toString()); return; }
      if (r.deferred) { setDeferred(true); window.setTimeout(onNext, 1400); return; }
      onNext();
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  if (paid) return <div className="pstep on" id="p-plan"><div className="h1">Choose your plan</div><div className="paid"><i className="tick big" /><b>You're a member</b><small>Receipt sent to {st.email ?? "your email"}</small></div></div>;
  return (
    <div className="pstep on" id="p-plan">
      <div className="h1">Choose your plan</div>
      <p className="psub">One membership covers learning and Suited Money.</p>
      {st.foundingMember ? <div className="foundon"><span className="sw" style={{ background: "#FFF4D1" }}><Spr k="ticket" /></span><div><b>Founding membership active</b><small>Thanks for joining at Launch Day. Nothing to pay today.</small></div><i className="tick" /></div> : (
        <div id="planPick">
          {st.foundingOpen ? <button className="plan founding" aria-pressed={plan === "founding"} onClick={() => setPlan("founding")}><span className="tag">Founding offer</span><div><b>Founding family</b><small>For the first families, every year you stay</small></div><div className="pr"><b><D />{prices.founding}</b><small>a year</small></div></button> : null}
          <button className="plan best" aria-pressed={plan === "annual"} onClick={() => setPlan("annual")}><span className="tag">Most families choose this</span><div><b>Annual</b><small className="save">Best value · save <D />{prices.monthly * 12 - prices.annual} a year vs monthly</small></div><div className="pr"><b><D />{prices.annual}</b><small>a year</small><small className="pm">about <D />{Math.round(prices.annual / 12)} a month</small></div></button>
          <button className="plan" aria-pressed={plan === "monthly"} onClick={() => setPlan("monthly")}><div><b>Monthly</b><small>Cancel any time</small></div><div className="pr"><b><D />{prices.monthly}</b><small>a month</small></div></button>
          <p className="psub small">{extra > 0 ? <>Covers {kids} children: 2 included, plus <D />{prices.extraChild} a year for each extra child ({extra} × <D />{prices.extraChild}).</> : <>Covers up to 2 children. Each extra child <D />{prices.extraChild} a year.</>}</p>
        </div>
      )}
      {deferred ? <div className="paid"><i className="tick big" /><b>Plan saved</b><small>Nothing to pay today.</small></div> : null}
      {err ? <p className="psub small" role="alert" style={{ color: "#C23B3B" }}>{err}</p> : null}
      {!deferred ? <button className="bigbtn" disabled={busy} onClick={() => (done ? onNext() : void pay())}>{busy ? "One moment..." : st.foundingMember || done ? "Continue" : "Continue to payment"}</button> : null}
      {!st.foundingMember && st.payments?.enabled && st.payments.testMode ? <p className="stnote">Payment by Stripe (test mode: no real money).</p> : null}
    </div>
  );
}

/* ── P6a Connect your bank (Lean, simulated) ── */
function Bank({ api, rec, onRecord, onNext, onNotUae }: { api: OnboardingApi; rec: OnboardingRecord | null; onRecord: (r: OnboardingRecord) => void; onNext: () => void; onNotUae: () => void }) {
  const [pick, setPick] = useState<[string, string, string] | null>(null);
  const [busy, setBusy] = useState(false);
  const connected = rec?.bank?.status === "connected" ? rec.bank : null;
  const approve = async () => { if (!pick) return; setBusy(true); try { onRecord((await api.bank({ bank: pick[0] })).record); } finally { setBusy(false); } };
  const later = async () => { setBusy(true); try { onRecord((await api.bank({ later: true })).record); onNext(); } finally { setBusy(false); } };
  return (
    <div className="pstep on" id="p-bank">
      <div className="h1">Connect your bank</div>
      <p className="psub">Connect your bank so pocket money and rewards arrive instantly. Licensed partners handle all funds.</p>
      <div className="lean">Waiting on Lean: this step is simulated</div>
      {connected ? (
        <div className="bankdone"><i className="tick big" /><b>Bank connected</b><small>{connected.bank} ·· {connected.last4} · automatic pocket money and rewards</small><button className="bigbtn" onClick={onNext}>Continue</button></div>
      ) : pick ? (
        <div className="bankapp">
          <div className="bahead"><span className="bi" style={{ background: pick[2] }}>{pick[1]}</span><b>{pick[0]}</b><small>Opened from Suited</small></div>
          <b className="baq">Allow Suited to set up automatic payments?</b>
          <ul><li className="pmw">Pocket money for every child, on the days you set</li><li>Rewards when you approve them</li><li>You can stop this any time</li></ul>
          <button className="bigbtn" disabled={busy} onClick={() => void approve()}>{busy ? "Approving..." : "Approve"}</button>
        </div>
      ) : (
        <div className="banks">{BANKS.map((b) => <button key={b[0]} className="bank" onClick={() => setPick(b)}><span className="bi" style={{ background: b[2] }}>{b[1]}</span>{b[0]}</button>)}</div>
      )}
      {!connected && !pick ? <><button className="plink" disabled={busy} onClick={() => void later()}>Do it later</button><button className="plink" onClick={onNotUae}>Not in the UAE? Skip this (Suited Money is UAE only)</button></> : null}
    </div>
  );
}

/* ── P6b Each child's own account (IBAN; simulated check; balance and transactions on by default) ── */
function ChildAccounts({ api, kids, onRecord, onNext }: { api: OnboardingApi; kids: Kid[]; onRecord: (r: OnboardingRecord) => void; onNext: () => void }) {
  const one = kids.length === 1;
  const k0 = kids[0];
  return (
    <div className="pstep on" id="p-child">
      <div className="h1">{one && k0 ? <>Add <span className="kn">{k0.name}</span>'s account</> : "Add your children's accounts"}</div>
      <p className="psub">{one && k0 ? <>Pocket money and rewards go straight to <span className="kn">{k0.name}</span>'s own account. Licensed partners handle all funds.</> : "Pocket money and rewards go straight to each child's own account. Licensed partners handle all funds."}</p>
      <div id="childForms">{kids.map((k, i) => <AccountForm key={k.id ?? i} api={api} kid={k} i={i} one={one} onRecord={onRecord} />)}</div>
      <button className="bigbtn" onClick={onNext}>Continue</button>
    </div>
  );
}

function AccountForm({ api, kid, i, one, onRecord }: { api: OnboardingApi; kid: Kid; i: number; one: boolean; onRecord: (r: OnboardingRecord) => void }) {
  const [holder, setHolder] = useState("");
  const [iban, setIban] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const a = kid.account;
  const add = async (body: { holder: string; iban: string } | { later: true }) => {
    if (!kid.id) return;
    setBusy(true); setErr(null);
    try { onRecord((await api.account(kid.id, body)).record); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="acct">
      {one ? null : <div className="kch"><b><i style={{ background: KCOL[i % 4] }}>{kid.name.charAt(0)}</i>{kid.name}</b></div>}
      {!a ? (
        <div className="aform">
          <label className="field"><span>Account holder name</span><input value={holder} onChange={(e) => setHolder(e.target.value)} autoComplete="off" /></label>
          <label className="field"><span>IBAN</span><input value={iban} placeholder="AE07 0331 2345 6789 0123 456" onChange={(e) => setIban(e.target.value.toUpperCase())} autoComplete="off" /></label>
          <p className="psub small">{kid.name} will see the balance and recent payments in Suited. Nobody can move money from the app.</p>
          {err ? <p className="psub small" role="alert" style={{ color: "#C23B3B" }}>{err}</p> : null}
          <button className="bigbtn" disabled={busy || holder.trim().length < 2 || iban.replace(/\s/g, "").length < 23} onClick={() => void add({ holder: holder.trim(), iban })}>{busy ? "Checking..." : "Add account"}</button>
          <div className="noacct"><b>No account yet?</b><span>Many UAE banks offer free children's accounts. Open one in minutes, then add it here.</span><button className="plink" disabled={busy} onClick={() => void add({ later: true })}>Add it later</button></div>
        </div>
      ) : a.status === "found" ? (
        <div className="adone"><i className="tick" /><div><b>Account found at {a.bank}</b><small>{kid.name}'s balance and recent payments now show in the Money tab.</small></div></div>
      ) : (
        <div className="adone later"><div><b>Added later</b><small>Learning works now. Money switches on when you add {kid.name}'s account.</small></div></div>
      )}
    </div>
  );
}

/* ── P7 Get each child started: same room, one scan ──
 * Karl's platform standard (9 Dec): the in-room QR is single use and lasts 15 minutes, so it is fetched again a minute
 * before it runs out (and when the tab comes back after it ran out) while this screen is open. "Not together right
 * now?" makes the sent link and short code (single use, 2 days). "Cancel these codes" stops every live code for that
 * child. Child first: the child who asked from their own device has no QR; their ask is accepted here and their device
 * moves on by itself. */
const REFRESH_EARLY = 60_000;
function KidsQr({ api, kids, ask, onAsk, onDone }: { api: OnboardingApi; kids: Kid[]; ask: AskLink | null; onAsk: (a: AskLink | null) => void; onDone: () => Promise<void> }) {
  const askKid = ask ? (kids.find((k) => !!k.id && k.id === ask.childId) ?? kids.find((k) => !!ask.name && k.name.trim().toLowerCase() === ask.name.toLowerCase()) ?? kids[0]) : undefined;
  const [askFailed, setAskFailed] = useState(false);
  const askId = askKid?.id && !askFailed ? askKid.id : undefined;
  const [qr, setQr] = useState<Record<string, LinkCode>>({});
  const [remote, setRemote] = useState<Record<string, LinkCode>>({});
  const [linked, setLinked] = useState<Record<string, boolean>>({});
  const [fb, setFb] = useState<Record<string, boolean>>({});
  const [sent, setSent] = useState<Record<string, boolean>>({});
  const timers = useRef<Record<string, number>>({});
  const linkedRef = useRef<Record<string, boolean>>({});
  const alive = useRef(true);
  const live = (): boolean => alive.current;
  const started = useRef(false);
  const without = <T,>(m: Record<string, T>, id: string): Record<string, T> => Object.fromEntries(Object.entries(m).filter(([k]) => k !== id));

  const fetchQr = useCallback(async (id: string): Promise<void> => {
    window.clearTimeout(timers.current[id]);
    if (linkedRef.current[id] || !alive.current) return;
    try {
      const c = await api.link(id, "qr");
      if (!live()) return;
      if (c.status === "connected") { linkedRef.current[id] = true; setLinked((m) => ({ ...m, [id]: true })); return; }
      setQr((m) => ({ ...m, [id]: c }));
      const left = c.expiresAt ? Date.parse(c.expiresAt) - Date.now() - REFRESH_EARLY : 14 * 60_000;
      timers.current[id] = window.setTimeout(() => { void fetchQr(id); }, Math.max(5_000, left));
    } catch {
      timers.current[id] = window.setTimeout(() => { void fetchQr(id); }, 15_000);
    }
  }, [api]);

  useEffect(() => {
    alive.current = true;
    const pending = timers.current;
    if (started.current) return;
    started.current = true;
    void (async () => {
      // What stands already: who is linked, and a link or code sent earlier (a parent coming back sees it).
      try {
        const r = await api.links();
        const l = Object.fromEntries(r.links.map((x) => [x.childId, x.status === "connected"]));
        linkedRef.current = { ...l }; setLinked(l);
        const rem = r.links.filter((x) => x.remote).map((x) => [x.childId, { childId: x.childId, status: "waiting" as const, kind: "remote" as const, ...x.remote }] as const);
        setRemote(Object.fromEntries(rem)); setFb(Object.fromEntries(rem.map(([id]) => [id, true])));
      } catch { /* the poll below catches up */ }
      // Child first: the ask is for this child; no QR for them.
      if (ask && askKid?.id && !ask.accepted) {
        try { await api.acceptAsk(ask.code, askKid.id); onAsk({ ...ask, childId: askKid.id, accepted: true }); }
        catch { setAskFailed(true); onAsk(null); void fetchQr(askKid.id); }
      }
      // One child at a time: each code replaces that child's earlier one, and the service writes them in turn.
      for (const k of kids) if (k.id && k.id !== (ask ? askKid?.id : undefined)) await fetchQr(k.id);
    })();
    return () => { alive.current = false; Object.values(pending).forEach((t) => window.clearTimeout(t)); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per visit to this step
  }, []);

  // Back on the tab after a code ran out (a phone asleep, another app): a fresh QR at once.
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState !== "visible") return;
      for (const [id, c] of Object.entries(qr)) if (c.expiresAt && Date.parse(c.expiresAt) - Date.now() < REFRESH_EARLY) void fetchQr(id);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [qr, fetchQr]);

  // "Noor is linked" the moment her device scans; her codes stop refreshing.
  useEffect(() => {
    const t = window.setInterval(() => {
      api.links().then((r) => {
        const l = Object.fromEntries(r.links.map((x) => [x.childId, x.status === "connected"]));
        for (const [id, on] of Object.entries(l)) if (on) window.clearTimeout(timers.current[id]);
        linkedRef.current = { ...l }; setLinked(l);
      }).catch(() => undefined);
    }, 3000);
    return () => window.clearInterval(t);
  }, [api]);

  const notTogether = async (id: string) => {
    setFb((m) => ({ ...m, [id]: true }));
    if (remote[id]?.code) return;
    try { const c = await api.link(id, "remote"); setRemote((m) => ({ ...m, [id]: c })); } catch { /* "..." stays; tapping again retries */ setFb((m) => ({ ...m, [id]: true })); }
  };
  const send = async (k: Kid) => {
    const c = k.id ? remote[k.id] : undefined;
    if (!c?.url || !k.id) return;
    const text = `Open this on your device to join Suited: ${c.url}`;
    try { if (typeof navigator.share === "function") await navigator.share({ title: "Join Suited", text, url: c.url }); else await navigator.clipboard.writeText(c.url); } catch { /* closed */ }
    setSent((m) => ({ ...m, [k.id as string]: true }));
  };
  const cancel = async (id: string) => {
    try { await api.revokeLinks(id); } catch { return; }
    setRemote((m) => without(m, id));
    setQr((m) => without(m, id));
    setFb((m) => ({ ...m, [id]: false })); setSent((m) => ({ ...m, [id]: false }));
    void fetchQr(id);
  };
  const k0 = kids[0];
  return (
    <div className="pstep on" id="p-kids">
      <div className="h1">{kids.length === 1 && k0 ? <>Get <span className="kn">{k0.name}</span> started</> : "Get your children started"}</div>
      {kids.some((k) => k.id !== askId) ? <p className="psub">Same room, one scan: open Suited on your child's device, tap "Scan to join" and point it at the code.</p> : null}
      <div id="pairCards">
        {kids.map((k) => {
          const id = k.id ?? k.name; const c = qr[id]; const r = remote[id];
          if (askId && id === askId) {
            return (
              <div className="kidscan" key={id}>
                <div className="kask">
                  {linked[id] ? <span className="linked"><i className="tick" />{k.name} is linked</span> : <><b>{k.name}'s device will move on by itself</b><span>No code needed: {k.name} asked from {her(k)} own device.</span></>}
                </div>
              </div>
            );
          }
          return (
            <div className="kidscan" key={id}>
              <b className="ksh">Scan this on {k.name}'s device</b>
              <div className="kqr">
                {c?.url ? <div className="qr" aria-label={`QR code for ${k.name}`}><QRCodeSVG value={c.url} size={512} level="M" marginSize={0} style={{ width: "100%", height: "100%" }} /></div> : <div className="qr" />}
                {linked[id] ? <span className="linked"><i className="tick" />{k.name} is linked</span> : null}
              </div>
              <button className="kbtn ghost" disabled={!c?.url} onClick={() => { if (c?.url) window.location.assign(c.url); }}>{k.name} will use this device</button>
              <button className="plink" onClick={() => void notTogether(id)}>Not together right now?</button>
              {fb[id] ? <div className="kfb"><button className="kbtn" disabled={!r?.url} onClick={() => void send(k)}>{sent[id] ? `Link sent to ${k.name}` : `Send ${k.name} a link`}</button><span>or type <b>{r?.code ?? "..."}</b> on {k.name}'s device</span><small>Works once, for 2 days</small></div> : null}
              {!linked[id] && (fb[id] || r) ? <button className="plink" onClick={() => void cancel(id)}>Cancel these codes</button> : null}
            </div>
          );
        })}
      </div>
      <button className="plink" onClick={() => void onDone()}>Done for now</button>
    </div>
  );
}

/* ── P8 Parent home: the magic moment ── */
function Home({ api, rec, st, onRecord }: { api: OnboardingApi; rec: OnboardingRecord; st: OnboardingState; onRecord: (r: OnboardingRecord) => void }) {
  const [cur, setCur] = useState(0);
  const k = rec.children[cur] ?? rec.children[0];
  if (!k) return null;
  const i = rec.children.indexOf(k);
  const n = rec.notices.find((x) => x.childId === k.id);
  const topic = st.topics?.[k.topic.key];
  const act = async (a: "cheer" | "match" | "edit") => { if (n) onRecord((await api.notice(n.id, a)).record); };
  const res = n?.action === "cheer" ? `Cheer sent. ${k.name} sees it on ${her(k)} goal.` : n?.action === "match" ? null : n?.action === "edit" ? "Edit opens the goal: change the name or the amount, or pause it." : null;
  return (
    <div className="pstep on" id="p6">
      <div className="ptop">
        {rec.children.map((c, j) => <button key={c.id ?? j} className="kid" aria-pressed={j === i} onClick={() => setCur(j)}><span className="av" style={{ background: KCOL[j % 4] }}>{c.name.charAt(0)}</span><span className="kn">{c.name}</span></button>)}
        <button className="bell" aria-label="What needs you"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#111A14" strokeWidth="2.2" strokeLinecap="round"><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0" /></svg></button>
      </div>
      {n ? (
        <div className="notif">
          <div className="nh"><span className="av sm" style={{ background: KCOL[i % 4] }}>{k.name.charAt(0)}</span><div><b><span className="kn">{k.name}</span> finished {her(k)} first lesson</b><small>{topic?.name ?? ""} · lesson {n.lesson} of 4 · just now</small></div></div>
          {n.goal ? <div className="ng"><span className="sw"><img src={`/onboarding/goals/${GOALS.has(n.goal.key) ? n.goal.key : "other"}.svg`} alt="" /></span><div><b><span className="kn">{k.name}</span> set {her(k)} first goal: {n.goal.name}, <D />{n.goal.amount}</b><small>It's live on {her(k)} home now</small></div></div> : null}
          <div className="na"><button className="nbtn" onClick={() => void act("cheer")}>Cheer</button><button className="nbtn ghost" onClick={() => void act("match")}>Match it</button><button className="nbtn ghost" onClick={() => void act("edit")}>Edit</button></div>
          {n.action ? <div className="nres">{res ?? <>You'll add <D />1 for every <D />2 {k.name} saves towards it.</>}</div> : null}
        </div>
      ) : null}
      <div className="lbl">Working on</div>
      <div className="reward" style={{ cursor: "default" }}><div className="sw" style={{ background: "#1CB0F6" }}><Spr k={TOPIC_SPR[k.topic.key] ?? "coins"} /></div><div className="txt"><div className="say">{topic?.name ?? ""} <em>·</em> <D />{k.topic.reward}</div><small>{n ? 1 : 0} of 4 lessons · you send it with one tap</small></div></div>
      {n?.goal ? <div className="reward" style={{ cursor: "default" }}><div className="sw" style={{ background: "#FFC800" }}><img src={`/onboarding/goals/${GOALS.has(n.goal.key) ? n.goal.key : "other"}.svg`} alt="" /></div><div className="txt"><div className="say">{n.goal.name} <em>·</em> <D />{n.goal.amount}</div><small>{k.name}'s first goal · <D />0 saved</small></div></div> : null}
    </div>
  );
}

function Tabs() {
  const icon = (d: ReactNode, on = false) => <svg viewBox="0 0 24 24" fill={on ? "currentColor" : "none"} fillOpacity={on ? 0.12 : 0} stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">{d}</svg>;
  return (<>
    <button className="tab" aria-current="page">{icon(<path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z" />, true)}Today</button>
    <button className="tab">{icon(<><rect x="3" y="6" width="18" height="13" rx="3" /><path d="M3 10h18" /></>)}Money</button>
    <div className="givewrap"><button className="give" aria-label="Give"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg></button>Give</div>
    <button className="tab">{icon(<path d="M7 4h10v5a5 5 0 0 1-10 0zM12 14v4M8 20h8M7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4" />)}Rewards</button>
    <button className="tab">{icon(<><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" /></>)}Settings</button>
  </>);
}

/* Testers only (TESTER_USERS on the Money service): start again, and play what the child lane will send. */
function TesterTools({ api, rec, onReset, onRecord }: { api: OnboardingApi; rec: OnboardingRecord | null; onReset: () => void; onRecord: (r: OnboardingRecord) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="testertools">
      <button className="tt-btn" onClick={() => setOpen(!open)}>Tester</button>
      {open ? (
        <div className="tt-menu">
          <button disabled={busy} onClick={() => { if (!window.confirm("Reset onboarding? Your setup is cleared and you start again from the account step.")) return; setBusy(true); void api.reset().then(() => { setOpen(false); onReset(); }).finally(() => { setBusy(false); }); }}>Reset onboarding</button>
          {rec?.children.map((c) => c.id ? <button key={c.id} disabled={busy} onClick={() => { setBusy(true); void api.simulateFirstLesson(c.id as string).then((r) => { setOpen(false); onRecord(r.record); }).finally(() => { setBusy(false); }); }}>Simulate {c.name}'s first lesson and goal</button> : null)}
        </div>
      ) : null}
    </div>
  );
}
