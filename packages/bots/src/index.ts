// Computer players. A computer player is given only its own view of the game, never the full
// state, so it can't see other players' cards. It returns one of the view's legal actions.
//
// There are two levels, described in COMPUTER-PLAYERS.md: Standard (simple rules of thumb, in this
// file) and Strong (strong.ts). Keep that file in step when changing how they play.

import { type Action, type Card, type PlayerView, cardId, rankStrength, trickWinner } from "@weirdy/engine";
import { chooseStrongAction } from "./strong";
import { bestTrump, handValue } from "./value";

export { strongBid } from "./strong";

/** How well a computer player plays. */
export const LEVELS = ["standard", "strong"] as const;
export type Level = (typeof LEVELS)[number];

export function chooseAction(view: PlayerView, level: Level = "standard"): Action {
  if (level === "strong") return chooseStrongAction(view);
  const legal = view.legalActions;
  const first = legal[0];
  if (!first) throw new Error("This seat has no move to make");
  switch (first.type) {
    case "bid":
      return { type: "bid", bid: estimateTricks(view.hand, view.playerCount) };
    case "chooseTrump":
      return { type: "chooseTrump", suit: bestTrump(view.hand) };
    case "play":
      return { type: "play", card: cardId(chooseCard(view)) };
  }
}

/**
 * How much the card values are worth with this many players. With more players a card is
 * more likely to be beaten, and with two decks (4 to 6 players) every card has a twin. Measured
 * from simulated games between computer players.
 */
const PLAYER_SCALE: Record<number, number> = { 3: 1.1, 4: 0.65, 5: 0.6, 6: 0.55 };

/** About how many tricks this hand would take with its best suit as trump. */
export function estimateTricks(hand: readonly Card[], players: number): number {
  const value = handValue(hand, bestTrump(hand)) * (PLAYER_SCALE[players] ?? 1);
  return Math.max(0, Math.min(hand.length, Math.round(value)));
}

function chooseCard(view: PlayerView): Card {
  const legal = view.legalActions.flatMap((action) =>
    action.type === "play" ? view.hand.filter((card) => cardId(card) === action.card) : [],
  );
  const trump = view.trump;
  // Trumps count above every other card; within a group, by rank.
  const value = (card: Card) => rankStrength(card.rank) + (card.suit === trump ? 20 : 0);
  const lowest = (cards: Card[]) => cards.reduce((a, b) => (value(b) < value(a) ? b : a));
  const highest = (cards: Card[]) => cards.reduce((a, b) => (value(b) > value(a) ? b : a));

  const myBid = view.bids.find((b) => b.seat === view.seat)?.bid ?? 0;
  const wantsTricks = myBid - (view.tricksWon[view.seat] ?? 0) > 0;
  const plays = view.currentTrick?.plays ?? [];

  if (plays.length === 0) {
    // Leading: when tricks are needed, its highest card outside trump (trumps are kept for taking
    // tricks later); otherwise its weakest card.
    const side = legal.filter((card) => card.suit !== trump);
    return wantsTricks ? highest(side.length > 0 ? side : legal) : lowest(legal);
  }

  const wins = (card: Card) => trickWinner([...plays, { seat: view.seat, card }], trump) === view.seat;
  const winners = legal.filter(wins);
  const losers = legal.filter((card) => !wins(card));
  if (wantsTricks) {
    // Win as cheaply as possible, or throw away the weakest card.
    return winners.length > 0 ? lowest(winners) : lowest(legal);
  }
  // It bid 0: stay under the winning card, getting rid of the highest card that loses, which might
  // otherwise win a trick later.
  if (myBid === 0) return losers.length > 0 ? highest(losers) : highest(winners);
  // Bid made: extra tricks earn nothing but cost nothing either, so keep the high cards and play
  // the lowest.
  return lowest(legal);
}
