import { type Action, type Card, type GameState, type Rank, type Suit, apply, newGame, sortHand } from "../src";

/** A card, for example card("J", "spades") or card("10", "hearts", 2). */
export function card(rank: Rank, suit: Suit, copy: 1 | 2 = 1): Card {
  return { rank, suit, copy };
}

/** Makes a move that must be allowed, and returns the new state. */
export function must(state: GameState, seat: number, action: Action): GameState {
  const result = apply(state, seat, action);
  if (!result.ok) throw new Error(`Seat ${seat} ${JSON.stringify(action)}: ${result.error}`);
  return result.state;
}

/**
 * A game at the start of a trick, with the given cards in each hand (seat 0 first), a trump
 * suit and a leader, for testing play without depending on a shuffle.
 */
export function playingState(hands: Card[][], trump: Suit, leader: number, bids?: number[]): GameState {
  const base = newGame(hands.length, { seed: 1 });
  return {
    ...base,
    hands: hands.map(sortHand),
    bids: (bids ?? hands.map(() => 1)).map((bid, seat) => ({ seat, bid })),
    bidWinner: 0,
    trump,
    phase: "playing",
    currentTrick: { leader, plays: [], winner: null },
    turn: leader,
  };
}
