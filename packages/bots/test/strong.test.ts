import { describe, expect, it } from "vitest";
import { type Card, type GameState, type Suit, apply, cardId, newGame, view } from "@weirdy/engine";
import { chooseAction, strongBid } from "../src";

const c = (rank: Card["rank"], suit: Card["suit"], copy: 1 | 2 = 1): Card => ({ rank, suit, copy });
const card = (action: ReturnType<typeof chooseAction>) => (action.type === "play" ? action.card : null);

/**
 * A 3-player game ready for play: `bids` by seat (seat 0 is the dealer, so seat 1 bids first),
 * with seat `bidder`'s bid highest and `trump` named.
 */
function playing(bids: number[], trump: Suit): GameState {
  let s = newGame(3, { seed: 11 });
  s = { ...s, dealer: 0, turn: 1 };
  while (s.phase === "bidding") {
    const r = apply(s, s.turn!, { type: "bid", bid: bids[s.turn!]! });
    if (!r.ok) throw new Error(r.error);
    s = r.state;
  }
  const r = apply(s, s.turn!, { type: "chooseTrump", suit: trump });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Gives `seat` these cards and makes it its turn, with these cards already in the trick. */
function turnOf(s: GameState, seat: number, hand: Card[], trick: { seat: number; card: Card }[] = [], won?: number[]): GameState {
  const hands = s.hands.map((h, i) => (i === seat ? hand : h));
  const leader = trick[0]?.seat ?? seat;
  return {
    ...s,
    hands,
    turn: seat,
    currentTrick: { leader, plays: trick, winner: null },
    tricksWon: won ?? s.tricksWon,
  };
}

describe("the Strong computer player", () => {
  it("leads a Jack outside trump rather than a trump, when it didn't name trump (and so does Standard)", () => {
    // Seat 2 named hearts; seat 1 leads first and bid 2.
    const s = playing([0, 2, 4], "hearts");
    const hand = [c("J", "hearts"), c("A", "hearts"), c("J", "spades"), c("7", "spades"), c("6", "clubs")];
    expect(card(chooseAction(view(turnOf(s, 1, hand), 1), "strong"))).toBe(cardId(c("J", "spades")));
    // So does the Standard player: its highest card outside trump.
    expect(card(chooseAction(view(turnOf(s, 1, hand), 1), "standard"))).toBe(cardId(c("J", "spades")));
  });

  it("trumps with its lowest trump early in a hand", () => {
    // Hearts are trump. Seat 0 led a spade; seat 1 has none, needs tricks, and seat 2 is still to
    // play. Early in the hand, seat 2 is unlikely to have run out of spades too.
    const s = playing([0, 2, 4], "hearts");
    const hand = [c("J", "hearts"), c("A", "hearts"), c("6", "hearts"), c("9", "clubs"), c("8", "diamonds")];
    const state = turnOf(s, 1, hand, [{ seat: 0, card: c("K", "spades") }]);
    expect(card(chooseAction(view(state, 1), "strong"))).toBe(cardId(c("6", "hearts")));
  });

  it("keeps its high cards when it can't beat the trick", () => {
    // Seat 1 bid 2 and has made it; spades were led with the Jack. It plays its lowest spade.
    const s = playing([0, 2, 4], "hearts");
    const hand = [c("A", "spades"), c("K", "spades"), c("6", "spades"), c("9", "clubs")];
    const state = turnOf(s, 1, hand, [{ seat: 0, card: c("J", "spades") }], [0, 2, 0]);
    expect(card(chooseAction(view(state, 1), "strong"))).toBe(cardId(c("6", "spades")));
  });

  it("takes a trick from a player who still needs tricks, once its own bid is made", () => {
    // Seat 2 bid 4 and has 1; seat 1 has made its bid of 2 and can win with the Ace.
    const s = playing([0, 2, 4], "hearts");
    const hand = [c("A", "spades"), c("6", "spades"), c("9", "clubs")];
    const state = turnOf(s, 1, hand, [{ seat: 2, card: c("K", "spades") }], [0, 2, 1]);
    // Seat 0 plays after it; make sure the Jack of spades is out of the game already.
    const played = { ...state, tricks: [{ leader: 0, plays: [{ seat: 0, card: c("J", "spades") }, { seat: 1, card: c("5", "clubs") }, { seat: 2, card: c("5", "spades") }], winner: 0 }] };
    expect(card(chooseAction(view(played, 1), "strong"))).toBe(cardId(c("A", "spades")));
  });

  it("leaves a trick to a player who bid 0, which breaks their bid", () => {
    // Seat 0 bid 0 and is winning the trick; seat 1 has made its bid and plays under it.
    const s = playing([0, 2, 4], "hearts");
    const hand = [c("A", "spades"), c("6", "spades"), c("9", "clubs")];
    const state = turnOf(s, 1, hand, [{ seat: 0, card: c("K", "spades") }], [0, 2, 1]);
    expect(card(chooseAction(view(state, 1), "strong"))).toBe(cardId(c("6", "spades")));
  });

  it("bid 0, throws away its most dangerous card that still loses", () => {
    const s = playing([0, 2, 4], "hearts");
    const hand = [c("K", "spades"), c("Q", "spades"), c("6", "spades"), c("9", "clubs")];
    const state = turnOf(s, 0, hand, [{ seat: 1, card: c("A", "spades") }]);
    expect(card(chooseAction(view(state, 0), "strong"))).toBe(cardId(c("K", "spades")));
  });

  it("bids lower when an earlier, higher bid means someone else will name trump", () => {
    const hand = [
      c("J", "hearts"), c("A", "hearts"), c("K", "hearts"), c("Q", "hearts"), c("10", "hearts"),
      c("9", "hearts"), c("8", "spades"), c("7", "spades"), c("6", "clubs"), c("5", "clubs"), c("5", "diamonds"),
    ];
    let s = newGame(3, { seed: 3 });
    s = { ...s, dealer: 0, turn: 1, hands: [s.hands[0]!, hand, s.hands[2]!] };
    const first = strongBid(view(s, 1));
    expect(first).toBeGreaterThanOrEqual(3);
    // The same hand after someone has bid 8: hearts won't be trump, so it's worth little.
    const after = { ...s, turn: 2, dealer: 1, bids: [{ seat: 0, bid: 8 }], hands: [s.hands[0]!, s.hands[2]!, hand] };
    expect(strongBid(view(after, 2))).toBeLessThan(first);
  });
});

describe("the Strong player's bid when someone else will name trump", () => {
  it("counts only its high cards, none as trumps", () => {
    // Long clubs, but low ones: worth something only if clubs were trump. After a bid of 6,
    // someone else will name trump, so only the Jack and Ace count.
    const hand = [
      c("J", "spades"), c("A", "hearts"), c("10", "clubs"), c("9", "clubs"), c("8", "clubs"),
      c("7", "clubs"), c("6", "clubs"), c("5", "clubs"), c("6", "diamonds"), c("5", "diamonds"), c("7", "hearts"),
    ];
    let s = newGame(3, { seed: 3 });
    s = { ...s, dealer: 1, turn: 2, bids: [{ seat: 0, bid: 6 }], hands: [s.hands[0]!, s.hands[1]!, hand] };
    // (0.8 + 0.4) x 1.25 = 1.5, which rounds to 2.
    expect(strongBid(view(s, 2))).toBe(2);
  });
});
