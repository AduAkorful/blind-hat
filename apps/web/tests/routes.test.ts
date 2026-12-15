import { describe, expect, it } from "vitest";
import { howPath, linkFromHash, parseRoute, pathOf, practicePath } from "../src/app/routes.ts";

describe("parseRoute", () => {
  it("reads every address the app has", () => {
    expect(parseRoute("/")).toEqual({ name: "home" });
    expect(parseRoute("/hats")).toEqual({ name: "hats" });
    expect(parseRoute("/practice")).toEqual({ name: "practice", occasion: null, from: null, link: null });
    expect(parseRoute("/new")).toEqual({ name: "new", from: null });
    expect(parseRoute("/new", "#again=4")).toEqual({ name: "new", from: 4 });
    expect(parseRoute("/new", "#again=04")).toEqual({ name: "new", from: null });
    expect(parseRoute("/r/12/host")).toEqual({ name: "host", id: 12 });
    expect(parseRoute("/r/12/ornament")).toEqual({ name: "ornament", id: 12 });
    expect(parseRoute("/r/12/group")).toEqual({ name: "group", id: 12 });
    expect(pathOf({ name: "group", id: 12 })).toBe("/r/12/group");
    expect(parseRoute("/me")).toEqual({ name: "me" });
    expect(parseRoute("/notices")).toEqual({ name: "notices" });
    expect(parseRoute("/parts")).toEqual({ name: "parts" });
    expect(parseRoute("/r/12")).toEqual({ name: "round", id: 12, link: null });
    expect(parseRoute("/r/12/check")).toEqual({ name: "check", id: 12 });
  });

  it("carries the practice round's occasion, and the invitation it came from", () => {
    expect(parseRoute("/practice", "#occasion=birthday")).toEqual({ name: "practice", occasion: "birthday", from: null, link: null });
    expect(parseRoute("/practice", "#occasion=birthday&from=7&k=abc_-1")).toEqual({ name: "practice", occasion: "birthday", from: 7, link: "abc_-1" });
    // A link key means nothing without its round, and odd values are dropped.
    expect(parseRoute("/practice", "#k=abc")).toEqual({ name: "practice", occasion: null, from: null, link: null });
    expect(parseRoute("/practice", "#occasion=Bad!&from=0")).toEqual({ name: "practice", occasion: null, from: null, link: null });
    expect(practicePath("secret-santa")).toBe("/practice#occasion=secret-santa");
    expect(practicePath("secret-santa", 7, "abc")).toBe("/practice#occasion=secret-santa&from=7&k=abc");
    expect(practicePath("secret-santa", 7, null)).toBe("/practice#occasion=secret-santa&from=7");
    expect(parseRoute("/practice", practicePath("birthday", 3, "k1").slice("/practice".length))).toEqual({ name: "practice", occasion: "birthday", from: 3, link: "k1" });
  });

  it("carries the invitation through How it works, so the way back still has its key", () => {
    expect(parseRoute("/how")).toEqual({ name: "how", occasion: null, from: null, link: null });
    expect(howPath(null)).toBe("/how");
    expect(howPath("birthday", 7, "abc")).toBe("/how#occasion=birthday&from=7&k=abc");
    expect(parseRoute("/how", "#occasion=birthday&from=7&k=abc")).toEqual({ name: "how", occasion: "birthday", from: 7, link: "abc" });
    expect(practicePath(null)).toBe("/practice");
  });

  it("forgives a trailing slash", () => {
    expect(parseRoute("/me/")).toEqual({ name: "me" });
    expect(parseRoute("/r/3/")).toEqual({ name: "round", id: 3, link: null });
  });

  it("keeps the invitation key from the fragment", () => {
    expect(parseRoute("/r/7", "#k=abc_DEF-123")).toEqual({ name: "round", id: 7, link: "abc_DEF-123" });
    expect(parseRoute("/r/7", "#x=1&k=key")).toEqual({ name: "round", id: 7, link: "key" });
  });

  it("refuses round ids that are not plain positive numbers", () => {
    for (const p of ["/r/0", "/r/01", "/r/-1", "/r/1.5", "/r/abc", "/r/", "/r/1e3", "/r/9999999999999999", "/r/1/other", "/r/1/check/x"])
      expect(parseRoute(p).name, p).toBe("missing");
  });

  it("names unknown paths", () => {
    expect(parseRoute("/nowhere")).toEqual({ name: "missing", path: "/nowhere" });
  });
});

describe("linkFromHash", () => {
  it("accepts only base64url keys", () => {
    expect(linkFromHash("")).toBeNull();
    expect(linkFromHash("#k=")).toBeNull();
    expect(linkFromHash("#k=a b")).toBeNull();
    expect(linkFromHash("#k=<script>")).toBeNull();
    expect(linkFromHash("k=ok")).toBe("ok");
  });
});

describe("pathOf", () => {
  it("writes addresses back, without the invitation key", () => {
    expect(pathOf({ name: "home" })).toBe("/");
    expect(pathOf({ name: "round", id: 4, link: "secret" })).toBe("/r/4");
    expect(pathOf({ name: "check", id: 4 })).toBe("/r/4/check");
    expect(pathOf({ name: "notices" })).toBe("/notices");
    for (const p of ["/", "/practice", "/how", "/new", "/me", "/notices", "/r/9", "/r/9/check", "/r/9/host", "/r/9/ornament"]) expect(pathOf(parseRoute(p))).toBe(p);
  });
});
