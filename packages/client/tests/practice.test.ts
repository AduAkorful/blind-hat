import { describe, expect, it } from "vitest";
import { Problem, draw, inlineJobs, isDetective } from "../src/index.ts";
import { Practice } from "../src/practice.ts";

const order = (p: Practice) => p.round.get().members.map((m) => m.addr);

describe("the practice round", () => {
  it("plays a whole round through the real flows, the checker and the reveal proof", async () => {
    let n = 0;
    const p = await Practice.begin({ jobs: inlineJobs, occasion: "birthday", now: 2_000_000_000, random: () => (n++ * 0.37) % 1 });
    let r = p.round.get();
    expect(r.occasion).toBe("birthday");
    expect(r.design).toBe("birthday-2026");
    expect(r.host).toBe(p.guests[0]!.addr);
    expect(r.invited.map((i) => i.addr)).toEqual([p.you, ...p.guests.map((g) => g.addr)]);
    expect(r.phase).toBe("Registering");

    // Your shuffle reports every one of the proof's 80 rounds.
    const done: number[] = [];
    await p.join("Kojo", "Socks", (x) => x.done !== undefined && done.push(x.done));
    expect(done.at(-1)).toBe(80);
    expect(order(p)).toEqual([p.you]);

    const seen: string[] = [];
    await p.guestsJoin((g) => {
      seen.push(g.name);
    });
    expect(seen).toEqual(["Ada", "Ben", "Chidi", "Dina", "Emil"]);
    expect(p.round.get().step).toBe(6);

    // Opening before Start is refused, as on the chain.
    await expect(p.open()).rejects.toThrow("The round has not started.");
    await p.start();
    await p.open();
    expect(p.round.get().roundSeed).toBe("");
    await p.guestsOpen();
    r = p.round.get();
    expect(r.roundSeed).toMatch(/^[0-9a-f]{64}$/);
    expect(r.phase).toBe("Drawn");

    const to = await p.recipient();
    expect(to).not.toBeNull();
    expect(to!.addr).not.toBe(p.you);

    await expect(p.guess(p.guests[1]!.addr)).rejects.toThrow("Guesses run from exchange day until reveal night.");
    await p.skipToExchange();
    r = p.round.get();
    expect(r.phase).toBe("Guessing");
    for (const g of p.guests) {
      const m = r.members.find((x) => x.addr === g.addr)!;
      expect(m.guess).not.toBe("");
      expect(m.guess).not.toBe(g.addr);
      expect(m.keepsake).not.toBe("");
    }

    // Guess someone who is neither you nor your recipient.
    const pick = r.members.find((m) => m.addr !== p.you && m.addr !== to!.addr)!;
    await p.guess(pick.addr);
    expect(p.ornament()).not.toBeNull();

    await expect(p.reveal()).rejects.toThrow("Reveals open on reveal night.");
    p.skipToReveal();
    await p.reveal();
    await p.guestsReveal();
    r = p.round.get();
    const cards = r.members.map((m) => m.card).sort();
    expect(cards).toEqual([0, 1, 2, 3, 4, 5]);

    // The ring agrees with what your pieces said: you give to the card after yours.
    const me = r.members.find((m) => m.addr === p.you)!;
    const next = r.members.find((m) => m.card === (me.card + 1) % 6)!;
    expect(next.addr).toBe(to!.addr);
    const santa = r.members.find((m) => m.card === (me.card + 5) % 6)!;
    expect(isDetective(r, p.you)).toBe(santa.addr === pick.addr);

    const input = p.ornament()!;
    expect(input.title).toBe("Practice round");
    expect(input.name).toBe("Kojo");
    expect(input.charms.includes("detective")).toBe(isDetective(r, p.you));
    expect(input.charms.includes("ghost")).toBe(next.guess !== p.you);
    expect(draw(input)).toMatch(/^<svg/);
  }, 600_000);

  it("refuses a reveal proof that does not hold, and lets you keep without guessing", async () => {
    const p = await Practice.begin({ jobs: inlineJobs, occasion: "secret-santa", now: 2_000_000_000 });
    await p.join("Kojo", "");
    await p.guestsJoin();
    await p.start();
    await p.open();
    await p.guestsOpen();
    await p.skipToExchange();
    await p.keep();
    expect(p.round.get().members.find((m) => m.addr === p.you)!.keepsake).not.toBe("");
    p.skipToReveal();

    // A guest's proof sent from your address names a card that is not yours.
    const guest = p.table.signer(p.guests[1]!.addr);
    let proof = "";
    const capture = p.table.signer(p.you);
    p.table.before = (s) => {
      if (s.func === "Reveal" && s.who === guest.address) proof = s.args[1]!;
    };
    await p.guestsReveal();
    p.table.before = null;
    const err = await capture.call({ pkg: p.table.cfg.realm, func: "Reveal", args: [String(p.id), proof] }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Problem);
    expect((err as Problem).message).toBe("The reveal proof does not hold.");

    await p.reveal();
    expect(p.round.get().members.find((m) => m.addr === p.you)!.card).toBeGreaterThanOrEqual(0);
    expect(p.ornament()!.charms.includes("detective")).toBe(false);
  }, 600_000);

  it("only plays the occasions it knows", async () => {
    await expect(Practice.begin({ jobs: inlineJobs, occasion: "easter" })).rejects.toThrow("That occasion has no practice round.");
  });
});
