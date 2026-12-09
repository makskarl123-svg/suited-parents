/**
 * The parent lane's calls to the Money service (suited-money-api src/onboarding/routes.ts). The service prices every
 * plan and lists every topic; the app only shows what it is told.
 */
export type Day = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export interface PocketMoney { freq: "weekly" | "biweekly" | "monthly"; days: Day[]; dom: number | "last"; amount: number }
export interface Kid {
  id?: string;
  name: string;
  rel: "son" | "daughter";
  grade: number;
  pm: PocketMoney;
  rw: { amount: number; per: "topic" | "set" };
  topic: { key: string; reward: number };
  account?: { status: "found"; holder: string; bank: string; last4: string } | { status: "later" };
}
export interface Notice { id: string; childId: string; kind: "first-lesson"; at: string; topicKey: string; lesson: number; goal?: { key: string; name: string; amount: number }; action?: "cheer" | "match" | "edit" }
export interface OnboardingRecord {
  guardianId: string;
  firstName?: string;
  email?: string;
  region: "AE" | "other";
  step: string;
  sameForAll: boolean;
  children: Kid[];
  plan?: { choice: "annual" | "monthly" | "founding"; status: "chosen" | "checkout" | "paid" | "founding"; amount: number; extraChildren: number };
  bank?: { status: "connected"; bank: string; last4: string } | { status: "later" };
  notices: Notice[];
  doneAt?: string;
}
export interface Topic { name: string; first: string[] }
export interface OnboardingState {
  allowed: boolean;
  tester?: boolean;
  firstName?: string | null;
  email?: string | null;
  record?: OnboardingRecord | null;
  prices?: { annual: number; monthly: number; founding: number; extraChild: number };
  foundingOpen?: boolean;
  foundingMember?: boolean;
  payments?: { enabled: boolean; testMode: boolean };
  topics?: Record<string, Topic>;
  topicsByGrade?: Record<string, string[]>;
}
export interface LinkCode { childId: string; status: "waiting" | "connected"; code?: string; url?: string; expiresAt?: string }

export class OnboardingError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

type Headers = () => Promise<Record<string, string>>;

export class OnboardingApi {
  constructor(private readonly base: string, private readonly headers: Headers) {}

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const h = await this.headers();
    const r = await fetch(this.base + path, { method, headers: { ...h, ...(body !== undefined ? { "content-type": "application/json" } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const json = (await r.json().catch(() => ({}))) as { error?: string };
    if (!r.ok) throw new OnboardingError(r.status, json.error ?? "Something went wrong. Try again.");
    return json as T;
  }

  state(): Promise<OnboardingState> { return this.call("GET", "/me/onboarding"); }
  start(invite: string, firstName: string | undefined, region: "AE" | "other"): Promise<{ record: OnboardingRecord }> { return this.call("POST", "/me/onboarding/start", { invite, consent: true, ...(firstName ? { firstName } : {}), region }); }
  save(patch: { step?: string; region?: "AE" | "other"; sameForAll?: boolean; children?: Kid[] }): Promise<{ record: OnboardingRecord }> {
    const children = patch.children?.map((k) => ({ ...(k.id ? { id: k.id } : {}), name: k.name, rel: k.rel, grade: k.grade, pm: k.pm, rw: k.rw, topic: k.topic }));
    return this.call("PUT", "/me/onboarding", { ...patch, ...(children ? { children } : {}) });
  }
  plan(choice: "annual" | "monthly" | "founding"): Promise<{ record?: OnboardingRecord; done?: boolean; deferred?: boolean; checkoutUrl?: string; testMode?: boolean }> { return this.call("POST", "/me/onboarding/plan", { choice }); }
  confirm(sessionId: string): Promise<{ record: OnboardingRecord; paid: boolean }> { return this.call("POST", "/me/onboarding/plan/confirm", { sessionId }); }
  bank(body: { bank: string } | { later: true }): Promise<{ record: OnboardingRecord }> { return this.call("POST", "/me/onboarding/bank", body); }
  account(cid: string, body: { holder: string; iban: string } | { later: true }): Promise<{ record: OnboardingRecord }> { return this.call("POST", `/me/onboarding/children/${cid}/account`, body); }
  link(cid: string): Promise<LinkCode> { return this.call("POST", `/me/onboarding/children/${cid}/link`); }
  links(): Promise<{ links: { childId: string; status: "waiting" | "connected" | "none" }[] }> { return this.call("GET", "/me/onboarding/links"); }
  done(): Promise<{ record: OnboardingRecord }> { return this.call("POST", "/me/onboarding/done"); }
  notice(nid: string, action: "cheer" | "match" | "edit"): Promise<{ record: OnboardingRecord }> { return this.call("POST", `/me/onboarding/notices/${nid}/${action}`); }
  reset(): Promise<{ record: null }> { return this.call("POST", "/me/onboarding/reset"); }
  simulateFirstLesson(childId: string): Promise<{ record: OnboardingRecord }> { return this.call("POST", "/me/onboarding/simulate-first-lesson", { childId }); }
  /** Public: is this invite good? */
  static async inviteOk(base: string, code: string): Promise<boolean> {
    try { const r = await fetch(`${base}/onboarding/invite/${encodeURIComponent(code)}`); return r.ok && ((await r.json()) as { ok?: boolean }).ok === true; } catch { return false; }
  }
}
