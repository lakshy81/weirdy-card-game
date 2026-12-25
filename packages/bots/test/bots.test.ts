import { describe, expect, it } from "vitest";
import {
  type Card,
  type GameState,
  apply,
  cardId,
  cardsFor,
  handPoints,
  newGame,
  startNextHand,
  view,
} from "@weirdy/engine";
import { type Level, chooseAction, estimateTricks } from "../src";

const c = (rank: Card["rank"], suit: Card["suit"]): Card => ({ rank, suit, copy: 1 });

describe("computer players' bids", () => {
  it("bid low with a weak hand", () => {
    const weak = [c("5", "hearts"), c("6", "hearts"), c("7", "spades"), c("5", "spades"), c("6", "clubs"), c("8", "diamonds")];
    expect(estimateTricks(weak, 3)).toBeLessThanOrEqual(1);
  });

  it("bid high with Jacks and a long strong suit", () => {
    const strong = [
      c("J", "hearts"), c("A", "hearts"), c("K", "hearts"), c("Q", "hearts"), c("10", "hearts"),
      c("J", "spades"), c("J", "clubs"), c("J", "diamonds"), c("A", "spades"), c("9", "hearts"), c("8", "hearts"),
    ];
    expect(estimateTricks(strong, 3)).toBeGreaterThanOrEqual(6);
    // The same hand is worth less against more players.
    expect(estimateTricks(strong, 6)).toBeLessThan(estimateTricks(strong, 3));
  });
});

describe("computer players' play", () => {
  it("choose trump in the suit where they are strongest", () => {
    let s = newGame(3, { seed: 4 });
    while (s.phase === "bidding") {
      const r = apply(s, s.turn!, { type: "bid", bid: s.turn === 0 ? 5 : 1 });
      if (!r.ok) throw new Error(r.error);
      s = r.state;
    }
    s = { ...s, hands: [[c("5", "spades"), c("J", "diamonds"), c("A", "diamonds"), c("9", "diamonds")], ...s.hands.slice(1)] };
    expect(chooseAction(view(s, 0))).toEqual({ type: "chooseTrump", suit: "diamonds" });
  });
});

/**
 * Plays a whole game between computer players, checking after every hand that all the cards
 * were dealt once, all 11 tricks were played and the scores add up.
 */
function simulate(players: number, seed: number, levels: Level[] = []): GameState {
  let s = newGame(players, { seed });
  const expectedCards = cardsFor(players).cards.map(cardId).sort();
  const totals = Array(players).fill(0);
  for (let hands = 0; ; hands++) {
    if (hands > 300) throw new Error(`Game ${seed} with ${players} players didn't end`);
    expect([...s.hands.flat(), ...s.setAside].map(cardId).sort()).toEqual(expectedCards);

    while (s.phase === "bidding" || s.phase === "trump" || s.phase === "playing") {
      const seat = s.turn!;
      const v = view(s, seat);
      const action = chooseAction(v, levels[seat]);
      expect(v.legalActions).toContainEqual(action);
      const result = apply(s, seat, action);
      if (!result.ok) throw new Error(result.error);
      s = result.state;
    }

    expect(s.tricks).toHaveLength(11);
    expect(s.tricksWon.reduce((a, b) => a + b)).toBe(11);
    for (const r of s.lastHand!) {
      expect(r.points).toBe(handPoints(r.bid, r.tricks));
      totals[r.seat] += r.points;
    }
    expect(s.scores).toEqual(totals);
    if (s.phase === "gameOver") return s;
    s = startNextHand(s);
  }
}

describe("simulated games between computer players", () => {
  it.each([3, 4, 5, 6])("finish correctly with %i players, Strong and Standard together (200 games)", (players) => {
    for (let seed = 1; seed <= 200; seed++) {
      // Every seat Strong in half the games; one Strong seat, moving round, in the others.
      const levels = Array.from({ length: players }, (_, seat): Level =>
        seed % 2 === 0 || seat === seed % players ? "strong" : "standard",
      );
      const end = simulate(players, seed * 104729 + players, levels);
      expect(end.scores[end.winner!]).toBeGreaterThanOrEqual(15);
    }
  }, 60_000);

  it.each([3, 4, 5, 6])("finish correctly with %i players (500 games)", (players) => {
    const handCounts: number[] = [];
    for (let seed = 1; seed <= 500; seed++) {
      const end = simulate(players, seed * 7919 + players);
      const winner = end.winner!;
      expect(end.scores[winner]).toBeGreaterThanOrEqual(15);
      expect(end.scores[winner]).toBe(Math.max(...end.scores));
      handCounts.push(end.handNumber);
    }
    const average = handCounts.reduce((a, b) => a + b) / handCounts.length;
    // A sense check that computer players play sensibly: games take a reasonable number of hands.
    expect(average).toBeGreaterThan(2);
    expect(average).toBeLessThan(40);
  }, 60_000);
});

describe("the Standard computer player's habits", () => {
  it("keeps its high cards once its bid is made, playing its lowest card", () => {
    let s = newGame(3, { seed: 11 });
    s = { ...s, dealer: 0, turn: 1 };
    for (const bid of [2, 4, 0]) {
      const r = apply(s, s.turn!, { type: "bid", bid });
      if (!r.ok) throw new Error(r.error);
      s = r.state;
    }
    const r = apply(s, s.turn!, { type: "chooseTrump", suit: "hearts" });
    if (!r.ok) throw new Error(r.error);
    // Seat 1 bid 2 and has made it; the Jack of spades was led.
    const state: GameState = {
      ...r.state,
      hands: r.state.hands.map((h, i) => (i === 1 ? [c("A", "spades"), c("K", "spades"), c("6", "spades")] : h)),
      turn: 1,
      tricksWon: [0, 2, 0],
      currentTrick: { leader: 0, plays: [{ seat: 0, card: c("J", "spades") }], winner: null },
    };
    expect(chooseAction(view(state, 1))).toEqual({ type: "play", card: cardId(c("6", "spades")) });
  });
});
