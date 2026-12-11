/**
 * The Money service client. Contract: suited-money-api/openapi.json.
 * Identity is supplied by the caller as headers: a Clerk bearer token in
 * production, the x-guardian-id header in development.
 */
import { noteAnswer } from "./simulated";

export type CapabilityState = "Locked" | "Earned" | "Requested" | "Held" | "Active" | "ActiveByParent" | "Closed" | "PendingBank";

export interface Limit { currency: string; perWeek: number }

export interface CapabilityView {
  capability: string;
  gateName: string;
  state: CapabilityState;
  label: string;
  earnedAt: string | null;
  limit: Limit | null;
  /** For the ceiling gate: the band the child moves to when it completes. */
  nextLimit?: Limit | null;
  lastActor: string | null;
  progress: { done: number; total: number; missing: string[] } | null;
}

export interface Transaction { id: string; at: string; amount: number; currency: string; description: string; control?: string }
/** The bank's view of the account, read by the Money service through its connector. Null until the bank has a card. */
export interface Jar { id: string; name: string; currency: string; balance: number; target?: number; icon?: string; createdAt: string }
export interface FundView { currency: string; balance: number; contributions: Transaction[] }
export interface Decline { id: string; at: string; amount: number; currency: string; description: string; reason: "control_off" | "frozen" | "insufficient" | "over_limit"; control?: string }
/** `source` "suited-record": Suited's own record of confirmed payments and the child's moves, never shown as a bank balance. */
export interface AccountView { currency: string; balance: number; week: { spent: number; limit?: number; startedOn: string }; transactions: Transaction[]; declines?: Decline[]; source?: "bank" | "suited-record" }

/** What a child's ask was for. Optional; older asks have none. */
export type SpendCategory = "fun" | "essentials" | "gift" | "saving" | "other";

/** The family's agreement as it speaks to one pending ask. funBudget counts only money that went through Suited. */
export interface AskContext {
  agreementVersion: number;
  rules: { type: RuleType; title: string; sentence: string }[];
  funBudget?: { period: { from: string; to: string }; budget: number; used: number; remaining: number; afterThis: number | null; source: "recorded" };
}

/** The child's ask for money. Yes becomes a payment; the amount can be changed on the way. */
export interface TopUpRequest { id: string; childId: string; amount?: number; currency: string; note: string; category?: SpendCategory; at: string; status: "pending" | "approved" | "declined"; decidedBy?: string; decidedAt?: string; bankRef?: string; paymentId?: string; context?: AskContext | null }

/* ─── Family Rules: the family's money agreement ─── */

export type RuleType = "pocketMoney" | "parentsCover" | "funBudget" | "saving" | "bigPurchaseWait" | "earningExtra" | "giving" | "custom";
/** appliesTo: the children a rule covers; every child in the family when absent. Amounts in dirhams. */
export type Rule =
  | { type: "pocketMoney"; amount: number; cadence: "weekly" | "monthly"; day: number; appliesTo?: string[] }
  | { type: "parentsCover"; text: string; appliesTo?: string[] }
  | { type: "funBudget"; amount: number; period: "monthly"; appliesTo?: string[] }
  | { type: "saving"; text: string; jarId?: string; appliesTo?: string[] }
  | { type: "bigPurchaseWait"; overAmount: number; hours: number; appliesTo?: string[] }
  | { type: "earningExtra"; text: string; appliesTo?: string[] }
  | { type: "giving"; text?: string; percent?: number; appliesTo?: string[] }
  | { type: "custom"; title: string; text: string; appliesTo?: string[] }
  /** What happens to change left from a topic challenge. Set once; every challenge follows it. */;
/** A saved rule, with its title and the plain sentence both apps show ("AED 50 every Sunday"). */
export type RuleView = Rule & { id: string; title: string; sentence: string };
export interface RuleTemplate { type: RuleType; title: string; helper: string; example: Rule }
/** Version 0: the family is open but nothing is written yet. Saving a new version clears everyone's agreement. */
export interface FamilyAgreement {
  familyId: string;
  version: number;
  reviewDate: string | null;
  updatedAt: string | null;
  rules: RuleView[];
  parents: { guardianId: string; label: string; agreedAt: string | null }[];
  children: { childId: string; displayName: string; agreedAt: string | null }[];
  everyoneAgreed: boolean;
  history: { version: number; savedAt: string; rules: number }[];
}

/** Pocket money. Weekly on a weekday, or monthly on a date 1 to 28. Older services send no cadence: weekly. */
export interface Allowance { amount: number; currency: string; cadence?: "weekly" | "monthly"; dayOfWeek: number | null; dayOfMonth?: number | null; schedule?: string; description: string; setBy: string; lastPaidOn?: string | null; next: { on: string; daysUntil: number } }
export type AllowanceSchedule = { cadence: "weekly"; dayOfWeek: number } | { cadence: "monthly"; dayOfMonth: number };
/** How parent-facing words refer to a child, when the parent chose. "name": always the name. */
export type Pronoun = "he" | "she" | "they" | "name";
/** cheer: no money and no promise; when the child finishes, the parent sends a heart. */
export type PledgeReward = { kind: "money"; destination: "card" | "jar" | "fund"; jarId?: string } | { kind: "promise"; title: string } | { kind: "cheer" };
/** What a reward is for: one thread, or every thread in a subject, of the child's grade. */
export type GoalTarget = { kind: "thread"; domain: string; thread: string } | { kind: "domain"; domain: string };
export type PledgeGoal = GoalTarget & { grade: number };
/** progress: from the reward's gate, or for a thread or subject from the curriculum. */
export interface Pledge { id: string; childId: string; capability: string; gateName: string; goal?: PledgeGoal; progress?: { done: number; total: number }; amount: number; currency: string; note: string; reward?: PledgeReward; madeBy: string; madeAt: string; status: "open" | "due" | "paid" | "cancelled"; autoRelease?: boolean; dueAt?: string; paidAt?: string; bankRef?: string; paymentId?: string; cheers?: { by: string; at: string; from: string | null }[]; cheeredByMe?: boolean }

/** The child's grade, subject by subject and thread by thread, for the reward picker. */
export interface GoalsThread { code: string; name: string; done: number; total: number; lessons: { title: string; done: boolean }[] }
export interface GoalsDomain { code: string; name: string; shortName: string; accent: string; done: number; total: number; threads: GoalsThread[] }
/** pace: lessons a week lately, for "about a week" estimates; null with no recent lessons. */
export interface Goals { childId: string; grade: number; domains: GoalsDomain[]; nextUp: { domain: string; thread: string } | null; pace: number | null }

/**
 * One movement of money to the child, whoever moves it. due: owed (sent by the parent, or waiting for a permission).
 * sent: moving. confirmed: by the bank, or by the parent and the child together. failed: refused.
 */
export type PaymentStatus = "due" | "sent" | "detected" | "confirmed" | "failed";
export interface Payment { id: string; childId: string; kind: "allowance" | "pledge" | "ask" | "top-up" | "challenge"; /** The lean-sim connector: this step is simulated until Lean is live. */ simulated?: boolean; moneyKind?: "task" | "reward"; challengeId?: string; amount: number; currency: string; description: string; fromGuardianId: string; /** Who sent it, in words (the Money service, Dec 2026). Never an id. */ from?: { label: string | null; name: string | null } | null; status: PaymentStatus; history: { status: PaymentStatus; at: string; by: string; note?: string }[]; confirmedBy?: "provider" | "bank-read" | "family"; parentSaidSentAt?: string; childSaidReceivedAt?: string; failureReason?: string; createdAt: string }

/** The child's own account, as Suited shows it. The IBAN stays with the payments provider. */
export interface Payee { label: string; last4: string; registeredAt: string; check?: { result: PayeeCheck["result"]; maskedName?: string; bankName?: string; at: string } | null }

/** The bank's answer to who holds an IBAN. `error`: the check could not run. */
export interface PayeeCheck { result: "match" | "probable" | "review" | "no_match" | "error"; maskedName: string | null; bankName: string | null; active: boolean | null }

/** A standing permission at the parent's bank for Suited to send money to their children's accounts within limits. */
export interface Mandate { id: string; guardianId: string; childIds: string[]; provider: string; authorisationUrl: string; status: "pending" | "active" | "paused" | "ended" | "failed"; limits: { currency: string; maxPerPayment: number; maxPerWeek: number; startDate: string; endDate: string }; createdAt: string; updatedAt: string }

/**
 * The child's grade on the Money side. setBy: who changed it last (a parent here, or the learning API for a school or
 * onboarding). confirmedByParentAt: null until a parent has said the grade is right; the app asks once. Absent from older services.
 */
export interface GradeView { current: number; setBy: "parent" | "api"; changedAt: string | null; confirmedByParentAt: string | null; notice?: GradeNotice | null }
/**
 * A move down a grade, until a guardian has read it. noCard: into Grades 1-3, where there is no card, so every card
 * capability was switched off. down: down within Grades 4-7; everything earned stays earned.
 */
export interface GradeNotice { kind: "noCard" | "down"; from: number; to: number; at: string; switchedOff: string[]; seenAt: string | null }
export interface GradeChange { childId: string; grade: number; gradeSet: string; changed: boolean; gradeInfo: GradeView }

/** lessonsCompleted: every lesson the child has finished, from the learning API's reports. Absent from older Money services. */
export interface CapabilitiesView { childId: string; gateSet: string; lessonsCompleted?: number; displayName?: string; pronoun?: Pronoun | null; grade?: GradeView; capabilities: CapabilityView[]; account?: AccountView | null; requests?: TopUpRequest[]; allowance?: Allowance | null; pledges?: Pledge[]; card?: { frozen: boolean } | null; consent?: { givenAt: string; byGuardianId: string; withdrawnAt: string | null } | null; jars?: Jar[]; fund?: FundView | null; payments?: Payment[]; payee?: Payee | null; bank?: BankView | null; setup?: PaymentSetup; simulated?: boolean }

/** The child's real balance, read from their bank with the account holder's read-only permission. */
/** matchesAccount false: the account shared at the bank is not the child's account that money is sent to. */
export interface BankView { status: "pending" | "active" | "ended" | "failed"; bankName: string | null; expiresAt: string | null; balance: { amount: number; currency: string; asOf: string; last4: string } | null; matchesAccount?: boolean }
export interface Bank { id: string; name: string; logoUrl?: string }

/** What the payments side can do: whether a child's account can be added, and whether automatic payments exist. */
export interface PaymentSetup { provider: string; acceptsAccounts: boolean; automatic: boolean; readsBalances?: boolean; /** Approve each payment in the parent's own bank (absent on older services). */ approvesEach?: boolean }

/** Approve each payment: what the parent's bank shows, filled in. simulated: the provider is not live yet. */
export interface BankApproval { available: boolean; simulated: boolean; prefill: { to: string; accountEnding?: string; amount: number; currency: string; reference: string } }
export interface Snapshot { capability: string; state: CapabilityState; label: string; earnedAt: string | null; limit: Limit | null }
export interface AuditEntry { at: string; childId: string; capability?: string; what: string; requestId?: string; actor?: string }

export type Verb = "approve" | "not-yet" | "open-early" | "close" | "reopen";
export interface ChildSummary { childId: string; displayName: string; gateSet: string; grade?: GradeView; pronoun?: Pronoun | null }

/** A connection a parent started from the code on a child's screen. */
export interface PairingSummary { id: string; status: "waiting" | "claimed" | "connected" | "declined" | "cancelled" | "expired"; displayName: string; grade: number; expiresAt: string; decidedAt?: string }

/* ─── Topic challenges: one real-world money task at the end of a topic ─── */

/**
 * on → planned → approved → (send) paid → shopping → receiptSubmitted → checked → reflected → closed.
 * "till" skips paid; cancelled from on, planned or approved.
 */
export type ChallengeStatus = "asked" | "on" | "planned" | "approved" | "paid" | "shopping" | "receiptSubmitted" | "checked" | "reflected" | "saving" | "closed" | "cancelled";
/** parts: the party, each payment approved as the child books and buys (Challenge Library). */
export type PayMode = "send" | "till" | "parts";
/** Change left from task money always stays with the child as reward money, to save or spend (Karl, 9 Dec 2026). */
export type LeftoverRule = "keep";
/** The child's age band. The amount is a recommendation, never a limit. */
export interface ChallengeBand { id: string; grades: number[]; recommendedAmount: number }
export interface PlanLine { item: string; price: number; qty: number; spotted?: boolean;
  /** The party: which part this line is ("venue"), and the other option the child compared, with what it would have cost. */
  part?: string; alt?: { item: string; price: number } }
/** One receipt line: `price` is the line's total. */
export interface ReceiptItem { name: string; price: number; qty: number }
export interface CheckLine { item: string; planned?: number; actual?: number; diff?: number; status: "on-plan" | "close" | "over" | "under" | "not-planned" | "not-bought" }
/** Budget against actual. `notes` are written to the child. */
export interface ChallengeCheck { lines: CheckLine[]; plannedTotal: number; actualTotal: number; variance: number; withinPlan: boolean; notes: string[]; source: "receipt" | "parent" | "child"; at: string }
export interface TopicChallenge {
  id: string; childId: string; grade: number; band: string;
  topic: { domain: string; thread: string; title: string };
  /** The task in the parent's words: "Family dinner". */
  task: string;
  /** The most the plan may cost, chosen by the parent. */
  amount: number; currency: "AED";
  leftoverRule: LeftoverRule;
  status: ChallengeStatus;
  history: { status: ChallengeStatus; at: string; by: string; note?: string }[];
  offeredBy: string; offeredAt: string;
  spotted: { item: string; price: number; at: string }[];
  plan?: { lines: PlanLine[]; total: number; at: string; by: string };
  sentBack?: { by: string; at: string; note: string };
  approval?: { by: string; at: string; payMode: PayMode; sendAmount: number };
  /** The task money; its true state lives in the payment (view.payments, kind "challenge"). */
  payment?: { paymentId: string; attempt: number; status: PaymentStatus };
  /** What the receipt said. The image is never kept. */
  receipt?: { submittedAt: string; by: string; reader: string; items: ReceiptItem[]; total: number; imageKept: false };
  receiptProblem?: string;
  check?: ChallengeCheck;
  /** noteRef: "vn:<id>:<seconds>", a voice note kept by the learning app. */
  reflection?: { at: string; noteRef?: string };
  leftover?: { amount: number; rule: LeftoverRule; outcome: "reward" | "none"; at: string; by: string };
  closedAt?: string;
  cancelled?: { by: string; at: string; note?: string };
  updatedAt: string;
  /** Spotted prices, ready for the plan. */
  prefill: PlanLine[];
  /** practice: after the parent's "Not now". Pretend budget, no money, stars. Absent: real. */
  mode?: "real" | "practice";
  /** Which run of this topic's challenge, from 1. */
  run?: number;
  suggestAgainAt?: string;
  declined?: { by: string; at: string; nudgeAt: string };
  practice?: { stars: 1 | 2 | 3; badge?: "practice-planner" };
  /** A finished real run: the practice stars, and the Real Planner badge on the child's first. */
  earned?: { stars: 1 | 2 | 3; badge?: "real-planner" };
  topicProgress?: { done: number; total: number; complete: boolean };
  /** Planning waits until the topic's lessons are done. */
  locked?: boolean;
  /** The one gentle nudge about a practice, two weeks after "Not now". */
  nudgeDue?: boolean;
  /* ─── Challenge Library (only with ?library=1) ─── */
  kind?: LibraryKind;
  /** The catalogue entry, or "custom" for one a parent wrote. */
  libraryId?: string;
  assigned?: { by: string; at: string; occasion?: string; dueBy?: string; payMode?: PayMode; openedEarly?: boolean; does?: string };
  /** The child picked it and asked; nothing starts until a parent says yes. */
  asked?: { at: string; note?: string };
  /** No money moves: a decision. */
  decision?: boolean;
  /** The party: each payment the child asks for as they book and buy. */
  parts?: PartPayment[];
  goal?: GoalTerms;
  goalProgress?: { saved: number; matchPaid: number; matchDue: number; total: number; target: number };
  /** The party: everything the parent has approved so far. */
  partsApproved?: number;
}
export interface PartPayment { id: string; part: string; item: string; amount: number; note?: string; status: "asked" | "approved" | "declined"; askedAt: string; decided?: { by: string; at: string; payMode?: "send" | "till" }; payment?: { paymentId: string; status: PaymentStatus; simulated?: boolean } }
/** A savings goal: the target, the date and the parent's match (0.5 = 1 for every 2 saved). */
export interface GoalTerms { target: number; by?: string; match: number; jarId?: string; startBalance?: number; acceptedAt?: string; matchPaid: number; matchPayments: { paymentId: string; amount: number; status: PaymentStatus; at: string; simulated?: boolean }[] }

/* ─── The Challenge Library ─── */

export type LibraryKind = "topic" | "life" | "seasonal" | "goal";
export type BandKey = "g13" | "g45" | "g67";
export type EntryState = "done" | "active" | "asked" | "ready" | "locked" | "off" | "soon";
export interface LibraryBand { label: string; short: string; how: string; amount: [number, number]; pay: string }
/** One catalogue entry for this child. `recommended` null: no money moves (a decision). Amounts are recommendations only. */
export interface LibraryEntry {
  id: string; kind: LibraryKind; title: string; icon: string; ladder: string; ladderName: string; level: number; levelLabel: string;
  bands: BandKey[]; fits: boolean; flagship: boolean; recommended: [number, number] | null; decision: boolean; does: string; sees: string;
  unlock?: string; season?: string; optional?: "faith" | "family"; safety?: string; lessons: { code: string; title: string }[];
  state: EntryState; why?: string; opened?: boolean; challengeId?: string; doneCount: number;
}
export interface LibraryLadder { id: string; name: string; line: string; steps: { id: string; title: string; level: number; state: "done" | "current" | "ahead" | "locked" }[] }
export interface PartyPart { id: string; name: string; icon: string; options: { name: string; cost?: number; perGuest?: number }[] }
export interface LibraryView {
  childId: string; grade: number; band: BandKey | null; bandInfo: LibraryBand | null;
  kinds: Record<LibraryKind, { label: string; plural: string; blurb: string }>; safeRules: string[];
  festivals: { id: string; label: string; on: boolean }[]; hidden: string[]; partyParts: PartyPart[];
  counts: { done: number; ready: number }; entries: LibraryEntry[]; ladders: LibraryLadder[]; running: TopicChallenge[];
}
/** The library's money story so far (GET .../library/story). */
export interface LibraryStory {
  childId: string; displayName: string;
  tiles: { done: number; planGapNow: number | null; planGapThen: number | null; kept: number; given: number; independent: number };
  timeline: { id: string; at: string; title: string; kind: LibraryKind; planned?: number; spent?: number; gapPct?: number; over?: boolean; note?: string }[];
  highlights: { label: string; text: string }[];
  next: { id: string; title: string; level: string; ladder: string } | null;
}
export interface LibraryAssign { amount?: number; payMode?: PayMode; occasion?: string; dueBy?: string; match?: number; by?: string }
export interface LibraryCustom { title: string; does: string; amount: number; payMode?: "send" | "till"; occasion?: string; dueBy?: string }
export interface LibrarySettingsChange { festivals?: Record<string, boolean>; hidden?: string[]; open?: string; close?: string }
/** A topic whose challenge closed a month or more ago: it can run again. */
export interface ChallengeAgain { domain: string; thread: string; title: string; task: string; lastRun: number; closedAt: string }
export interface ChallengesView { childId: string; band: ChallengeBand | null; challenges: TopicChallenge[]; again?: ChallengeAgain[] }
/** The child's voice note: audio (base64), length and transcript. Guardians only; kept 90 days. */
export interface VoiceNote { mime: string; seconds: number; transcript: string | null; audio: string; createdAt: string; expiresAt: string }
/** A photo from a verified mission, kept for the child's year in review and profile. `url` expires in minutes. */
export interface MissionPhoto { conceptId: string; missionName: string; conceptTitle: string; verifiedAt: string; caption: string | null; url: string; urlExpiresAt: string }
export interface ChallengeOffer { domain: string; thread: string; title?: string; task: string; amount: number }

export class ApiError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}

export interface Identity { headers(): Promise<Record<string, string>> }

export class MoneyApi {
  constructor(private readonly base: string, private readonly identity: Identity) {}

  private async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = { "content-type": "application/json", ...(await this.identity.headers()), ...(init.headers as Record<string, string> | undefined) };
    const res = await fetch(`${this.base}${path}`, { ...init, headers });
    if (!res.ok) {
      let msg = res.statusText;
      try { msg = ((await res.json()) as { error?: string }).error ?? msg; } catch { /* keep statusText */ }
      noteAnswer(null, undefined); // an error is never a simulated success
      throw new ApiError(res.status, msg);
    }
    const body = (await res.json()) as T;
    noteAnswer(res.headers.get("x-suited-simulated"), body);
    return body;
  }

  myChildren(): Promise<{ guardianId: string; children: ChildSummary[] }> {
    return this.call("/me/children");
  }

  /** The tester ring: which new features this parent may see (features.ts). */
  features(): Promise<unknown> {
    return this.call("/me/features");
  }

  /** The code from the child's screen: whose it is, before agreeing to anything. */
  previewPairing(code: string): Promise<{ displayName: string; grade: number; expiresAt: string }> {
    return this.call("/me/pairing/preview", { method: "POST", body: JSON.stringify({ code }) });
  }

  /** Agree and connect. The parent's identity comes from their sign-in, never from here. */
  claimPairing(code: string, consentVersion: string): Promise<{ status: string; displayName: string; expiresAt: string }> {
    return this.call("/me/pairing/claim", { method: "POST", body: JSON.stringify({ code, consentVersion, agreed: true }) });
  }

  /** Connections this parent started: waiting for the child to say yes, or finished. */
  myPairings(): Promise<{ pairings: PairingSummary[] }> {
    return this.call("/me/pairings");
  }

  /** Lean simulator only (tester families): a card payment at a shop, as the child's bank would post it. */
  simulatedSpend(childId: string, amount: number, description: string): Promise<{ transaction?: Transaction; error?: string; decline?: Decline | null; account: AccountView | null }> {
    return this.call(`/children/${encodeURIComponent(childId)}/lean-sim/spend`, { method: "POST", body: JSON.stringify({ amount, description, control: "pos" }) });
  }

  capabilities(childId: string): Promise<CapabilitiesView> {
    return this.call(`/children/${encodeURIComponent(childId)}/capabilities`);
  }

  act(childId: string, capability: string, verb: Verb, body: { limit?: Limit; reaskOn?: string } = {}): Promise<Snapshot> {
    return this.call(`/children/${encodeURIComponent(childId)}/capabilities/${encodeURIComponent(capability)}/${verb}`, { method: "POST", body: JSON.stringify(body) });
  }

  /** Money to the child: sent by the provider under a permission, or due for the parent to send. */
  topUp(childId: string, amount: number, description?: string): Promise<{ payment: Payment; transaction?: Transaction; bankRef?: string; account: AccountView | null }> {
    return this.call(`/children/${encodeURIComponent(childId)}/top-up`, { method: "POST", body: JSON.stringify({ amount, ...(description ? { description } : {}) }) });
  }

  payments(childId: string): Promise<{ childId: string; payments: Payment[] }> {
    return this.call(`/children/${encodeURIComponent(childId)}/payments`);
  }

  /** The parent says they sent a due payment in their own banking app. The child confirms it arrived. */
  markSent(childId: string, paymentId: string): Promise<{ payment: Payment }> {
    return this.call(`/children/${encodeURIComponent(childId)}/payments/${encodeURIComponent(paymentId)}/sent`, { method: "POST", body: "{}" });
  }

  /** Approve each payment: the details the parent's bank will show for a due payment. */
  bankApproval(childId: string, paymentId: string): Promise<BankApproval> {
    return this.call(`/children/${encodeURIComponent(childId)}/payments/${encodeURIComponent(paymentId)}/bank-approval`);
  }

  /** Approve each payment: the parent approves one due payment in their own bank. authUrl: open it to approve there. */
  approveInBank(childId: string, paymentId: string): Promise<{ payment: Payment; authUrl?: string; simulated: boolean }> {
    return this.call(`/children/${encodeURIComponent(childId)}/payments/${encodeURIComponent(paymentId)}/bank-approval`, { method: "POST", body: "{}" });
  }

  /** Add the child's own account with the payments provider. `confirmed`: the parent said yes to a partial name match. */
  setPayee(childId: string, iban: string, holderName: string, accountType: "Savings" | "CurrentAccount", confirmed = false): Promise<{ payee: Payee | null }> {
    return this.call(`/children/${encodeURIComponent(childId)}/payee`, { method: "PUT", body: JSON.stringify({ iban, holderName, accountType, ...(confirmed ? { confirmed: true } : {}) }) });
  }

  /** Confirmation of payee: who the bank says holds this IBAN (masked), and how well it matches the typed name. */
  checkPayee(childId: string, iban: string, holderName: string): Promise<{ check: PayeeCheck }> {
    return this.call(`/children/${encodeURIComponent(childId)}/payee/check`, { method: "POST", body: JSON.stringify({ iban, holderName }) });
  }

  mandates(): Promise<{ guardianId: string; mandates: Mandate[] }> {
    return this.call("/me/mandates");
  }

  /** Start a permission; the parent then opens `authorisationUrl` to approve it at their bank. */
  createMandate(childIds: string[], maxPerPayment: number, maxPerWeek: number, weeks: number): Promise<{ mandate: Mandate }> {
    return this.call("/me/mandates", { method: "POST", body: JSON.stringify({ childIds, maxPerPayment, maxPerWeek, weeks }) });
  }

  setMandatePaused(mandateId: string, paused: boolean): Promise<{ mandate: Mandate }> {
    return this.call(`/me/mandates/${encodeURIComponent(mandateId)}/${paused ? "pause" : "resume"}`, { method: "POST", body: "{}" });
  }

  /** Drop a permission the bank never approved (a wrong account, a bank error page). */
  cancelMandate(mandateId: string): Promise<{ mandate: Mandate }> {
    return this.call(`/me/mandates/${encodeURIComponent(mandateId)}/cancel`, { method: "POST", body: "{}" });
  }

  /** Banks that can share a child's balance. */
  banks(): Promise<{ banks: Bank[] }> {
    return this.call("/banks");
  }

  /**
   * Ask the child's bank for read-only access to the balance; the link is where the account holder approves it.
   * The email the bank needs is the parent's verified sign-in email, which the Money service takes from Clerk.
   */
  connectBankRead(childId: string, bankId: string): Promise<{ authorisationUrl: string; bank: BankView }> {
    return this.call(`/children/${encodeURIComponent(childId)}/bank-read`, { method: "POST", body: JSON.stringify({ bankId }) });
  }

  stopBankRead(childId: string): Promise<{ bank: BankView | null }> {
    return this.call(`/children/${encodeURIComponent(childId)}/bank-read/stop`, { method: "POST", body: "{}" });
  }

  /** Answer the child's ask. Approving with no amount uses the child's. */
  decideRequest(childId: string, requestId: string, approve: boolean, amount?: number): Promise<{ request: TopUpRequest; transaction?: Transaction }> {
    return this.call(`/children/${encodeURIComponent(childId)}/requests/${encodeURIComponent(requestId)}/${approve ? "approve" : "decline"}`, { method: "POST", body: JSON.stringify(amount !== undefined ? { amount } : {}) });
  }

  /** Pocket money weekly on a weekday (a number, as before) or on a schedule: weekly, or monthly on a date 1 to 28. */
  setAllowance(childId: string, amount: number, when: number | AllowanceSchedule, description?: string): Promise<{ allowance: Allowance }> {
    const s: AllowanceSchedule = typeof when === "number" ? { cadence: "weekly", dayOfWeek: when } : when;
    return this.call(`/children/${encodeURIComponent(childId)}/allowance`, { method: "PUT", body: JSON.stringify({ amount, ...s, ...(description ? { description } : {}) }) });
  }

  /** "How should we refer to Omar?" Optional; null clears it (name only). Never asked of the child. */
  setPronoun(childId: string, pronoun: Pronoun | null): Promise<{ childId: string; pronoun: Pronoun | null }> {
    return this.call(`/children/${encodeURIComponent(childId)}/pronoun`, { method: "PUT", body: JSON.stringify({ pronoun }) });
  }

  /** Photos from the child's verified missions, with links that expire in minutes. */
  missionPhotos(childId: string): Promise<{ photos: MissionPhoto[]; retention: string }> {
    return this.call(`/children/${encodeURIComponent(childId)}/mission-photos`);
  }

  /** Delete one mission photo for good. The mission stays done. */
  async deleteMissionPhoto(childId: string, conceptId: string): Promise<void> {
    const headers = { "content-type": "application/json", ...(await this.identity.headers()) };
    const res = await fetch(`${this.base}/children/${encodeURIComponent(childId)}/mission-photos/${encodeURIComponent(conceptId)}`, { method: "DELETE", headers });
    if (!res.ok) throw new ApiError(res.status, res.statusText);
  }

  async clearAllowance(childId: string): Promise<void> {
    const headers = { "content-type": "application/json", ...(await this.identity.headers()) };
    const res = await fetch(`${this.base}/children/${encodeURIComponent(childId)}/allowance`, { method: "DELETE", headers });
    if (!res.ok) throw new ApiError(res.status, res.statusText);
  }

  pledge(childId: string, capability: string, amount: number, note?: string, reward?: PledgeReward, autoRelease = false): Promise<{ pledge: Pledge }> {
    return this.call(`/children/${encodeURIComponent(childId)}/pledges`, { method: "POST", body: JSON.stringify({ capability, amount, ...(note ? { note } : {}), ...(reward ? { reward } : {}), ...(autoRelease ? { autoRelease: true } : {}) }) });
  }

  /** Every subject and thread of the child's grade with progress, and the thread to suggest first. */
  goals(childId: string): Promise<Goals> {
    return this.call(`/children/${encodeURIComponent(childId)}/goals`);
  }

  /** Change the child's grade, or post the current one to confirm it. 409 when that grade's rewards aren't ready yet. */
  setGrade(childId: string, grade: number): Promise<GradeChange> {
    return this.call(`/children/${encodeURIComponent(childId)}/grade`, { method: "POST", body: JSON.stringify({ grade }) });
  }

  /** The parent has read the "moved down a grade" line. */
  seeGradeNotice(childId: string): Promise<{ childId: string; grade: GradeView }> {
    return this.call(`/children/${encodeURIComponent(childId)}/grade/notice/seen`, { method: "POST", body: "{}" });
  }

  /** A reward for finishing a thread or a whole subject. */
  pledgeGoal(childId: string, goal: GoalTarget, amount: number, reward: PledgeReward, autoRelease = false): Promise<{ pledge: Pledge }> {
    return this.call(`/children/${encodeURIComponent(childId)}/pledges`, { method: "POST", body: JSON.stringify({ goal, amount, reward, ...(autoRelease ? { autoRelease: true } : {}) }) });
  }

  /** The parent keeps a due pledge: a promise is marked kept; a money pledge moves the money. */
  releasePledge(childId: string, pledgeId: string): Promise<{ pledge: Pledge }> {
    return this.call(`/children/${encodeURIComponent(childId)}/pledges/${encodeURIComponent(pledgeId)}/release`, { method: "POST", body: "{}" });
  }

  /** A heart for something the child finished. No money moves; the child is told. */
  cheer(childId: string, pledgeId: string): Promise<{ pledge: Pledge }> {
    return this.call(`/children/${encodeURIComponent(childId)}/pledges/${encodeURIComponent(pledgeId)}/cheer`, { method: "POST", body: "{}" });
  }

  cancelPledge(childId: string, pledgeId: string): Promise<{ pledge: Pledge }> {
    return this.call(`/children/${encodeURIComponent(childId)}/pledges/${encodeURIComponent(pledgeId)}/cancel`, { method: "POST", body: "{}" });
  }

  /** Freeze or unfreeze the card at the bank. */
  setFrozen(childId: string, frozen: boolean): Promise<{ card: { frozen: boolean } }> {
    return this.call(`/children/${encodeURIComponent(childId)}/card/${frozen ? "freeze" : "unfreeze"}`, { method: "POST", body: "{}" });
  }

  /** Withdraw or restore educational consent. Withdrawn: controls to the bank's defaults, learning stops changing the card. */
  setConsent(childId: string, give: boolean): Promise<{ consent: { givenAt: string; byGuardianId: string; withdrawnAt?: string } | null }> {
    return this.call(`/children/${encodeURIComponent(childId)}/consent/${give ? "restore" : "withdraw"}`, { method: "POST", body: "{}" });
  }

  /** Into the 18 Fund, through the bank. */
  contributeFund(childId: string, amount: number): Promise<{ transaction: Transaction; fund: FundView | null }> {
    return this.call(`/children/${encodeURIComponent(childId)}/fund/contribute`, { method: "POST", body: JSON.stringify({ amount }) });
  }

  audit(childId: string): Promise<{ childId: string; entries: AuditEntry[] }> {
    return this.call(`/children/${encodeURIComponent(childId)}/audit`);
  }

  /** The family this parent writes rules with; null before it is opened. */
  myFamily(): Promise<{ family: FamilyAgreement | null }> {
    return this.call("/me/family");
  }

  /** Open the family once (safe to repeat). 409 while no child is connected. */
  openFamily(): Promise<{ family: FamilyAgreement }> {
    return this.call("/me/family", { method: "POST", body: "{}" });
  }

  agreementTemplates(familyId: string): Promise<{ templates: RuleTemplate[] }> {
    return this.call(`/families/${encodeURIComponent(familyId)}/agreement/templates`);
  }

  /** Save a new version of the agreement. Everyone agrees again; the parent who saves it already has. */
  saveAgreement(familyId: string, rules: Rule[], reviewDate?: string): Promise<{ family: FamilyAgreement }> {
    return this.call(`/families/${encodeURIComponent(familyId)}/agreement`, { method: "PUT", body: JSON.stringify({ rules, ...(reviewDate ? { reviewDate } : {}) }) });
  }

  /** This parent agrees to the version they read. */
  agreeToAgreement(familyId: string, version: number): Promise<{ family: FamilyAgreement }> {
    return this.call(`/families/${encodeURIComponent(familyId)}/agreement/ack`, { method: "POST", body: JSON.stringify({ version }) });
  }

  /* ─── Topic challenges ─── */

  /** The child's challenges and age band (with the recommended amount). */
  challenges(childId: string, library = false): Promise<ChallengesView> {
    return this.call(`/children/${encodeURIComponent(childId)}/challenges${library ? "?library=1" : ""}`);
  }

  /** "Not now": the child still gets the topic's challenge, as practice with pretend money. */
  declineChallenge(childId: string, domain: string, thread: string, task?: string): Promise<{ challenge: TopicChallenge }> {
    return this.call(`/children/${encodeURIComponent(childId)}/challenges/decline`, { method: "POST", body: JSON.stringify({ domain, thread, ...(task ? { task } : {}) }) });
  }

  /** The child's voice note on a challenge: audio and transcript. */
  challengeVoiceNote(childId: string, challengeId: string): Promise<{ voiceNote: VoiceNote }> {
    return this.call(`/children/${encodeURIComponent(childId)}/challenges/${encodeURIComponent(challengeId)}/voice-note`);
  }

  /** Turn a challenge on for a topic, with the amount the parent chose. */
  startChallenge(childId: string, offer: ChallengeOffer): Promise<{ challenge: TopicChallenge }> {
    return this.call(`/children/${encodeURIComponent(childId)}/challenges`, { method: "POST", body: JSON.stringify(offer) });
  }

  private challengeStep(childId: string, challengeId: string, step: string, body: object): Promise<{ challenge: TopicChallenge }> {
    return this.call(`/children/${encodeURIComponent(childId)}/challenges/${encodeURIComponent(challengeId)}/${step}`, { method: "POST", body: JSON.stringify(body) });
  }

  /** Not yet: the plan goes back to the child with a note. */
  sendBackChallenge(childId: string, challengeId: string, note?: string): Promise<{ challenge: TopicChallenge }> {
    return this.challengeStep(childId, challengeId, "send-back", note ? { note } : {});
  }

  /** Yes to the plan. "send" moves the task money now (sendAmount between the plan's total and the amount); "till" moves nothing. */
  approveChallenge(childId: string, challengeId: string, payMode: PayMode, sendAmount?: number): Promise<{ challenge: TopicChallenge }> {
    return this.challengeStep(childId, challengeId, "approve", { payMode, ...(sendAmount !== undefined ? { sendAmount } : {}) });
  }

  /** Try the task money again after the bank refused it. */
  retryChallengePayment(childId: string, challengeId: string): Promise<{ challenge: TopicChallenge }> {
    return this.challengeStep(childId, challengeId, "retry-payment", {});
  }

  /** The parent's say on the numbers: a receipt that couldn't be read, or a misread one. */
  checkChallenge(childId: string, challengeId: string, total: number, items?: ReceiptItem[]): Promise<{ challenge: TopicChallenge }> {
    return this.challengeStep(childId, challengeId, "check", { total, ...(items ? { items } : {}) });
  }

  /** Close it: the parent's Cheer. Any change left stays with the child. */
  closeChallenge(childId: string, challengeId: string): Promise<{ challenge: TopicChallenge }> {
    return this.challengeStep(childId, challengeId, "close", {});
  }

  cancelChallenge(childId: string, challengeId: string, note?: string): Promise<{ challenge: TopicChallenge }> {
    return this.challengeStep(childId, challengeId, "cancel", note ? { note } : {});
  }

  // ── the monthly report and Tonight's chat ──

  /** The months with a report, newest first, and which one is the news right now. */
  reportMonths(childId: string): Promise<{ months: string[]; latest: string }> {
    return this.call(`/children/${encodeURIComponent(childId)}/reports`);
  }

  /** One month: "latest" or YYYY-MM. Live for this month, frozen for a past one. */
  report(childId: string, month: string): Promise<{ report: MonthlyReport }> {
    return this.call(`/children/${encodeURIComponent(childId)}/reports/${encodeURIComponent(month)}`);
  }

  /** "We talked about it" on the report's 2-minute chat; done false undoes it. */
  reportTalked(childId: string, month: string, done: boolean): Promise<{ talked: { at: string; by: string } | null }> {
    return this.call(`/children/${encodeURIComponent(childId)}/reports/${encodeURIComponent(month)}/talked`, { method: "POST", body: JSON.stringify({ done }) });
  }

  /** The money story so far: one chapter per month plus this month so far. */
  story(childId: string): Promise<MoneyStory> {
    return this.call(`/children/${encodeURIComponent(childId)}/story`);
  }

  /** Tonight's chat: the child's Grades 1-3 lessons of the last three days, newest first. */
  tonight(childId: string): Promise<{ available: boolean; chats: TonightChat[] }> {
    return this.call(`/children/${encodeURIComponent(childId)}/tonight`);
  }

  /** "We talked about it": the child sees a small cheer. */
  tonightTalked(childId: string, lessonId: string): Promise<{ talked: { at: string } }> {
    return this.call(`/children/${encodeURIComponent(childId)}/tonight/${encodeURIComponent(lessonId)}/talked`, { method: "POST", body: "{}" });
  }

  /* ─── The Challenge Library (behind VITE_CHALLENGE_LIBRARY) ─── */

  /** Every entry for this child (fits marks their band), the ladders, the family's choices and what is running. */
  library(childId: string): Promise<LibraryView> {
    return this.call(`/children/${encodeURIComponent(childId)}/library`);
  }

  /** The money story so far: tiles, the plan gap over time, highlights and what is next. */
  libraryStory(childId: string): Promise<LibraryStory> {
    return this.call(`/children/${encodeURIComponent(childId)}/library/story`);
  }

  /** Assign an entry. A child's waiting ask for it becomes this challenge (a yes). */
  assignLibrary(childId: string, libraryId: string, body: LibraryAssign): Promise<{ challenge: TopicChallenge }> {
    return this.call(`/children/${encodeURIComponent(childId)}/library/${encodeURIComponent(libraryId)}/assign`, { method: "POST", body: JSON.stringify(body) });
  }

  /** A challenge the parent wrote. 400 with a plain reason when it breaks a safe rule. The band only recommends an amount, never caps it. */
  customLibrary(childId: string, body: LibraryCustom): Promise<{ challenge: TopicChallenge }> {
    return this.call(`/children/${encodeURIComponent(childId)}/library/custom`, { method: "POST", body: JSON.stringify(body) });
  }

  /** Festivals on or off, school-year seasons off, a lock opened early. */
  librarySettings(childId: string, body: LibrarySettingsChange): Promise<{ settings: unknown }> {
    return this.call(`/children/${encodeURIComponent(childId)}/library/settings`, { method: "PUT", body: JSON.stringify(body) });
  }

  /** "Not now" to a child's ask: practice with a pretend budget. */
  notNowAsk(childId: string, challengeId: string): Promise<{ challenge: TopicChallenge }> {
    return this.challengeStep(childId, challengeId, "not-now", {});
  }

  /** One party payment: send it, pay at the till, or not this one. */
  decidePart(childId: string, challengeId: string, partId: string, approve: boolean, payMode?: "send" | "till"): Promise<{ challenge: TopicChallenge }> {
    return this.call(`/children/${encodeURIComponent(childId)}/challenges/${encodeURIComponent(challengeId)}/parts/${encodeURIComponent(partId)}/decide`, { method: "POST", body: JSON.stringify({ approve, ...(payMode ? { payMode } : {}) }) });
  }

  /** Send the goal match that is due now. */
  sendMatch(childId: string, challengeId: string): Promise<{ challenge: TopicChallenge }> {
    return this.challengeStep(childId, challengeId, "send-match", {});
  }
}

/* ─── The monthly report (suited-money-api src/report/monthly.ts). Amounts in sentences are "AED n": <Txt> draws the sign. ─── */
export type ReportSection = "learn" | "chal" | "money" | "band" | "words" | "next" | "talk";
export interface ReportChallenge { id: string; name: string; budget: number; planned: number; spent: number; withinPct: number; under: boolean; sticker: string | null; swaps: { good: boolean; text: string }[]; closedAt: string }
export interface MonthlyReport {
  version: 1; childId: string; month: string; monthName: string; nextMonthName: string; status: "live" | "final"; generatedAt: string;
  child: { name: string; grade: number }; refer: { he: string; him: string; his: string }; quiet: boolean; simulated: boolean; learningMissing: boolean;
  lede: string; tiles: { key: ReportSection; label: string; value: string; note: string }[]; proud: string | null; ask: string | null;
  heads: Partial<Record<ReportSection, string>>; hints: Partial<Record<ReportSection, string>>;
  learning: { lessons: number; answers: number; activeDays: number; streak: number; topics: { name: string; domain: string; finished: boolean; done: number; total: number }[]; skills: { title: string; evidence: string; kind: "quiz" | "explain" | "challenge" | "stars" }[] };
  challenges: { list: ReportChallenge[]; accuracy: { month: string; value: number; label: string }[]; fine: string } | null;
  money: { cameIn: number; cameInLine: string; saved: number; savedLine: string; spent: number; spentLine: string; gave: number; gaveLine: string; goal: { name: string; target: number; start: number; now: number; added: number } | null; categories: null; source: "bank" | "suited-record" | "none" } | null;
  band: { names: string[]; index: number; previous: number | null; moved: { title: string; text: string }[]; building: { title: string; text: string } | null };
  words: { quote: string; seconds: number | null; challengeId: string; challengeName: string } | null;
  workOn: string | null; talk: { q: string; listen: string }[]; talked: { at: string; by: string } | null;
  next: { domain: string; thread: string; title: string; task: string; amount: number; steps: string[]; status: "suggested" | "on"; nextTopic: string | null } | null;
  provenance: string;
  chapter: { title: string; line: string; accuracy: number | null; goalNow: number | null; goalName: string | null; goalTarget: number | null };
}
export interface MoneyStory { months: { month: string; status: "live" | "final"; title: string; line: string; band: number; accuracy: number | null; goalNow: number | null; goalName: string | null; goalTarget: number | null }[]; now: MonthlyReport }
/** One Grades 1-3 lesson's chat for the grown-up; the child's name is already filled in. */
export interface TonightChat { lessonId: string; title: string; completedAt: string; ask: string; answer: string; why: string; tryIt: string | null; talked: { at: string; byMe: boolean } | null }
