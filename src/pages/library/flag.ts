/**
 * The Challenge Library's gate in the parent app: the tester-ring flag
 * "challengeLibrary" (FLAGS.md, src/features.ts). False while loading or failing.
 * A hook: call it at the top of a component, before any early return, and pass
 * the boolean down to anything that isn't a component.
 */
import { useFeature } from "../../features";

export function useLibraryOn(): boolean {
  return useFeature("challengeLibrary");
}

/** The running library challenges reuse the topic challenge cards, which sit behind "moneyChallenges". */
export function useChallengeCardsOn(): boolean {
  return useFeature("moneyChallenges");
}
