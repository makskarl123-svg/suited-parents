import { describe, expect, it } from "vitest";
import { featureOn, loadFeatures, parseFeatures, setFeatures } from "./features";

describe("the tester ring, parent side", () => {
  it("only true booleans for known features count", () => {
    expect(parseFeatures({ features: { moneyChallenges: true, missionPhotos: "true", unknownThing: true } })).toEqual({ moneyChallenges: true });
    expect(parseFeatures(undefined)).toEqual({});
  });

  it("off until the service says yes; a failed call (an older service: 404) is everything off", async () => {
    expect(featureOn("missionPhotos")).toBe(false);
    await loadFeatures(() => Promise.resolve({ features: { missionPhotos: true } }));
    expect(featureOn("missionPhotos")).toBe(true);
    await loadFeatures(() => Promise.reject(new Error("not found")));
    expect(featureOn("missionPhotos")).toBe(false);
    setFeatures({});
  });
});
