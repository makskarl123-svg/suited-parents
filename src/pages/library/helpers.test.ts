import { describe, expect, it } from "vitest";
import type { LibraryEntry, MoneyStory, PlanLine, TopicChallenge } from "../../api";
import { amountChoices, amountText, assignWords, bandOrder, compared, customChoices, customReady, defaultPayMode, filterEntries, gapBars, gapClass, gapHeadline, goalSplit, guestsOf, isFestival, isoDaysOn, libraryOwns, simulated, matchWords, partyRows, partyTracker, stateChip } from "./helpers";

const entry = (o: Partial<LibraryEntry>): LibraryEntry => ({
  id: "x", kind: "life", title: "X", icon: "gift", ladder: "celebrate", ladderName: "Celebrations", level: 2, levelLabel: "Level 2", bands: ["g67"], fits: true,
  flagship: false, recommended: [80, 150], decision: false, does: "", sees: "", lessons: [], state: "ready", doneCount: 0, ...o,
});
const rec = (o: Partial<TopicChallenge>): TopicChallenge => ({
  id: "c1", childId: "omar", grade: 6, band: "own-account", topic: { domain: "LB", thread: "party", title: "Plan my birthday party" }, task: "Plan my birthday party",
  amount: 300, currency: "AED", leftoverRule: "keep", status: "on", history: [], offeredBy: "mum", offeredAt: "2026-12-01T10:00:00Z", spotted: [], updatedAt: "2026-12-01T10:00:00Z", prefill: [], ...o,
});
const PARTS = [
  { id: "venue", name: "Where", icon: "home", options: [] },
  { id: "food", name: "Food", icon: "pot", options: [] },
  { id: "cake", name: "Cake", icon: "cake", options: [] },
];
const plan: PlanLine[] = [
  { part: "venue", item: "At home", price: 0, qty: 1, alt: { item: "Trampoline park", price: 360 } },
  { part: "food", item: "Pizza", price: 12, qty: 8 },
  { part: "cake", item: "Bakery cake", price: 85, qty: 1 },
];

describe("amounts", () => {
  it("offers the low end, a nice middle and the high end of a recommendation, as the prototype does", () => {
    expect(amountChoices([80, 150])).toEqual([80, 100, 150]);
    expect(amountChoices([5, 20])).toEqual([5, 10, 20]);
    expect(amountChoices([250, 500])).toEqual([250, 350, 500]);
    expect(amountChoices([200, 300])).toEqual([200, 250, 300]);
    expect(amountChoices([100, 500])).toEqual([100, 300, 500]);
    // Rounding down to 50 would land on the low end: the midpoint to 10 instead.
    expect(amountChoices([50, 100])).toEqual([50, 80, 100]);
    expect(amountChoices([20, 40])).toEqual([20, 30, 40]);
    expect(amountChoices(null)).toEqual([]);
  });
  it("sizes a parent's own challenge inside the band", () => {
    expect(customChoices(300)).toEqual([100, 150, 300]);
    expect(customChoices(100)).toEqual([30, 50, 100]);
    expect(customChoices(20)).toEqual([5, 10, 20]);
  });
  it("keeps digits and two decimal places of what was typed", () => {
    expect(amountText("12a3.456")).toEqual({ text: "123.45", value: 123.45 });
    expect(amountText("")).toEqual({ text: "", value: null });
    expect(amountText("0")).toEqual({ text: "0", value: null });
  });
  it("Grades 1 to 3 pay at the till; older children can have it sent", () => {
    expect(defaultPayMode(2)).toBe("till");
    expect(defaultPayMode(3)).toBe("till");
    expect(defaultPayMode(4)).toBe("send");
    expect(defaultPayMode(null)).toBe("send");
  });
});

describe("browse", () => {
  it("puts the child's band first and filters by kind and band", () => {
    expect(bandOrder("g45")).toEqual(["g45", "g13", "g67"]);
    expect(bandOrder(null)).toEqual(["g13", "g45", "g67"]);
    const es = [entry({ id: "a", kind: "topic", bands: ["g45", "g67"] }), entry({ id: "b", kind: "life", bands: ["g13"] }), entry({ id: "c", kind: "goal", bands: ["g67"] })];
    expect(filterEntries(es, "all", "g67").map((e) => e.id)).toEqual(["a", "c"]);
    expect(filterEntries(es, "life", "g13").map((e) => e.id)).toEqual(["b"]);
  });
  it("says each state in the parent's words", () => {
    expect(stateChip(entry({ state: "ready" }), "Omar")).toEqual({ k: "open", t: "Ready" });
    expect(stateChip(entry({ state: "done", doneCount: 2 }), "Omar").t).toBe("Done 2 times");
    expect(stateChip(entry({ state: "asked" }), "Omar")).toEqual({ k: "active", t: "Omar asked" });
    expect(stateChip(entry({ state: "off", why: "Family choice" }), "Omar")).toEqual({ k: "off", t: "Family choice" });
    expect(stateChip(entry({ state: "soon", why: "August" }), "Omar")).toEqual({ k: "soon", t: "August" });
    expect(stateChip(entry({ state: "locked", why: "Finish Build a Budget" }), "Omar")).toEqual({ k: "locked", t: "Locked" });
  });
  it("names the one primary action", () => {
    expect(assignWords(entry({}), "Omar")).toBe("Assign to Omar");
    expect(assignWords(entry({ state: "locked" }), "Omar")).toBe("Open early for Omar");
    expect(assignWords(entry({ state: "off" }), "Omar")).toBe("Assign this one to Omar");
    expect(assignWords(entry({ kind: "goal" }), "Omar")).toBe("Set the goal for Omar");
  });
  it("knows the festival entries", () => {
    expect(isFestival("eid-budget")).toBe(true);
    expect(isFestival("back-to-school")).toBe(false);
  });
});

describe("which cards a library record runs on", () => {
  it("asks, goals, decisions and the party before its result are the library's; the rest run on the topic cards", () => {
    expect(libraryOwns(rec({ libraryId: undefined }))).toBe(false);
    expect(libraryOwns(rec({ libraryId: "day-out", status: "asked" }))).toBe(true);
    expect(libraryOwns(rec({ libraryId: "parent-goal", kind: "goal", status: "saving" }))).toBe(true);
    expect(libraryOwns(rec({ libraryId: "eid-budget", decision: true, status: "planned" }))).toBe(true);
    expect(libraryOwns(rec({ libraryId: "eid-budget", decision: true, mode: "practice", status: "planned" }))).toBe(false);
    expect(libraryOwns(rec({ libraryId: "party", status: "shopping" }))).toBe(true);
    expect(libraryOwns(rec({ libraryId: "party", status: "checked" }))).toBe(false);
    expect(libraryOwns(rec({ libraryId: "birthday-present", status: "planned" }))).toBe(false);
  });
});

describe("the party", () => {
  it("reads the plan part by part, the guests and what was compared", () => {
    expect(partyRows(plan, PARTS)).toEqual([{ label: "Where: at home", amount: 0 }, { label: "Food: pizza", amount: 96 }, { label: "Cake: bakery cake", amount: 85 }]);
    expect(guestsOf(plan)).toBe(8);
    expect(guestsOf([{ item: "Milk", price: 5, qty: 2 }])).toBeNull();
    expect(compared(plan)).toEqual([{ other: "trampoline park", otherCost: 360, chose: "home", choseCost: 0 }]);
  });
  it("tracks what is approved against the plan and the budget", () => {
    const c = rec({ libraryId: "party", plan: { lines: plan, total: 181, at: "", by: "omar" }, parts: [
      { id: "p1", part: "cake", item: "Bakery cake", amount: 85, status: "approved", askedAt: "" },
      { id: "p2", part: "food", item: "Pizza", amount: 96, status: "asked", askedAt: "" },
    ] });
    expect(partyTracker(c)).toEqual({ approved: 85, plan: 181, budget: 300, pctPlan: 47, waiting: 1 });
    expect(partyTracker({ ...c, partsApproved: 181 }).approved).toBe(181);
  });
});

describe("goals", () => {
  it("splits the target by the match", () => {
    expect(goalSplit(150, 0.5)).toEqual({ theirs: 100, yours: 50 });
    expect(goalSplit(150, 0)).toEqual({ theirs: 150, yours: 0 });
    expect(goalSplit(200, 1)).toEqual({ theirs: 100, yours: 100 });
    expect(matchWords(0.5)).toBe("1 for every 2");
    expect(isoDaysOn(1, new Date("2026-12-31T10:00:00"))).toBe("2027-01-01");
  });
});

describe("the money story", () => {
  const story: MoneyStory = {
    childId: "omar", displayName: "Omar",
    tiles: { done: 3, planGapNow: 3, planGapThen: 22, saved: 10, kept: 5, given: 0, independent: 3 },
    timeline: [
      { id: "c3", at: "2026-11-20T10:00:00Z", title: "Zaid's present", kind: "life", planned: 100, spent: 97, gapPct: 3, over: false },
      { id: "c2", at: "2026-10-20T10:00:00Z", title: "Eid budget", kind: "seasonal", note: "Decided, no money moved" },
      { id: "c1", at: "2026-09-20T10:00:00Z", title: "Grocery run", kind: "topic", planned: 100, spent: 122, gapPct: 22, over: true },
    ],
    highlights: [], next: null,
  };
  it("draws the plan gap oldest first, leaving out what had no plan to check", () => {
    expect(gapBars(story.timeline).map((b) => [b.id, b.gap])).toEqual([["c1", 22], ["c3", 3]]);
    expect(gapHeadline(story, "his")).toBe("His plan gap fell from 22% to 3%.");
    expect(gapHeadline({ ...story, tiles: { ...story.tiles, planGapThen: null } }, "his")).toBeNull();
    expect(gapClass(3)).toBe("good");
    expect(gapClass(10)).toBe("mid");
    expect(gapClass(22)).toBe("over");
  });
});

describe("small checks", () => {
  it("a custom challenge needs a title, what they do and an amount", () => {
    expect(customReady("Breakfast", "Plan it", 100)).toBe(true);
    expect(customReady(" ", "Plan it", 100)).toBe(false);
    expect(customReady("Breakfast", "Plan it", null)).toBe(false);
  });
  it("spots a simulated payment by its ref or in the family's payments", () => {
    expect(simulated([], [{ paymentId: "p1", simulated: true }])).toBe(true);
    expect(simulated([{ id: "p1", simulated: true } as never], [{ paymentId: "p1" }])).toBe(true);
    expect(simulated([{ id: "p1" } as never], [{ paymentId: "p1" }, undefined])).toBe(false);
  });
});
