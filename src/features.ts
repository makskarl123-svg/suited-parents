/**
 * The tester ring (3 Dec 2026): runtime, per-parent feature flags.
 *
 *   const on = useFeature("moneyChallenges");   in a component (before any early return)
 *   featureOn("moneyChallenges")                outside React
 *
 * The answer comes from GET /me/features on the Money service (suited-money-api
 * src/http/features.ts): FEATURE_<NAME>=on for every parent, =off for nobody, otherwise only
 * parents in TESTER_USERS. Money features also need a linked child (UAE families only).
 *
 * SAFETY: every flag is OFF while loading or when the call fails (an older Money service
 * without the route answers 404), so the app is exactly today's app unless the service says yes.
 *
 * The old build flag still works, only as a GLOBAL override: VITE_<NAME>=on in the build env
 * turns the feature on for every parent on that build.
 */
import { useSyncExternalStore } from "react";

/** Every runtime flag, with its old build flag. Keep in step with the Money service and the learner app. */
export const FEATURE_VITE = {
  moneyChallenges: "VITE_MONEY_CHALLENGES",
  moneyRewardCard: "VITE_MONEY_REWARD_CARD",
  missionPhotos: "VITE_MISSION_PHOTOS",
  challengeLibrary: "VITE_CHALLENGE_LIBRARY",
  leanSimNote: "VITE_LEAN_SIM_NOTE",
  parentTodayV2: "VITE_PARENT_TODAY_V2",
  allDomainsB2C: "VITE_ALL_DOMAINS_B2C",
  advancedComingSoon: "VITE_ADVANCED_COMING_SOON",
  monthlyReport: "VITE_MONTHLY_REPORT",
  tonightsChat: "VITE_TONIGHTS_CHAT",
  // Lane L, the simplified family experience (3 Dec): home learners only, schools unchanged.
  gradeNotTier: "VITE_GRADE_NOT_TIER",
  familyOnboarding: "VITE_FAMILY_ONBOARDING",
  familyTabs: "VITE_FAMILY_TABS",
  familySimple: "VITE_FAMILY_SIMPLE",
  pathHome: "VITE_PATH_HOME",
  badgeShelf: "VITE_BADGE_SHELF",
  parentBilling: "VITE_PARENT_BILLING",
} as const;

export type FeatureName = keyof typeof FEATURE_VITE;
export type FeatureMap = Partial<Record<FeatureName, boolean>>;
export const FEATURE_NAMES = Object.keys(FEATURE_VITE) as FeatureName[];

/** Older names that still force a feature on for a whole build. */
const LEGACY_VITE: Partial<Record<FeatureName, string>> = { moneyChallenges: "VITE_TOPIC_CHALLENGES" };

type Env = Record<string, string | undefined>;
const buildEnv = (): Env => (import.meta as unknown as { env?: Env }).env ?? {};

/** VITE_<NAME>=on (or a legacy name): on for every parent on this build. */
export function buildOverride(name: FeatureName, env: Env = buildEnv()): boolean {
  const legacy = LEGACY_VITE[name];
  return env[FEATURE_VITE[name]] === "on" || (!!legacy && env[legacy] === "on");
}

/** Only true booleans for known names count; anything else is off. */
export function parseFeatures(raw: unknown): FeatureMap {
  const f = raw && typeof raw === "object" ? (raw as { features?: unknown }).features : undefined;
  if (!f || typeof f !== "object") return {};
  const out: FeatureMap = {};
  for (const n of FEATURE_NAMES) if ((f as Record<string, unknown>)[n] === true) out[n] = true;
  return out;
}

let current: FeatureMap = {};
const listeners = new Set<() => void>();

/** Replace the map (after sign-in, a child connected, or sign-out with {}). */
export function setFeatures(map: FeatureMap): void {
  current = map;
  for (const l of listeners) l();
}

/** Ask the Money service for this parent's map. Never throws: a failure is "everything off". */
export async function loadFeatures(get: () => Promise<unknown>): Promise<FeatureMap> {
  let map: FeatureMap = {};
  try { map = parseFeatures(await get()); } catch { /* off */ }
  setFeatures(map);
  return map;
}

const subscribe = (l: () => void): (() => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const snapshot = (): FeatureMap => current;

export function featureOn(name: FeatureName): boolean {
  return buildOverride(name) || current[name] === true;
}

export function useFeature(name: FeatureName): boolean {
  const map = useSyncExternalStore(subscribe, snapshot, snapshot);
  return buildOverride(name) || map[name] === true;
}
