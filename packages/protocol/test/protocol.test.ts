import { describe, expect, it } from "vitest";
import { MAX_MESSAGE_BYTES, cleanCode, cleanName, parseClientMessage } from "../src";

const parse = (message: unknown) => parseClientMessage(JSON.stringify(message));

describe("names", () => {
  it("are trimmed, with spaces tidied", () => {
    expect(cleanName("  Lee   Ann ")).toBe("Lee Ann");
  });

  it("lose control characters and text-direction tricks", () => {
    expect(cleanName("Le\u0000e\u202E")).toBe("Lee");
    expect(cleanName("\u2066Bo\u2069")).toBe("Bo");
  });

  it("keep emoji and letters from any language", () => {
    expect(cleanName("Zoë 🐧")).toBe("Zoë 🐧");
    expect(cleanName("ಲಕ್ಷ್ಮಿ")).toBe("ಲಕ್ಷ್ಮಿ");
  });

  it("are at most 20 characters", () => {
    expect(cleanName("x".repeat(50))).toBe("x".repeat(20));
  });

  it("must have something in them, and be text", () => {
    for (const raw of ["", "   ", "\u0000", 42, null, undefined, {}]) expect(cleanName(raw)).toBeNull();
  });
});

describe("room codes", () => {
  it("are taken in any case and spacing", () => {
    expect(cleanCode(" wx7k ")).toBe("WX7K");
    expect(cleanCode("W X 7 K")).toBe("WX7K");
  });

  it("are 4 characters, without letters and digits that look alike", () => {
    for (const raw of ["WX7", "WX7KK", "WXOK", "WX1K", "WXIK", "WX0K", 1234]) expect(cleanCode(raw)).toBeNull();
  });
});

describe("messages from a device", () => {
  it("are accepted when valid", () => {
    expect(parse({ t: "create", name: " Lee " })).toEqual({ t: "create", name: "Lee" });
    expect(parse({ t: "join", code: "wx7k", name: "Bo" })).toEqual({ t: "join", code: "WX7K", name: "Bo" });
    expect(parse({ t: "rejoin", code: "WX7K", key: "abcdefghijklmnop_-12" })).toEqual({
      t: "rejoin",
      code: "WX7K",
      key: "abcdefghijklmnop_-12",
    });
    expect(parse({ t: "move", action: { type: "bid", bid: 3 } })).toEqual({ t: "move", action: { type: "bid", bid: 3 } });
    expect(parse({ t: "ping", extra: 1 })).toEqual({ t: "ping" });
    expect(parse({ t: "move", action: { type: "chooseTrump", suit: "hearts" } })).toEqual({
      t: "move",
      action: { type: "chooseTrump", suit: "hearts" },
    });
    expect(parse({ t: "move", action: { type: "play", card: "J-spades-1" } })).toEqual({
      t: "move",
      action: { type: "play", card: "J-spades-1" },
    });
    expect(parse({ t: "react", reaction: "ghost" })).toEqual({ t: "react", reaction: "ghost" });
    for (const t of ["addComputer", "start", "leave", "nextHand", "pause", "resume", "playAgain"]) {
      expect(parse({ t })).toEqual({ t });
    }
    expect(parse({ t: "removeSeat", seat: 2 })).toEqual({ t: "removeSeat", seat: 2 });
    expect(parse({ t: "setLevel", level: "strong" })).toEqual({ t: "setLevel", level: "strong" });
    expect(parse({ t: "setLevel", level: "standard" })).toEqual({ t: "setLevel", level: "standard" });
  });

  it("keep only the fields they need", () => {
    expect(parse({ t: "pause", extra: "x".repeat(10) })).toEqual({ t: "pause" });
  });

  it("are refused when anything is wrong", () => {
    const bad = [
      { t: "nonsense" },
      { t: "setLevel" },
      { t: "setLevel", level: "expert" },
      { t: "create" },
      { t: "create", name: "   " },
      { t: "join", code: "WX7K" },
      { t: "join", code: "????", name: "Bo" },
      { t: "rejoin", code: "WX7K", key: "short" },
      { t: "rejoin", code: "WX7K", key: "has spaces in it, not allowed" },
      { t: "move", action: { type: "bid", bid: 12 } },
      { t: "move", action: { type: "bid", bid: 1.5 } },
      { t: "move", action: { type: "bid", bid: "3" } },
      { t: "move", action: { type: "chooseTrump", suit: "stars" } },
      { t: "move", action: { type: "play", card: 7 } },
      { t: "move", action: { type: "play", card: "x".repeat(21) } },
      { t: "move", action: { type: "cheat" } },
      { t: "move" },
      { t: "react", reaction: "💩" },
      { t: "react", reaction: "toString" },
      { t: "removeSeat", seat: "1" },
      [],
      "pause",
      null,
    ];
    for (const message of bad) expect(parse(message), JSON.stringify(message)).toBeNull();
  });

  it("are refused when not JSON, or too large", () => {
    expect(parseClientMessage("{not json")).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: "create", name: "x".repeat(MAX_MESSAGE_BYTES) }))).toBeNull();
  });
});
