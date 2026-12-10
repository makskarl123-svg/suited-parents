import { describe, expect, it } from "vitest";
import { parseAsk } from "./ask";

describe("a child's ask link, cleaned", () => {
  it("reads the code, the first name and the interests", () => {
    expect(parseAsk("?ask=kte27&n=Noor&l=sports,music")).toEqual({ code: "KTE27", name: "Noor", loves: ["sports", "music"] });
  });
  it("drops anything that is not a name, an interest or a code", () => {
    expect(parseAsk("?ask=KTE-27&n=<b>Noor</b>123&l=sports,hack,music,music,art,cooking,reading")).toEqual({ code: "KTE27", name: "bNoorb", loves: ["sports", "music", "art", "cooking"] });
  });
  it("keeps names in any script and caps them at 16", () => {
    expect(parseAsk("?ask=ABC12&n=" + encodeURIComponent("نور"))?.name).toBe("نور");
    expect(parseAsk("?ask=ABC12&n=Abcdefghijklmnopqrst")?.name).toHaveLength(16);
  });
  it("ignores a link without a real code", () => {
    expect(parseAsk("?n=Noor")).toBeNull();
    expect(parseAsk("?ask=a!")).toBeNull();
  });
});
