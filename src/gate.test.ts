import { describe, expect, it } from "vitest";
import { decide } from "./gate";

const at = (url: string) => { const u = new URL(url); return { pathname: u.pathname, search: u.search, hostname: u.hostname }; };

describe("the invite gate", () => {
  it("invite-only off: exactly today's app (the domain redirect still guards production)", () => {
    expect(decide(at("https://parents.suited.ae/"), false, null)).toEqual({ kind: "app" });
    expect(decide(at("https://parents.suited.ae/join"), false, null)).toEqual({ kind: "join", invite: "" });
  });
  it("invite-only on: no invite means www.suited.ae, on every path", () => {
    expect(decide(at("https://parents.suited.ae/"), true, null)).toEqual({ kind: "redirect", to: "https://www.suited.ae" });
    expect(decide(at("https://parents.suited.ae/join"), true, null)).toEqual({ kind: "redirect", to: "https://www.suited.ae" });
  });
  it("an invite in the link, or one kept on the device, opens the door", () => {
    expect(decide(at("https://parents.suited.ae/join?invite=KITE2026"), true, null)).toEqual({ kind: "join", invite: "KITE2026" });
    expect(decide(at("https://parents.suited.ae/join/sso-callback"), true, "KITE2026")).toEqual({ kind: "join", invite: "KITE2026" });
    expect(decide(at("https://parents.suited.ae/"), true, "KITE2026")).toEqual({ kind: "app" });
  });
  it("local development is never redirected", () => {
    expect(decide(at("http://localhost:5181/join"), true, null)).toEqual({ kind: "join", invite: "" });
  });
});
