/**
 * Tester-ring features (scratchpad lanes/FLAGS.md, Lane I). STAND-IN: Lane I's
 * src/features.ts replaces this file at rebase (same name and signature:
 * useFeature(name) -> boolean, false while loading or failing). Until then a
 * feature is on only through the global override VITE_<NAME>=on, so nothing
 * reaches real families from this branch.
 */
export type FeatureName = "parentTodayV2" | "moneyChallenges" | "missionPhotos" | "leanSimNote";

const ENV: Record<FeatureName, string> = {
  parentTodayV2: "VITE_PARENT_TODAY_V2",
  moneyChallenges: "VITE_MONEY_CHALLENGES",
  missionPhotos: "VITE_MISSION_PHOTOS",
  leanSimNote: "VITE_LEAN_SIM_NOTE",
};

export function featureOn(name: FeatureName): boolean {
  return (import.meta.env[ENV[name]] as string | undefined) === "on";
}

export function useFeature(name: FeatureName): boolean {
  return featureOn(name);
}
