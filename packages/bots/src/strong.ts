// The Strong computer player, described in COMPUTER-PLAYERS.md. Keep that file in step when
// changing how it plays.
//
// Like every computer player it is given only its own view of the game. From the cards played so
// far it works out which cards are still unseen, which players have run out of a suit, and so how
// likely each card is to hold up against the players still to play.

import {
  type Action,
  type Card,
  type Play,
  type PlayerView,
  type Suit,
  cardId,
  cardsFor,
  rankStrength,
  trickWinner,
} from "@weirdy/engine";
import { bestTrump, handValue, trickChance } from "./value";

/**
 * How much the hand values are worth with this many players, for the Strong player's own play.
 * Measured from simulated games (see `npm run measure -w @weirdy/bots`).
 */
export const STRONG_SCALE: Record<number, number> = { 3: 1.25, 4: 0.8, 5: 0.72, 6: 0.7 };

/** Settings measured from simulated games. */
export const TUNING = {
  /** How far a bid may stretch above the hand's value, to win the bidding and name trump. */
  stretch: 0.6,
  /** A card this likely to win the trick is a sure winner. */
  sure: 0.9,
  /** A card this likely to win is worth playing to take a trick. */
  likely: 0.5,
  /** Leading, a card this likely to win is led to take a trick. */
  leadWinner: 0.5,
  /** With no likely winner, a card this likely to win is still tried. */
  gamble: 0.3,
  /** 1: once its score for the hand is settled, it spoils other players' bids; 0: it doesn't. */
  spoil: 1,
  /** 1: it leads its likely-winning Jacks outside trump before anything else; 0: drawing trumps comes first. */
  jacksFirst: 1,
};

export function chooseStrongAction(view: PlayerView): Action {
  const first = view.legalActions[0];
  if (!first) throw new Error("This seat has no move to make");
  switch (first.type) {
    case "bid":
      return { type: "bid", bid: strongBid(view) };
    case "chooseTrump":
      return { type: "chooseTrump", suit: bestTrump(view.hand) };
    case "play":
      return { type: "play", card: cardId(new Knowledge(view).chooseCard()) };
  }
}

/**
 * The bid. With its best suit as trump the hand is worth more, but only if this player wins the
 * bidding: an earlier bid that's higher (or equal, since the first of equal bids wins) means
 * someone else will name trump, so the hand is valued with none of its cards as trumps. When the
 * hand is nearly worth one more than the highest bid so far, it stretches to win the bidding.
 */
export function strongBid(view: PlayerView): number {
  const scale = STRONG_SCALE[view.playerCount] ?? 1;
  const best = bestTrump(view.hand);
  const own = handValue(view.hand, best) * scale;
  // Someone else's trump is usually their own strong suit, where this hand is likely to be weak,
  // so none of its cards are counted as trumps: only its Jacks, Aces and Kings.
  const otherTrump = view.hand.reduce((sum, card) => sum + trickChance(card, null), 0) * scale;
  const highest = Math.max(-1, ...view.bids.map((b) => b.bid));
  const clamp = (bid: number) => Math.max(0, Math.min(view.hand.length, bid));

  const ownBid = Math.round(own);
  if (ownBid > highest) return clamp(ownBid);
  if (own + TUNING.stretch >= highest + 1) return clamp(highest + 1);
  return clamp(Math.round(otherTrump));
}

/** What this player is trying to do with the rest of the hand. */
type Aim =
  /** It still needs tricks to make its bid. */
  | "take"
  /** It bid 0 and has taken none: any trick costs its point. */
  | "avoid"
  /** Its score for the hand is settled (bid made, or a bid of 0 already broken): extra tricks
   *  cost nothing, so it spoils other players' bids. */
  | "spoil";

class Knowledge {
  private readonly view: PlayerView;
  private readonly trump: Suit | null;
  private readonly plays: Play[];
  private readonly legal: Card[];
  /** Cards not in this hand and not yet played: in other hands, or set aside. */
  private readonly unseen: Card[];
  /** Suits each seat is known to have run out of (it didn't follow when the suit was led). */
  private readonly voids: Set<Suit>[];

  constructor(view: PlayerView) {
    this.view = view;
    this.trump = view.trump;
    this.plays = view.currentTrick?.plays ?? [];
    this.legal = view.legalActions.flatMap((action) =>
      action.type === "play" ? view.hand.filter((card) => cardId(card) === action.card) : [],
    );

    const seen = new Set(view.hand.map(cardId));
    this.voids = Array.from({ length: view.playerCount }, () => new Set<Suit>());
    for (const trick of [...view.tricks, ...(view.currentTrick ? [view.currentTrick] : [])]) {
      const led = trick.plays[0]?.card.suit;
      for (const play of trick.plays) {
        seen.add(cardId(play.card));
        if (led && play.card.suit !== led) this.voids[play.seat]?.add(led);
      }
    }
    this.unseen = cardsFor(view.playerCount).cards.filter((card) => !seen.has(cardId(card)));
  }

  private needOf(seat: number): number {
    const bid = this.view.bids.find((b) => b.seat === seat)?.bid ?? 0;
    return bid - (this.view.tricksWon[seat] ?? 0);
  }

  private aimOf(seat: number): Aim {
    const bid = this.view.bids.find((b) => b.seat === seat)?.bid ?? 0;
    const won = this.view.tricksWon[seat] ?? 0;
    if (bid === 0) return won === 0 ? "avoid" : "spoil";
    return won < bid ? "take" : "spoil";
  }

  /** The seats still to play in this trick after this one. */
  private stillToPlay(): number[] {
    const n = this.view.playerCount;
    const count = n - this.plays.length - 1;
    return Array.from({ length: count }, (_, i) => (this.view.seat + 1 + i) % n);
  }

  /** Trumps above everything else, then by rank. */
  private value(card: Card): number {
    return rankStrength(card.rank) + (card.suit === this.trump ? 20 : 0);
  }

  private lowest(cards: Card[]): Card {
    return cards.reduce((a, b) => (this.value(b) < this.value(a) ? b : a));
  }

  private highest(cards: Card[]): Card {
    return cards.reduce((a, b) => (this.value(b) > this.value(a) ? b : a));
  }

  private winsNow(card: Card): boolean {
    return trickWinner([...this.plays, { seat: this.view.seat, card }], this.trump) === this.view.seat;
  }

  /**
   * The chance that a hand of `size` cards, dealt from `pool` unseen cards, holds none of `count`
   * particular ones.
   */
  private static noneOf(pool: number, count: number, size: number): number {
    let chance = 1;
    for (let i = 0; i < size; i++) {
      if (pool - i <= 0) return 0;
      chance *= Math.max(0, pool - count - i) / (pool - i);
    }
    return chance;
  }

  /**
   * How likely this card, played now, is to win the trick: it must be winning so far, and none of
   * the players still to play may beat it. Each of them is assumed to beat it if they can.
   */
  private holdChance(card: Card): number {
    if (!this.winsNow(card)) return 0;
    const led = this.plays[0]?.card.suit ?? card.suit;
    const pool = this.unseen.length;
    const higherOfSuit = (suit: Suit, above: number) =>
      this.unseen.filter((c) => c.suit === suit && rankStrength(c.rank) > above).length;
    const ledCount = this.unseen.filter((c) => c.suit === led).length;
    const trumps = this.trump ? this.unseen.filter((c) => c.suit === this.trump).length : 0;

    let chance = 1;
    for (const seat of this.stillToPlay()) {
      const size = this.view.handSizes[seat] ?? 0;
      const knownVoid = this.voids[seat]?.has(led) ?? false;
      // The chance this player has none of the suit led.
      const voidChance = knownVoid ? 1 : Knowledge.noneOf(pool, ledCount, size);
      let beat: number;
      if (card.suit === this.trump) {
        // Only a higher trump beats it: of the suit led if trump was led, or played by a player
        // with none of the suit led.
        const higher = higherOfSuit(this.trump, rankStrength(card.rank));
        const has = 1 - Knowledge.noneOf(pool, higher, size);
        beat = led === this.trump ? (knownVoid ? 0 : has) : voidChance * has;
      } else {
        // A higher card of the suit led, or any trump from a player with none of the suit led.
        const higher = knownVoid ? 0 : higherOfSuit(led, rankStrength(card.rank));
        const hasHigher = 1 - Knowledge.noneOf(pool, higher, size);
        const hasTrump = this.trump && led !== this.trump ? 1 - Knowledge.noneOf(pool - ledCount, trumps, size) : 0;
        beat = 1 - (1 - hasHigher) * (1 - voidChance * hasTrump);
      }
      chance *= 1 - beat;
    }
    return chance;
  }

  chooseCard(): Card {
    const aim = this.aimOf(this.view.seat);
    if (this.legal.length === 1) return this.legal[0]!;
    return this.plays.length === 0 ? this.lead(aim) : this.follow(aim);
  }

  private tricksLeft(): number {
    return this.view.hand.length;
  }

  // Leading a trick.
  private lead(aim: Aim): Card {
    const legal = this.legal;
    const chance = new Map(legal.map((card) => [card, this.holdChance(card)]));
    const byChance = (a: Card, b: Card) => chance.get(b)! - chance.get(a)! || this.value(a) - this.value(b);

    if (aim === "avoid") {
      // The card least likely to win, and of those the lowest.
      return [...legal].sort((a, b) => chance.get(a)! - chance.get(b)! || this.value(a) - this.value(b))[0]!;
    }

    const opponentsTaking = this.others().some((seat) => this.aimOf(seat) === "take");
    if (aim === "spoil" && (!opponentsTaking || !TUNING.spoil)) return this.lowestOfLongSuit(legal);

    // Likely winners first. Trump is led only on purpose: by the player who named it, to draw
    // out the other players' trumps while it holds the top one, so they can't later trump its
    // winners in other suits. Otherwise winners in other suits go first, before other players
    // run out of those suits and can trump them, and trumps are kept for taking tricks later.
    const winners = legal.filter((card) => chance.get(card)! >= TUNING.leadWinner);
    const trumpWinners = winners.filter((card) => card.suit === this.trump);
    const sideWinners = winners.filter((card) => card.suit !== this.trump);
    const trumpsOut = this.unseen.some((card) => card.suit === this.trump);
    const sideJacks = sideWinners.filter((card) => card.rank === "J");
    if (TUNING.jacksFirst && sideJacks.length > 0) return [...sideJacks].sort(byChance)[0]!;
    if (trumpWinners.length > 0 && trumpsOut && this.view.bidWinner === this.view.seat) {
      return [...trumpWinners].sort(byChance)[0]!;
    }
    if (sideWinners.length > 0) return [...sideWinners].sort(byChance)[0]!;
    if (winners.length > 0 && legal.every((card) => card.suit === this.trump)) return [...winners].sort(byChance)[0]!;

    // No sure winner. Lead low from the longest suit outside trump, to run out of the short ones
    // and keep the high cards for later.
    return this.lowestOfLongSuit(legal);
  }

  private others(): number[] {
    return Array.from({ length: this.view.playerCount }, (_, seat) => seat).filter((seat) => seat !== this.view.seat);
  }

  private lowestOfLongSuit(cards: Card[]): Card {
    const sideSuits = cards.filter((card) => card.suit !== this.trump);
    const pool = sideSuits.length > 0 ? sideSuits : cards;
    const count = (suit: Suit) => pool.filter((card) => card.suit === suit).length;
    const longest = pool.reduce((a, b) => (count(b.suit) > count(a.suit) ? b : a)).suit;
    return this.lowest(pool.filter((card) => card.suit === longest));
  }

  // Following in a trick someone else led.
  private follow(aim: Aim): Card {
    const legal = this.legal;
    const winners = legal.filter((card) => this.winsNow(card));
    const losers = legal.filter((card) => !this.winsNow(card));
    const chance = new Map(legal.map((card) => [card, this.holdChance(card)]));

    if (aim === "avoid") {
      // Get rid of the most dangerous card that loses; if every card wins so far, the one most
      // likely to be beaten by a player still to play.
      if (losers.length > 0) return this.highest(losers);
      return [...winners].sort((a, b) => chance.get(a)! - chance.get(b)! || this.value(b) - this.value(a))[0]!;
    }

    const current = trickWinner(this.plays, this.trump);
    if (aim === "spoil") {
      // Take the trick from a player who needs it; leave it to a player who bid 0, which breaks
      // their bid. Otherwise keep the strong cards for later.
      const leaveToZero = this.aimOf(current) === "avoid";
      const someoneNeeds = this.aimOf(current) === "take" || this.stillToPlay().some((s) => this.aimOf(s) === "take");
      if (TUNING.spoil && !leaveToZero && someoneNeeds && winners.length > 0) {
        const likely = winners.filter((card) => chance.get(card)! >= TUNING.likely);
        if (likely.length > 0) return this.lowest(likely);
      }
      if (losers.length > 0) return this.discard(losers);
      return this.lowest(winners);
    }

    // Taking: win with the cheapest card that will probably hold up.
    if (winners.length === 0) return this.discard(legal);
    const sure = winners.filter((card) => chance.get(card)! >= TUNING.sure);
    if (sure.length > 0) return this.lowest(sure);
    const likely = winners.filter((card) => chance.get(card)! >= TUNING.likely);
    if (likely.length > 0) return this.lowest(likely);
    // Nothing is likely to hold. When it needs every trick left, try the best chance anyway;
    // otherwise save its cards.
    const best = [...winners].sort((a, b) => chance.get(b)! - chance.get(a)!)[0]!;
    if (this.needOf(this.view.seat) >= this.tricksLeft() || chance.get(best)! >= TUNING.gamble || losers.length === 0) {
      return best;
    }
    return this.discard(losers);
  }

  /** A card to throw away: the lowest, outside trump if possible, from the shortest suit. */
  private discard(cards: Card[]): Card {
    const sideSuits = cards.filter((card) => card.suit !== this.trump);
    const pool = sideSuits.length > 0 ? sideSuits : cards;
    const held = (suit: Suit) => this.view.hand.filter((card) => card.suit === suit).length;
    return pool.reduce((a, b) => {
      const byLength = held(a.suit) - held(b.suit);
      if (byLength !== 0) return byLength > 0 ? b : a;
      return this.value(b) < this.value(a) ? b : a;
    });
  }
}
