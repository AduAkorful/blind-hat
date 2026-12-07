import { describe, expect, it } from "vitest";
import { encodeAddress, isAddress, testAddress } from "../src/index.ts";

describe("addresses", () => {
  it("matches testutils.TestAddress", () => {
    // From gno's own realm tests.
    expect(testAddress("alice")).toBe("g1v9kxjcm9ta047h6lta047h6lta047h6lzd40gh");
  });

  it("checks the checksum", () => {
    const a = testAddress("bob");
    expect(isAddress(a)).toBe(true);
    expect(isAddress("g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5")).toBe(true);
    expect(isAddress(a.slice(0, -1) + (a.endsWith("q") ? "p" : "q"))).toBe(false);
    expect(isAddress("cosmos1" + a.slice(2))).toBe(false);
  });

  it("encodes 20 bytes only", () => {
    expect(() => encodeAddress(new Uint8Array(19))).toThrow();
    expect(() => testAddress("a name longer than twenty")).toThrow();
  });
});
