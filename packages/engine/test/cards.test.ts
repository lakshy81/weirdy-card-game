import { describe, expect, it } from "vitest";
import { RANKS, cardId, cardsFor, parseCardId, rankStrength } from "../src";

describe("cards for each number of players (the table in RULES.md)", () => {
  it.each([
    // players, decks, lowest rank kept, cards, left over
    [3, 1, "6", 36, 3],
    [4, 2, "9", 48, 4],
    [5, 2, "8", 56, 1],
    [6, 2, "6", 72, 6],
  ] as const)("%i players: %i deck(s), J down to %s, %i cards, %i left over", (players, decks, lowest, count, left) => {
    const set = cardsFor(players);
    expect(set.decks).toBe(decks);
    expect(set.ranks[0]).toBe("J");
    expect(set.ranks.at(-1)).toBe(lowest);
    expect(set.cards).toHaveLength(count);
    expect(count - players * 11).toBe(left);
  });

  it("gives every card a different id, with two decks too", () => {
    for (const players of [3, 4, 5, 6]) {
      const ids = cardsFor(players).cards.map(cardId);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("uses every card twice with two decks", () => {
    const copies = cardsFor(4).cards.filter((c) => c.rank === "J" && c.suit === "hearts");
    expect(copies.map((c) => c.copy)).toEqual([1, 2]);
  });

  it("refuses fewer than 3 or more than 6 players", () => {
    expect(() => cardsFor(2)).toThrow();
    expect(() => cardsFor(7)).toThrow();
    expect(() => cardsFor(4.5)).toThrow();
  });
});

describe("ranks", () => {
  it("puts the Jack highest, then A, K, Q, 10 down to 5", () => {
    const order = [...RANKS].sort((a, b) => rankStrength(b) - rankStrength(a));
    expect(order).toEqual(["J", "A", "K", "Q", "10", "9", "8", "7", "6", "5"]);
  });
});

describe("card ids", () => {
  it("turn back into the same card", () => {
    for (const card of cardsFor(6).cards) expect(parseCardId(cardId(card))).toEqual(card);
  });

  it("reject anything else", () => {
    for (const id of ["", "J", "J-spades", "4-spades-1", "J-stars-1", "J-spades-3"]) {
      expect(parseCardId(id)).toBeNull();
    }
  });
});
