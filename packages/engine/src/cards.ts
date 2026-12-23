// The cards of Weirdy: suits, ranks, and which cards are used for each number of players.

export const SUITS = ["spades", "hearts", "diamonds", "clubs"] as const;
export type Suit = (typeof SUITS)[number];

/** Every rank used in Weirdy, highest first. The Jack is the highest card of each suit. */
export const RANKS = ["J", "A", "K", "Q", "10", "9", "8", "7", "6", "5"] as const;
export type Rank = (typeof RANKS)[number];

/**
 * A card. `copy` tells apart the two identical cards that exist when two decks are used
 * (4 to 6 players); with one deck it is always 1.
 */
export interface Card {
  suit: Suit;
  rank: Rank;
  copy: 1 | 2;
}

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 6;
export const HAND_SIZE = 11;
export const MAX_BID = HAND_SIZE;

/** A card's id, unique within a game, for example "10-hearts-2". */
export function cardId(card: Card): string {
  return `${card.rank}-${card.suit}-${card.copy}`;
}

export function parseCardId(id: string): Card | null {
  const [rank, suit, copy] = id.split("-");
  if (!(RANKS as readonly string[]).includes(rank ?? "")) return null;
  if (!(SUITS as readonly string[]).includes(suit ?? "")) return null;
  if (copy !== "1" && copy !== "2") return null;
  return { rank: rank as Rank, suit: suit as Suit, copy: copy === "1" ? 1 : 2 };
}

/** Higher is stronger: the Jack is 10, the 5 is 1. */
export function rankStrength(rank: Rank): number {
  return RANKS.length - RANKS.indexOf(rank);
}

export function isValidPlayerCount(players: number): boolean {
  return Number.isInteger(players) && players >= MIN_PLAYERS && players <= MAX_PLAYERS;
}

export interface CardSet {
  /** One standard deck for every 3 players, rounded up. */
  decks: number;
  /** The ranks kept, highest first: just enough to deal 11 cards to each player. */
  ranks: Rank[];
  cards: Card[];
}

/** The cards used for a game with this many players (see the table in RULES.md). */
export function cardsFor(players: number): CardSet {
  if (!isValidPlayerCount(players)) throw new RangeError(`Weirdy is for ${MIN_PLAYERS} to ${MAX_PLAYERS} players`);
  const decks = Math.ceil(players / 3);
  const rankCount = Math.ceil((players * HAND_SIZE) / (SUITS.length * decks));
  const ranks = RANKS.slice(0, rankCount);
  const cards: Card[] = [];
  for (let copy = 1; copy <= decks; copy++) {
    for (const suit of SUITS) {
      for (const rank of ranks) cards.push({ suit, rank, copy: copy as 1 | 2 });
    }
  }
  return { decks, ranks, cards };
}

/** Sorts a hand for showing: by suit, then highest rank first. */
export function sortHand(cards: readonly Card[]): Card[] {
  return [...cards].sort(
    (a, b) =>
      SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit) ||
      rankStrength(b.rank) - rankStrength(a.rank) ||
      a.copy - b.copy,
  );
}
