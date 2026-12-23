// Computer players. A computer player is given only its own view of the game, never the full
// state, so it can't see other players' cards. It returns one of the view's legal actions.
//
// This first one uses simple rules of thumb, described in COMPUTER-PLAYERS.md. Keep that file
// in step when changing how they play.

import {
  type Action,
  type Card,
  type PlayerView,
  type Suit,
  SUITS,
  cardId,
  rankStrength,
  trickWinner,
} from "@weirdy/engine";

export function chooseAction(view: PlayerView): Action {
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

/** How likely a card is to take a trick, if `trump` were trump. */
function trickChance(card: Card, trump: Suit): number {
  const strength = rankStrength(card.rank); // J = 10, A = 9, K = 8, Q = 7 ...
  if (card.suit === trump) return strength >= 8 ? 0.4 + (strength - 7) * 0.2 : 0.35;
  if (strength === 10) return 0.8;
  if (strength === 9) return 0.4;
  if (strength === 8) return 0.15;
  return 0;
}

function handValue(hand: readonly Card[], trump: Suit): number {
  return hand.reduce((sum, card) => sum + trickChance(card, trump), 0);
}

function bestTrump(hand: readonly Card[]): Suit {
  return SUITS.reduce((best, suit) => (handValue(hand, suit) > handValue(hand, best) ? suit : best));
}

/**
 * How much the card values above are worth with this many players. With more players a card is
 * more likely to be beaten, and with two decks (4 to 6 players) every card has a twin. Measured
 * from simulated games between computer players.
 */
const PLAYER_SCALE: Record<number, number> = { 3: 1.1, 4: 0.7, 5: 0.6, 6: 0.55 };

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
    // Leading: lead strength when tricks are needed, otherwise the weakest card.
    return wantsTricks ? highest(legal) : lowest(legal);
  }

  const wins = (card: Card) => trickWinner([...plays, { seat: view.seat, card }], trump) === view.seat;
  const winners = legal.filter(wins);
  const losers = legal.filter((card) => !wins(card));
  if (wantsTricks) {
    // Win as cheaply as possible, or throw away the weakest card.
    return winners.length > 0 ? lowest(winners) : lowest(legal);
  }
  // Bid made (or bid 0): stay under the winning card, getting rid of the highest card that loses.
  return losers.length > 0 ? highest(losers) : highest(winners);
}
