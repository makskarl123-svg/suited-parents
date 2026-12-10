import { useEffect, useMemo, useState } from "react";
import { ApiError, MoneyApi, type ChildSummary } from "./api";
import { loadFeatures, setFeatures } from "./features";
import { AuthProvider, useIdentity } from "./auth";
import { Family } from "./pages/Family";
import { Connect, codeFromLink } from "./pages/Connect";

// In development the Vite proxy maps /api → the Money sandbox. In production
// the app is told where the service lives.
const API_BASE: string = (import.meta.env["VITE_MONEY_API_URL"] as string | undefined) ?? "/api";

const SECTIONS: { id: string; label: string; sprite: string }[] = [
  { id: "overview", label: "Overview", sprite: "/money/art/coin-stack.webp" },
  { id: "switches", label: "Every switch", sprite: "/money/art/metro.webp" },
  { id: "moves", label: "Money moves", sprite: "/money/art/bag.webp" },
  { id: "history", label: "History", sprite: "/money/art/shield.webp" },
];

/** The wide-screen sidebar: the product's sections, the guardian's children, who is signed in. */
function Side({ children, picked, onPick, active, onSection, guardianLabel, mode, signOut }: { children: ChildSummary[]; picked: string | null; onPick: (id: string) => void; active: string; onSection: (id: string) => void; guardianLabel: string; mode: "clerk" | "dev"; signOut?: () => void }) {
  return (
    <aside className="side">
      <span className="wm"><img src="/suited-logo.svg" alt="Suited" /><b>Money</b></span>
      <nav className="nav" aria-label="Sections">
        {SECTIONS.map((s) => (
          <button type="button" key={s.id} className={`navitem ${active === s.id ? "on" : ""}`} onClick={() => onSection(s.id)} disabled={!picked}>
            <span className="ic"><img src={s.sprite} alt="" /></span>{s.label}
          </button>
        ))}
      </nav>
      {children.length > 1 ? (
        <div className="kids">
          <div className="label">Your children</div>
          {children.map((c) => (
            <button type="button" key={c.childId} className={`kid ${picked === c.childId ? "on" : ""}`} onClick={() => onPick(c.childId)}>
              <span className="dot">{(c.displayName || "?").slice(0, 1).toUpperCase()}</span>{c.displayName || "Your child"}
            </button>
          ))}
        </div>
      ) : null}
      <div className="foot-side">
        <div><b>{mode === "dev" ? `Signed in as ${guardianLabel}` : "Signed in"}</b>{mode === "dev" ? "Development · sandbox" : "Parent account"}</div>
        {mode === "dev" && signOut ? <button type="button" className="link" onClick={signOut}>Switch guardian</button> : null}
      </div>
    </aside>
  );
}

function Inner() {
  const { identity, signOut, mode, guardianLabel } = useIdentity();
  return <Home identity={identity} signOut={signOut} mode={mode} guardianLabel={guardianLabel} />;
}

function Home({ identity, signOut, mode, guardianLabel }: { identity: ReturnType<typeof useIdentity>["identity"]; signOut?: () => void; mode: "clerk" | "dev"; guardianLabel: string }) {
  const api = useMemo(() => new MoneyApi(API_BASE, identity), [identity]);
  const [children, setChildren] = useState<ChildSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [section, setSection] = useState<string>("overview");
  // Connecting a child: forced when there is none yet, on demand from Settings, or opened by the QR code on a child's screen.
  const [connecting, setConnecting] = useState<boolean>(() => codeFromLink() !== "");
  const [loads, setLoads] = useState(0);

  useEffect(() => {
    let live = true;
    api.myChildren().then((r) => {
      if (!live) return;
      setChildren(r.children);
      if (r.children.length === 1 && r.children[0]) setPicked(r.children[0].childId);
      // The tester ring, once we know who this is (and again after a child connects): off until the service says yes.
      void loadFeatures(() => api.features());
    }).catch((e: unknown) => {
      if (!live) return;
      if (e instanceof ApiError && e.status === 404) setError("The Money service you are connected to is older than this app. Restart it (npm run sandbox) and reload.");
      else setError(e instanceof Error ? e.message : "Something went wrong");
    });
    return () => { live = false; };
  }, [api, loads]);
  // A new identity (sign-out, switch guardian): nothing carries over.
  useEffect(() => () => { setFeatures({}); }, [api]);

  const [focus, setFocus] = useState<string | null>(null);
  const connected = (displayName: string) => { window.history.replaceState(null, "", "/"); setFocus(displayName); setConnecting(false); setLoads((n) => n + 1); };
  if (!error && children !== null && (connecting || children.length === 0)) {
    return <Connect api={api} first={children.length === 0} onConnected={connected} {...(children.length > 0 ? { onCancel: () => { window.history.replaceState(null, "", "/"); setConnecting(false); } } : {})} />;
  }

  const current = children?.find((c) => c.childId === picked) ?? null;
  const goSection = (id: string) => {
    setSection(id);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const header = <div className="top"><span className="wm"><img src="/suited-logo.svg" alt="Suited" /><b>Money</b></span><span className="who">For parents</span></div>;

  // The parent app proper: the Premium design with all of this guardian's children in one place.
  if (!error && children && children.length > 0) return <Family key={`${loads}-${focus ?? ""}`} api={api} kids={children} guardianLabel={guardianLabel} {...(focus ? { focusName: focus } : {})} onConnectChild={() => { setConnecting(true); }} {...(mode === "dev" && signOut ? { onSwitchGuardian: signOut } : {})} />;

  return (
    <div className="frame">
      <Side children={children ?? []} picked={picked} onPick={setPicked} active={section} onSection={goSection} guardianLabel={guardianLabel} mode={mode} signOut={signOut} />
      <div className="main">
        {error ? <div className="shell">{header}<div className="err">{error}</div></div> : null}
        {!error && children === null ? <div className="shell">{header}<div className="card" style={{ marginTop: 20 }}><div className="meta">Loading…</div></div></div> : null}
        {!error && children !== null && children.length === 0 ? (
          <div className="shell">
            {header}
            <div className="lbl">{guardianLabel === "You" ? "Signed in" : `Signed in as ${guardianLabel}`}</div>
            <h1>No children <em>linked yet.</em></h1>
            <p className="sub">When your child's school enrols them in Suited Money and you give consent, they appear here. Nothing to do for now.</p>
          </div>
        ) : null}
        {!error && children !== null && children.length > 1 && !current ? (
          <div className="shell">
            {header}
            <div className="lbl">Your children</div>
            <h1>Who are we <em>looking at?</em></h1>
            <div className="pick">
              {children.map((c) => (
                <button key={c.childId} className="card" onClick={() => { setPicked(c.childId); }}>
                  <div className="title">{c.displayName || "Your child"}</div>
                  <div className="meta">{c.gateSet}</div>
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {mode === "dev" && signOut ? (
          <div className="actions" style={{ justifyContent: "center", paddingBottom: 24 }}>
            <button className="btn ghost" onClick={signOut}>Switch guardian</button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Inner />
    </AuthProvider>
  );
}
