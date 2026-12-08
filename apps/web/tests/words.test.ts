import { Problem, startProblem } from "@blind-hat/client";
import { describe, expect, it } from "vitest";
import { dateLine } from "../src/ui/parts/DateLine.tsx";
import { aboutGnot, occasionWords, problemWords } from "../src/ui/words.ts";

describe("occasionWords", () => {
  it("brings only the occasion's word for the giver", () => {
    expect(occasionWords("secret-santa")).toEqual({ giver: "Santa", yourGiver: "Your Santa" });
    expect(occasionWords("birthday").giver).toBe("secret giver");
    expect(occasionWords("added-later").yourGiver).toBe("Your secret giver");
  });
});

describe("problemWords", () => {
  it("rewrites the client's sentences in the app's voice", () => {
    expect(problemWords(new Problem("missing", "This browser does not hold your secrets for this round. Restore them from your recovery code."))).toBe(
      "This browser doesn't have your card's key. Paste your recovery code to open it.",
    );
    expect(problemWords(new Problem("wallet", "Adena is on test5. Switch it to dev."))).toBe("Adena is set to test5. Switch it to dev in Adena, then try again.");
    expect(problemWords(new Problem("precheck", "Ama still has to register again."))).toBe("Ama still needs to shuffle in again.");
  });

  it("names dates as the screens label them", () => {
    expect(problemWords(new Problem("precheck", "Dates can only move later: draw by."))).toBe("Dates can only move later. Set “Open your card by” back to where it was or later.");
    expect(problemWords(new Problem("precheck", "This date has passed and cannot change: register by."))).toBe("“Names in by” has passed, so it stays as it was.");
  });

  it("turns the waiting time before Start into when it opens", () => {
    expect(problemWords(new Problem("precheck", "The hat changed less than 30 minutes ago. Wait 12 more minutes for the checks."))).toBe(
      "You can start in 12 minutes. The hat stays still for 30 minutes after each change, so anyone can check it.",
    );
  });

  it("knows every sentence startProblem gives", () => {
    const base = {
      cancelled: false,
      startedAt: 0,
      waiting: false,
      members: [],
      hat: "",
      lastChange: 0,
      drawBy: 0,
    };
    const timing = { checkWindow: 1800, drawLead: 86400, prizeAfter: 0, prizeWindow: 0 };
    const said = [
      startProblem({ ...base, cancelled: true } as never, 0, timing),
      startProblem({ ...base, startedAt: 1 } as never, 0, timing),
      startProblem({ ...base, waiting: true } as never, 0, timing),
      startProblem(base as never, 0, timing),
    ];
    for (const line of said) {
      expect(line).toBeTypeOf("string");
      if (line === "This round was cancelled.") continue; // already in the voice
      expect(problemWords(line!), line!).not.toBe(line);
    }
  });

  it("says plainly when the person declined", () => {
    expect(problemWords(new Problem("rejected", "User rejected"))).toBe("You declined in your wallet, so nothing was sent.");
  });

  it("passes unknown sentences through", () => {
    expect(problemWords(new Problem("refused", "Something only the realm says."))).toBe("Something only the realm says.");
    expect(problemWords("plain")).toBe("plain");
  });
});

describe("dateLine", () => {
  const at = Date.UTC(2026, 11, 18, 18, 0) / 1000;
  it("writes the weekday and date in the given zone", () => {
    expect(dateLine(at, { locale: "en-GB", timeZone: "UTC" })).toBe("Fri 18 Dec");
    expect(dateLine(at, { locale: "en-GB", timeZone: "UTC", time: true })).toBe("Fri 18 Dec, 18:00");
  });
  it("moves to the reader's zone", () => {
    expect(dateLine(at, { locale: "en-GB", timeZone: "Pacific/Auckland" })).toBe("Sat 19 Dec");
  });
});

describe("aboutGnot", () => {
  it("keeps whole cents and rounds a finer share down, saying so", () => {
    expect(aboutGnot(500_000n)).toBe("0.5 GNOT");
    expect(aboutGnot(333_333n)).toBe("about 0.33 GNOT");
  });
});
