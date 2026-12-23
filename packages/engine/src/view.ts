// What one seat may see of a game. Other players' cards and the cards set aside are never in it,
// so they are never in anything a player's device receives.

import type { Card, Suit } from "./cards";
import { type Action, type Bid, type GameState, type HandResult, type Phase, type Trick, legalActions } from "./game";

export interface PlayerView {
  seat: number;
  playerCount: number;
  phase: Phase;
  turn: number | null;
  handNumber: number;
  dealer: number;
  /** This seat's own cards. */
  hand: Card[];
  /** How many cards each seat holds. */
  handSizes: number[];
  bids: Bid[];
  bidWinner: number | null;
  trump: Suit | null;
  /** The completed tricks of this hand, which everyone saw played. */
  tricks: Trick[];
  currentTrick: Trick | null;
  tricksWon: number[];
  scores: number[];
  lastHand: HandResult[] | null;
  winner: number | null;
  /** What this seat may do now. */
  legalActions: Action[];
}

export function view(state: GameState, seat: number): PlayerView {
  if (!Number.isInteger(seat) || seat < 0 || seat >= state.playerCount) throw new RangeError("No such seat");
  return structuredClone({
    seat,
    playerCount: state.playerCount,
    phase: state.phase,
    turn: state.turn,
    handNumber: state.handNumber,
    dealer: state.dealer,
    hand: state.hands[seat] ?? [],
    handSizes: state.hands.map((hand) => hand.length),
    bids: state.bids,
    bidWinner: state.bidWinner,
    trump: state.trump,
    tricks: state.tricks,
    currentTrick: state.currentTrick,
    tricksWon: state.tricksWon,
    scores: state.scores,
    lastHand: state.lastHand,
    winner: state.winner,
    legalActions: legalActions(state, seat),
  });
}
