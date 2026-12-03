import { describe, expect, it } from "vitest";
import type { ChallengeCheck } from "../api";
import { amountOptions, clock, howClose, taskWords, voiceNote } from "./Challenges";
import { buildOverride, featureOn } from "../features";

const check = (plannedTotal: number, actualTotal: number, withinPlan: boolean): ChallengeCheck => ({ lines: [], plannedTotal, actualTotal, variance: Math.round((actualTotal - plannedTotal) * 100) / 100, withinPlan, notes: [], source: "receipt", at: "2026-12-02T10:00:00Z" });

describe("topic challenges", () => {
  it("is off unless the Money service says so, or VITE_MONEY_CHALLENGES (or the old VITE_TOPIC_CHALLENGES) is exactly on", () => {
    expect(featureOn("moneyChallenges")).toBe(false);
    expect(buildOverride("moneyChallenges", { VITE_MONEY_CHALLENGES: "on" })).toBe(true);
    expect(buildOverride("moneyChallenges", { VITE_TOPIC_CHALLENGES: "on" })).toBe(true);
    expect(buildOverride("moneyChallenges", { VITE_MONEY_CHALLENGES: "yes" })).toBe(false);
  });

  it("offers the recommended amount and two steps up, sized by band", () => {
    expect(amountOptions(300)).toEqual([300, 350, 400]);
    expect(amountOptions(100)).toEqual([100, 120, 140]);
    expect(amountOptions(20)).toEqual([20, 25, 30]);
  });

  it("reads a voice note reference and nothing else", () => {
    expect(voiceNote("vn:abc123:12")).toEqual({ id: "abc123", seconds: 12 });
    expect(voiceNote("vn:abc123")).toBeNull();
    expect(voiceNote("https://example.com/a.mp3")).toBeNull();
    expect(voiceNote(undefined)).toBeNull();
    expect(clock(12)).toBe("0:12");
    expect(clock(75)).toBe("1:15");
  });

  it("puts the task in a sentence", () => {
    expect(taskWords("Family dinner")).toEqual({ core: "family dinner", a: "a family dinner", the: "the family dinner" });
    expect(taskWords("A picnic").the).toBe("the picnic");
    expect(taskWords("Weekly snacks").a).toBe("weekly snacks");
    expect(taskWords("Eid lunch")).toEqual({ core: "Eid lunch", a: "an Eid lunch", the: "the Eid lunch" });
  });

  it("says how close the spend came to the plan, kindly", () => {
    expect(howClose(check(286, 291, true))).toEqual({ short: "within 2%", long: "Within 2% of the plan", head: "Real budgeter!" });
    expect(howClose(check(286, 286, true)).short).toBe("spot on");
    expect(howClose(check(100, 120, false))).toMatchObject({ short: "20% over", head: "Good first go!" });
    expect(howClose(check(286, 250, true))).toMatchObject({ short: "13% under", head: "Under budget!" });
  });
});
