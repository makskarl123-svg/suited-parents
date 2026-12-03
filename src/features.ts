/**
 * Tester-ring flags (Lane I's convention, FLAGS.md, 3 Dec 2026): useFeature(name).
 *
 * SHIM: Lane I's PR adds the real hook at this same path (it reads the Money service's
 * GET /me/features for the signed-in parent). Until then only the global override works:
 * VITE_<NAME>=on, e.g. VITE_MONTHLY_REPORT=on. When both are merged, keep Lane I's version.
 * False while loading or failing, so nobody outside the ring ever sees a flash of a feature.
 */
export type FeatureName = "moneyChallenges" | "moneyRewardCard" | "missionPhotos" | "allDomainsB2C" | "advancedComingSoon" | "monthlyReport" | "tonightsChat" | "challengeLibrary" | "leanSimNote";

const envName = (name: FeatureName): string => `VITE_${name.replace(/[A-Z0-9]+/g, (m) => `_${m}`).toUpperCase()}`;

export function useFeature(name: FeatureName): boolean {
  return (import.meta.env[envName(name)] as string | undefined) === "on";
}
