import { describe, expect, it } from "vitest";
import { cleanName, looksLikeId, payerLabel, paymentTitle, selfLabel, topUpNote } from "./sender";

const RAW = "user_3NHd1db4w90d5ZEheYPeBH90cKH";

describe("never an id where a person reads", () => {
  it("spots Clerk ids, uuids, Mongo ids and emails; leaves words alone", () => {
    for (const id of [RAW, "6571f0c2a9e4b3d1c8f7a6b5", "0b7c6f1e-3a2d-4c5b-9e8f-7a6b5c4d3e2f", "sara@family.test"]) expect(looksLikeId(id), id).toBe(true);
    for (const w of ["Mum", "Sara", "Jean-Luc", "Top-up", "Well", "12"]) expect(looksLikeId(w), w).toBe(false);
    expect(cleanName(RAW)).toBeNull();
    expect(cleanName("Sara Ahmed")).toBe("Sara Ahmed");
  });

  it("the top-up note: what the parent typed, else \"Pocket money\"; never the parent's id or email", () => {
    expect(topUpNote("")).toBe("Pocket money");
    expect(topUpNote(undefined)).toBe("Pocket money");
    expect(topUpNote(`From ${RAW}`)).toBe("Pocket money");
    expect(topUpNote("me@family.test")).toBe("Pocket money");
    expect(topUpNote("  Well done this week ")).toBe("Well done this week");
  });

  it("who sent it: \"You\" for my own sends, the other grown-up's name for theirs, never an id", () => {
    expect(payerLabel({ fromGuardianId: RAW }, RAW)).toBe("You");
    expect(payerLabel({ fromGuardianId: "user_dad", from: { name: "Ali Hassan" } }, RAW)).toBe("Ali Hassan");
    expect(payerLabel({ fromGuardianId: "user_dad", from: { name: "user_dad" } }, RAW)).toBe("Another grown-up");
    expect(payerLabel({ fromGuardianId: "user_dad" }, RAW)).toBe("Another grown-up");
    expect(payerLabel({ fromGuardianId: RAW }, null)).toBe("Another grown-up");
  });

  it("a payment's title has no id in it, even from records written before the service cleaned them", () => {
    expect(paymentTitle({ description: `From ${RAW}`, kind: "top-up" })).toBe("Pocket money");
    expect(paymentTitle({ description: RAW, kind: "allowance" })).toBe("Pocket money");
    expect(paymentTitle({ description: "From user 3NHd1db4w90d5ZEheYPeBH90c", kind: "top-up" })).toBe("Pocket money");
    expect(paymentTitle({ description: "Well done this week", kind: "top-up" })).toBe("Well done this week");
    expect(paymentTitle({ description: "Pledge kept: Saving done", kind: "pledge" })).toBe("Pledge kept: Saving done");
  });

  it("the signed-in parent on their own screens: their name, else \"You\"", () => {
    expect(selfLabel({ fullName: "Sara Ahmed", firstName: "Sara" })).toBe("Sara Ahmed");
    expect(selfLabel({ fullName: null, firstName: "Sara" })).toBe("Sara");
    expect(selfLabel({ fullName: RAW })).toBe("You");
    expect(selfLabel(null)).toBe("You");
  });
});
