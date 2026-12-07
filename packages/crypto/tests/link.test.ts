import { describe, expect, it } from "vitest";
import { newLinkKey, requestMessage, signRequest, verifyRequest } from "../src/index.ts";
import { REF } from "./helpers.ts";

describe("link requests", () => {
  const link = newLinkKey(new Uint8Array(32).fill(7));
  const sig = signRequest(link.secretKey, REF, "g1joiner", "Ada");

  it("verify for the address, name and round signed", () => {
    expect(verifyRequest(link.publicKey, REF, "g1joiner", "Ada", sig)).toBe(true);
  });

  it("fail for another address, name, round or key", () => {
    expect(verifyRequest(link.publicKey, REF, "g1other", "Ada", sig)).toBe(false);
    expect(verifyRequest(link.publicKey, REF, "g1joiner", "Bob", sig)).toBe(false);
    expect(verifyRequest(link.publicKey, { ...REF, round: REF.round + 1n }, "g1joiner", "Ada", sig)).toBe(false);
    expect(verifyRequest(newLinkKey().publicKey, REF, "g1joiner", "Ada", sig)).toBe(false);
  });

  it("keep the address and name apart in the signed bytes", () => {
    expect(requestMessage(REF, "g1ab", "c")).not.toEqual(requestMessage(REF, "g1a", "bc"));
  });
});
