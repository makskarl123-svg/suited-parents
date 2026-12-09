/**
 * Who the parent is during family onboarding. Two modes, as the rest of the app (src/auth.tsx):
 *   Clerk  production: the parents.suited.ae Clerk instance. The account step is the approved screen (Apple, Google,
 *          email), built on Clerk's sign-up API rather than Clerk's own widget; "Log in" opens Clerk's sign-in, unchanged.
 *   Dev    no key: the email typed on the account step becomes the sandbox guardian id (x-guardian-id). Never shipped.
 */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { AuthenticateWithRedirectCallback, ClerkProvider, useAuth, useSignUp, useUser } from "@clerk/clerk-react";

export const CLERK_KEY: string | undefined = import.meta.env["VITE_CLERK_PUBLISHABLE_KEY"] as string | undefined;

export interface ParentAuth {
  mode: "clerk" | "dev";
  ready: boolean;
  signedIn: boolean;
  firstName?: string;
  headers: () => Promise<Record<string, string>>;
  signOut: () => void;
  /** Apple or Google: leaves the page and comes back to /join. */
  social: (provider: "apple" | "google") => Promise<void>;
  /** Email and password. "verify" means a code was emailed; finish with verify(). */
  email: (firstName: string, email: string, password: string) => Promise<"done" | "verify">;
  verify: (code: string) => Promise<void>;
}

const Ctx = createContext<ParentAuth | null>(null);

/** Clerk's sign-up and setActive, once Clerk has loaded. */
function loaded<A, B>(a: A | undefined, b: B | undefined): [A, B] {
  if (a === undefined || b === undefined) throw new Error("Still loading. Try again.");
  return [a, b];
}
export const useParent = (): ParentAuth => { const v = useContext(Ctx); if (!v) throw new Error("useParent outside ParentAuthProvider"); return v; };

/** Clerk's error, said plainly. */
function clerkMessage(e: unknown): string {
  const errs = (e as { errors?: { longMessage?: string; message?: string }[] }).errors;
  return errs?.[0]?.longMessage ?? errs?.[0]?.message ?? (e instanceof Error ? e.message : "Something went wrong. Try again.");
}

export function ParentAuthProvider({ children }: { children: ReactNode }) {
  if (window.location.pathname.startsWith("/join/sso-callback")) {
    return CLERK_KEY ? <ClerkProvider publishableKey={CLERK_KEY}><AuthenticateWithRedirectCallback signUpForceRedirectUrl="/join" signInForceRedirectUrl="/join" /></ClerkProvider> : null;
  }
  return CLERK_KEY ? <ClerkProvider publishableKey={CLERK_KEY} afterSignOutUrl="/join"><ClerkParent>{children}</ClerkParent></ClerkProvider> : <DevParent>{children}</DevParent>;
}

function ClerkParent({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn, getToken, signOut } = useAuth();
  const { user } = useUser();
  const { signUp, setActive, isLoaded: suLoaded } = useSignUp();
  const value = useMemo<ParentAuth>(() => ({
    mode: "clerk",
    ready: isLoaded && suLoaded,
    signedIn: !!isSignedIn,
    ...(user?.firstName ? { firstName: user.firstName } : {}),
    headers: async (): Promise<Record<string, string>> => { const t = await getToken(); return t ? { authorization: `Bearer ${t}` } : {}; },
    signOut: () => { void signOut({ redirectUrl: "/join" }); },
    social: async (provider) => {
      const [su] = loaded(signUp, setActive);
      try { await su.authenticateWithRedirect({ strategy: provider === "apple" ? "oauth_apple" : "oauth_google", redirectUrl: "/join/sso-callback", redirectUrlComplete: "/join" }); }
      catch (e) { throw new Error(clerkMessage(e)); }
    },
    email: async (firstName, emailAddress, password) => {
      const [su, activate] = loaded(signUp, setActive);
      try {
        // Some Clerk instances do not collect names: try with it, then without (the name is kept in the family record too).
        let r;
        try { r = await su.create({ emailAddress, password, firstName }); }
        catch (e) { if (!/first_name|firstName/i.test(JSON.stringify((e as { errors?: unknown }).errors ?? ""))) throw e; r = await su.create({ emailAddress, password }); }
        if (r.status === "complete" && r.createdSessionId) { await activate({ session: r.createdSessionId }); return "done"; }
        await r.prepareEmailAddressVerification({ strategy: "email_code" });
        return "verify";
      } catch (e) { throw new Error(clerkMessage(e)); }
    },
    verify: async (code) => {
      const [su, activate] = loaded(signUp, setActive);
      try {
        const r = await su.attemptEmailAddressVerification({ code });
        if (r.status !== "complete" || !r.createdSessionId) throw new Error("That code didn't work. Check the email and try again.");
        await activate({ session: r.createdSessionId });
      } catch (e) { throw new Error(clerkMessage(e)); }
    },
  }), [isLoaded, isSignedIn, getToken, signOut, user?.firstName, signUp, setActive, suLoaded]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

const DEV_KEY = "suited.dev.guardian";

function DevParent({ children }: { children: ReactNode }) {
  const read = (): string | null => { try { return localStorage.getItem(DEV_KEY); } catch { return null; } };
  const [who, setWho] = useState<string | null>(read);
  const [name, setName] = useState<string | undefined>(undefined);
  const sign = useCallback((id: string) => { try { localStorage.setItem(DEV_KEY, id); } catch { /* ignore */ } setWho(id); }, []);
  const value = useMemo<ParentAuth>(() => ({
    mode: "dev",
    ready: true,
    signedIn: !!who,
    ...(name ? { firstName: name } : {}),
    headers: (): Promise<Record<string, string>> => Promise.resolve<Record<string, string>>(who ? { "x-guardian-id": who } : {}),
    signOut: () => { try { localStorage.removeItem(DEV_KEY); } catch { /* ignore */ } setWho(null); },
    social: (p) => { sign(`dev-${p}`); return Promise.resolve(); },
    // The sandbox's dev verifier vouches "<id>@family.test" for id "<id>": the part before the @ becomes the id.
    email: (firstName, email) => { setName(firstName); sign((email.split("@")[0] ?? "parent").toLowerCase().replace(/[^a-z0-9+._-]/g, "")); return Promise.resolve("done"); },
    verify: () => Promise.resolve(),
  }), [who, name, sign]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
