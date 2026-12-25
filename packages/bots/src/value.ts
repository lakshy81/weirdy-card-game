// How much a hand is worth, shared by every level of computer player.

import { type Card, type Suit, SUITS, rankStrength } from "@weirdy/engine";

/** How likely a card is to take a trick, if `trump` were trump (null: counting none of its cards as trumps). */
export function trickChance(card: Card, trump: Suit | null): number {
  const strength = rankStrength(card.rank); // J = 10, A = 9, K = 8, Q = 7 ...
  if (card.suit === trump) return strength >= 8 ? 0.4 + (strength - 7) * 0.2 : 0.35;
  if (strength === 10) return 0.8;
  if (strength === 9) return 0.4;
  if (strength === 8) return 0.15;
  return 0;
}

export function handValue(hand: readonly Card[], trump: Suit): number {
  return hand.reduce((sum, card) => sum + trickChance(card, trump), 0);
}

export function bestTrump(hand: readonly Card[]): Suit {
  return SUITS.reduce((best, suit) => (handValue(hand, suit) > handValue(hand, best) ? suit : best));
}
