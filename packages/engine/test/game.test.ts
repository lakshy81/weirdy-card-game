import { describe, expect, it } from "vitest";
import {
  type GameState,
  type Play,
  apply,
  cardId,
  cardsFor,
  gameWinner,
  handPoints,
  legalActions,
  newGame,
  startNextHand,
  trickWinner,
} from "../src";
import { card, must, playingState } from "./helpers";

const ids = (cards: { suit: string; rank: string; copy: number }[]) =>
  cards.map((c) => cardId(c as Parameters<typeof cardId>[0])).sort();

/** Plays a hand to the end, each seat making its first legal move with the given bids. */
function playHand(state: GameState, bids: (seat: number) => number): GameState {
  let s = state;
  while (s.phase === "bidding") s = must(s, s.turn!, { type: "bid", bid: bids(s.turn!) });
  s = must(s, s.turn!, { type: "chooseTrump", suit: "spades" });
  while (s.phase === "playing") s = must(s, s.turn!, legalActions(s, s.turn!)[0]!);
  return s;
}

describe("a new game", () => {
  it.each([3, 4, 5, 6])("deals 11 cards to each of %i players and sets the rest aside", (players) => {
    const state = newGame(players, { seed: 7 });
    expect(state.hands).toHaveLength(players);
    for (const hand of state.hands) expect(hand).toHaveLength(11);
    expect(state.setAside).toHaveLength(cardsFor(players).cards.length - players * 11);
    expect(ids([...state.hands.flat(), ...state.setAside])).toEqual(ids(cardsFor(players).cards));
  });

  it("refuses fewer than 3 or more than 6 players", () => {
    expect(() => newGame(2)).toThrow();
    expect(() => newGame(7)).toThrow();
  });

  it("picks the first dealer at random", () => {
    const dealers = new Set(Array.from({ length: 60 }, (_, seed) => newGame(4, { seed }).dealer));
    expect([...dealers].sort()).toEqual([0, 1, 2, 3]);
  });

  it("deals the same game again from the same seed", () => {
    expect(newGame(5, { seed: 42 })).toEqual(newGame(5, { seed: 42 }));
    expect(newGame(5, { seed: 42 }).hands).not.toEqual(newGame(5, { seed: 43 }).hands);
  });

  it("deals differently each game without a seed", () => {
    expect(newGame(3).hands).not.toEqual(newGame(3).hands);
  });
});

describe("bidding", () => {
  const state = newGame(4, { seed: 3 });
  const d = state.dealer;
  const seat = (offset: number) => (d + offset) % 4;

  it("starts with the player to the dealer's left, and the dealer bids last", () => {
    expect(state.phase).toBe("bidding");
    expect(state.turn).toBe(seat(1));
    let s = state;
    const order: number[] = [];
    while (s.phase === "bidding") {
      order.push(s.turn!);
      s = must(s, s.turn!, { type: "bid", bid: 2 });
    }
    expect(order).toEqual([seat(1), seat(2), seat(3), seat(0)]);
  });

  it("allows bids from 0 to 11, and nothing else", () => {
    expect(legalActions(state, seat(1))).toHaveLength(12);
    for (const bid of [-1, 12, 2.5, NaN]) {
      expect(apply(state, seat(1), { type: "bid", bid })).toEqual({
        ok: false,
        error: "A bid must be a whole number from 0 to 11",
      });
    }
  });

  it("puts no limit on the dealer's bid", () => {
    let s = state;
    for (const offset of [1, 2, 3]) s = must(s, seat(offset), { type: "bid", bid: 3 });
    expect(legalActions(s, seat(0))).toHaveLength(12);
  });

  it("refuses a bid out of turn", () => {
    expect(apply(state, seat(2), { type: "bid", bid: 1 })).toEqual({ ok: false, error: "It isn't your turn" });
    expect(legalActions(state, seat(2))).toEqual([]);
  });

  it("is won by the highest bid, which then names trump", () => {
    let s = state;
    for (const [offset, bid] of [[1, 2], [2, 5], [3, 1], [0, 4]]) s = must(s, seat(offset!), { type: "bid", bid: bid! });
    expect(s.phase).toBe("trump");
    expect(s.bidWinner).toBe(seat(2));
    expect(s.turn).toBe(seat(2));
  });

  it("goes to whoever bid it first when the highest bids are equal", () => {
    let s = state;
    for (const [offset, bid] of [[1, 3], [2, 4], [3, 4], [0, 4]]) s = must(s, seat(offset!), { type: "bid", bid: bid! });
    expect(s.bidWinner).toBe(seat(2));
  });

  it("can't be skipped: playing a card or choosing trump isn't allowed yet", () => {
    expect(apply(state, seat(1), { type: "chooseTrump", suit: "hearts" }).ok).toBe(false);
    expect(apply(state, seat(1), { type: "play", card: cardId(state.hands[seat(1)]![0]!) }).ok).toBe(false);
  });
});

describe("trump", () => {
  function biddingWonBy(winner: number): GameState {
    let s = newGame(5, { seed: 11 });
    while (s.phase === "bidding") s = must(s, s.turn!, { type: "bid", bid: s.turn === winner ? 6 : 1 });
    return s;
  }

  it("must be one of the four suits; there is no 'no trump'", () => {
    const s = biddingWonBy(2);
    expect(legalActions(s, 2).map((a) => (a.type === "chooseTrump" ? a.suit : null))).toEqual([
      "spades",
      "hearts",
      "diamonds",
      "clubs",
    ]);
    expect(apply(s, 2, { type: "chooseTrump", suit: "none" as never })).toEqual({ ok: false, error: "That isn't a suit" });
  });

  it("is named only by the highest bidder", () => {
    expect(apply(biddingWonBy(2), 3, { type: "chooseTrump", suit: "hearts" }).ok).toBe(false);
  });

  it.each([
    [2, 1],
    [0, 4],
  ])("when seat %i won the bidding, seat %i (to its right) leads the first trick", (winner, leader) => {
    const s = must(biddingWonBy(winner), winner, { type: "chooseTrump", suit: "clubs" });
    expect(s.trump).toBe("clubs");
    expect(s.phase).toBe("playing");
    expect(s.currentTrick).toEqual({ leader, plays: [], winner: null });
    expect(s.turn).toBe(leader);
  });
});

describe("playing a card", () => {
  const hands = [
    [card("10", "hearts"), card("J", "spades")],
    [card("5", "hearts"), card("A", "spades")],
    [card("9", "clubs"), card("K", "diamonds")],
  ];
  const start = playingState(hands, "clubs", 0);

  it("goes to the left after each card", () => {
    const s = must(start, 0, { type: "play", card: "10-hearts-1" });
    expect(s.turn).toBe(1);
    expect(s.hands[0]).toEqual([card("J", "spades")]);
  });

  it("must follow the suit led", () => {
    const s = must(start, 0, { type: "play", card: "10-hearts-1" });
    expect(legalActions(s, 1)).toEqual([{ type: "play", card: "5-hearts-1" }]);
    expect(apply(s, 1, { type: "play", card: "A-spades-1" })).toEqual({ ok: false, error: "You must follow the suit led" });
    // Following suit doesn't have to beat the cards already played.
    expect(apply(s, 1, { type: "play", card: "5-hearts-1" }).ok).toBe(true);
  });

  it("allows any card without the suit led, and doesn't require a trump", () => {
    let s = must(start, 0, { type: "play", card: "10-hearts-1" });
    s = must(s, 1, { type: "play", card: "5-hearts-1" });
    expect(legalActions(s, 2)).toHaveLength(2);
    expect(apply(s, 2, { type: "play", card: "K-diamonds-1" }).ok).toBe(true);
  });

  it("allows any card when leading", () => {
    expect(legalActions(start, 0)).toHaveLength(2);
  });

  it("refuses a card not in the hand, and moves out of turn", () => {
    expect(apply(start, 0, { type: "play", card: "J-hearts-1" })).toEqual({ ok: false, error: "You don't have that card" });
    expect(apply(start, 1, { type: "play", card: "5-hearts-1" })).toEqual({ ok: false, error: "It isn't your turn" });
  });

  it("gives the trick to its winner, who leads the next one", () => {
    let s = must(start, 0, { type: "play", card: "10-hearts-1" });
    s = must(s, 1, { type: "play", card: "5-hearts-1" });
    s = must(s, 2, { type: "play", card: "9-clubs-1" }); // a trump
    expect(s.tricks).toHaveLength(1);
    expect(s.tricks[0]!.winner).toBe(2);
    expect(s.tricksWon).toEqual([0, 0, 1]);
    expect(s.currentTrick).toEqual({ leader: 2, plays: [], winner: null });
    expect(s.turn).toBe(2);
  });

  it("doesn't change the state it was given", () => {
    const before = structuredClone(start);
    must(start, 0, { type: "play", card: "10-hearts-1" });
    expect(start).toEqual(before);
  });
});

describe("who wins a trick", () => {
  const plays = (...cards: ReturnType<typeof card>[]): Play[] => cards.map((c, seat) => ({ seat, card: c }));

  it("is the highest card of the suit led when there is no trump in it", () => {
    expect(trickWinner(plays(card("10", "hearts"), card("Q", "hearts"), card("J", "spades")), "clubs")).toBe(1);
  });

  it("is the Jack over the Ace", () => {
    expect(trickWinner(plays(card("A", "hearts"), card("J", "hearts"), card("K", "hearts")), "clubs")).toBe(1);
  });

  it("is any trump over the suit led", () => {
    expect(trickWinner(plays(card("J", "hearts"), card("5", "clubs"), card("A", "hearts")), "clubs")).toBe(1);
  });

  it("is the highest trump when there are several", () => {
    expect(trickWinner(plays(card("J", "hearts"), card("5", "clubs"), card("9", "clubs")), "clubs")).toBe(2);
  });

  it("is the first of two identical cards", () => {
    const trick = plays(card("9", "hearts"), card("J", "hearts", 2), card("J", "hearts", 1), card("5", "clubs"));
    expect(trickWinner(trick, "spades")).toBe(1);
  });

  it("is the leader when trump is led and no one beats it", () => {
    expect(trickWinner(plays(card("5", "clubs"), card("J", "hearts")), "clubs")).toBe(0);
  });
});

describe("scoring", () => {
  it.each([
    [3, 4, 4],
    [3, 3, 4],
    [3, 2, -3],
    [1, 0, -1],
    [11, 11, 12],
    [0, 0, 1],
    [0, 1, 0],
    [0, 5, 0],
  ])("bid %i, took %i: %i points", (bid, tricks, points) => {
    expect(handPoints(bid, tricks)).toBe(points);
  });

  it("happens after the 11th trick, and the hand is over", () => {
    const s = playHand(newGame(3, { seed: 5 }), () => 3);
    expect(s.tricks).toHaveLength(11);
    expect(s.tricksWon.reduce((a, b) => a + b)).toBe(11);
    expect(s.lastHand).toEqual(
      [0, 1, 2].map((seat) => ({ seat, bid: 3, tricks: s.tricksWon[seat], points: handPoints(3, s.tricksWon[seat]!) })),
    );
    expect(s.scores).toEqual(s.lastHand!.map((r) => r.points));
    expect(["handOver", "gameOver"]).toContain(s.phase);
    expect(s.turn).toBeNull();
  });
});

describe("the next hand", () => {
  const over = playHand(newGame(4, { seed: 8 }), () => 1);

  it("is dealt by the player to the left, and bidding starts to their left", () => {
    expect(over.phase).toBe("handOver");
    const s = startNextHand(over);
    expect(s.handNumber).toBe(2);
    expect(s.dealer).toBe((over.dealer + 1) % 4);
    expect(s.turn).toBe((over.dealer + 2) % 4);
    expect(s.phase).toBe("bidding");
    expect(s.bids).toEqual([]);
    expect(s.tricksWon).toEqual([0, 0, 0, 0]);
    expect(s.scores).toEqual(over.scores);
    for (const hand of s.hands) expect(hand).toHaveLength(11);
  });

  it("is dealt from a new shuffle", () => {
    expect(startNextHand(over).hands).not.toEqual(newGame(4, { seed: 8 }).hands);
  });

  it("can't start before the hand is over, and no moves are taken between hands", () => {
    expect(() => startNextHand(newGame(4, { seed: 8 }))).toThrow();
    expect(apply(over, 0, { type: "bid", bid: 1 })).toEqual({ ok: false, error: "The hand is over" });
  });
});

describe("the end of the game", () => {
  const bids = (...pairs: [seat: number, bid: number][]) => pairs.map(([seat, bid]) => ({ seat, bid }));

  it("goes on while no one has 15", () => {
    expect(gameWinner([14, 3, -2], bids([0, 3], [1, 2], [2, 1]))).toBeNull();
  });

  it("is won by a player who reaches 15 or more", () => {
    expect(gameWinner([15, 3, -2], bids([1, 2], [2, 1], [0, 3]))).toBe(0);
    expect(gameWinner([1, 19, 4], bids([1, 2], [2, 1], [0, 3]))).toBe(1);
  });

  it("goes to the highest score when several reach 15", () => {
    expect(gameWinner([16, 18, 15], bids([0, 6], [1, 1], [2, 5]))).toBe(1);
  });

  it("goes to the higher bid that hand when their scores are tied", () => {
    expect(gameWinner([16, 16, 2], bids([0, 2], [1, 4], [2, 6]))).toBe(1);
  });

  it("goes to whoever made that bid first when their scores and bids are tied", () => {
    expect(gameWinner([16, 16, 16], bids([2, 3], [0, 3], [1, 3]))).toBe(2);
    expect(gameWinner([16, 16, 16], bids([1, 3], [2, 3], [0, 3]))).toBe(1);
  });

  it("refuses any more moves", () => {
    // Everyone at 14 bids 1; whoever takes a trick scores 2 and passes 15.
    const s = playHand({ ...newGame(3, { seed: 2 }), scores: [14, 14, 14] }, () => 1);
    expect(s.phase).toBe("gameOver");
    expect(s.winner).not.toBeNull();
    expect(apply(s, 0, { type: "bid", bid: 1 })).toEqual({ ok: false, error: "The game is over" });
    expect(() => startNextHand(s)).toThrow();
  });
});
