// The rules of Weirdy (see RULES.md) as functions over a game state.
//
// Seats are numbered 0 to playerCount - 1 in playing order, so "to the left" is the next seat
// and "to the right" is the previous one. Nothing here changes a state in place: each move
// returns a new state.

import {
  type Card,
  type Suit,
  HAND_SIZE,
  MAX_BID,
  MAX_PLAYERS,
  MIN_PLAYERS,
  SUITS,
  cardId,
  cardsFor,
  isValidPlayerCount,
  rankStrength,
  sortHand,
} from "./cards";
import { randomInt, randomSeed, shuffle } from "./random";

export const WINNING_SCORE = 15;

export type Phase = "bidding" | "trump" | "playing" | "handOver" | "gameOver";

export interface Bid {
  seat: number;
  bid: number;
}

export interface Play {
  seat: number;
  card: Card;
}

export interface Trick {
  /** The seat that led the trick. */
  leader: number;
  /** The cards in the order they were played. */
  plays: Play[];
  /** The seat that won it, once complete. */
  winner: number | null;
}

export interface HandResult {
  seat: number;
  bid: number;
  tricks: number;
  points: number;
}

export interface GameState {
  playerCount: number;
  scores: number[];
  /** Counts from 1. */
  handNumber: number;
  dealer: number;
  /** Each seat's cards, sorted for showing. */
  hands: Card[][];
  /** The cards not dealt this hand: unseen by everyone. */
  setAside: Card[];
  /** In the order they were made. */
  bids: Bid[];
  bidWinner: number | null;
  trump: Suit | null;
  /** The completed tricks of this hand. */
  tricks: Trick[];
  currentTrick: Trick | null;
  tricksWon: number[];
  phase: Phase;
  /** Whose turn it is, or null between hands and after the game. */
  turn: number | null;
  /** The results of the hand just finished, shown between hands. */
  lastHand: HandResult[] | null;
  winner: number | null;
  /** The random number generator's state, for the next deal. Never shown to players. */
  rng: number;
}

export type Action =
  | { type: "bid"; bid: number }
  | { type: "chooseTrump"; suit: Suit }
  | { type: "play"; card: string };

export type ApplyResult = { ok: true; state: GameState } | { ok: false; error: string };

export interface NewGameOptions {
  /** Fixes the shuffles and the first dealer, for tests and replays. */
  seed?: number;
}

const next = (seat: number, players: number) => (seat + 1) % players;
const previous = (seat: number, players: number) => (seat + players - 1) % players;

/** Starts a game: picks the first dealer at random and deals the first hand. */
export function newGame(playerCount: number, options: NewGameOptions = {}): GameState {
  if (!isValidPlayerCount(playerCount)) {
    throw new RangeError(`Weirdy is for ${MIN_PLAYERS} to ${MAX_PLAYERS} players`);
  }
  const [dealer, rng] = randomInt((options.seed ?? randomSeed()) >>> 0, playerCount);
  return deal({
    playerCount,
    scores: Array(playerCount).fill(0),
    handNumber: 1,
    dealer,
    hands: [],
    setAside: [],
    bids: [],
    bidWinner: null,
    trump: null,
    tricks: [],
    currentTrick: null,
    tricksWon: [],
    phase: "bidding",
    turn: null,
    lastHand: null,
    winner: null,
    rng,
  });
}

/** After a hand is over: the deal passes to the left and the next hand is dealt. */
export function startNextHand(state: GameState): GameState {
  if (state.phase !== "handOver") throw new Error("The hand isn't over");
  return deal({
    ...state,
    handNumber: state.handNumber + 1,
    dealer: next(state.dealer, state.playerCount),
  });
}

/** Shuffles, deals 11 cards to each seat, and starts the bidding to the dealer's left. */
function deal(state: GameState): GameState {
  const players = state.playerCount;
  const [cards, rng] = shuffle(cardsFor(players).cards, state.rng);
  const hands = Array.from({ length: players }, (_, seat) =>
    sortHand(cards.slice(seat * HAND_SIZE, (seat + 1) * HAND_SIZE)),
  );
  return {
    ...state,
    hands,
    setAside: cards.slice(players * HAND_SIZE),
    bids: [],
    bidWinner: null,
    trump: null,
    tricks: [],
    currentTrick: null,
    tricksWon: Array(players).fill(0),
    phase: "bidding",
    turn: next(state.dealer, players),
    rng,
  };
}

/** The cards a seat may play now: those of the suit led, if it has any. */
function playableCards(hand: readonly Card[], trick: Trick | null): Card[] {
  const led = trick?.plays[0]?.card.suit;
  const following = led ? hand.filter((card) => card.suit === led) : [];
  return following.length > 0 ? following : [...hand];
}

/** What that seat may do now: nothing if it isn't its turn. */
export function legalActions(state: GameState, seat: number): Action[] {
  if (seat !== state.turn) return [];
  switch (state.phase) {
    case "bidding":
      return Array.from({ length: MAX_BID + 1 }, (_, bid) => ({ type: "bid", bid }));
    case "trump":
      return SUITS.map((suit) => ({ type: "chooseTrump", suit }));
    case "playing":
      return playableCards(state.hands[seat] ?? [], state.currentTrick).map((card) => ({
        type: "play",
        card: cardId(card),
      }));
    default:
      return [];
  }
}

/**
 * The seat winning these cards so far: the highest trump or, if there is none, the highest card
 * of the suit led. Of two identical cards, the one played first wins.
 */
export function trickWinner(plays: readonly Play[], trump: Suit | null): number {
  const first = plays[0];
  if (!first) throw new Error("No cards played");
  let best = first;
  for (const play of plays.slice(1)) {
    const beatsWithTrump = play.card.suit === trump && best.card.suit !== trump;
    const beatsInSuit =
      play.card.suit === best.card.suit && rankStrength(play.card.rank) > rankStrength(best.card.rank);
    if (beatsWithTrump || beatsInSuit) best = play;
  }
  return best.seat;
}

/** The points for a hand (see "Scoring" in RULES.md). */
export function handPoints(bid: number, tricks: number): number {
  if (bid === 0) return tricks === 0 ? 1 : 0;
  return tricks >= bid ? bid + 1 : -bid;
}

/** Makes a move for a seat, or says why it isn't allowed. */
export function apply(state: GameState, seat: number, action: Action): ApplyResult {
  if (state.phase === "gameOver") return { ok: false, error: "The game is over" };
  if (state.phase === "handOver") return { ok: false, error: "The hand is over" };
  if (seat !== state.turn) return { ok: false, error: "It isn't your turn" };

  switch (action.type) {
    case "bid":
      return bid(state, seat, action.bid);
    case "chooseTrump":
      return chooseTrump(state, seat, action.suit);
    case "play":
      return play(state, seat, action.card);
    default:
      return { ok: false, error: "Unknown move" };
  }
}

function bid(state: GameState, seat: number, amount: number): ApplyResult {
  if (state.phase !== "bidding") return { ok: false, error: "It isn't time to bid" };
  if (!Number.isInteger(amount) || amount < 0 || amount > MAX_BID) {
    return { ok: false, error: `A bid must be a whole number from 0 to ${MAX_BID}` };
  }
  const bids = [...state.bids, { seat, bid: amount }];
  if (bids.length < state.playerCount) {
    return { ok: true, state: { ...state, bids, turn: next(seat, state.playerCount) } };
  }
  // Everyone has bid. The highest bid wins; of equal bids, the first one made.
  const winning = bids.reduce((best, b) => (b.bid > best.bid ? b : best));
  return { ok: true, state: { ...state, bids, bidWinner: winning.seat, phase: "trump", turn: winning.seat } };
}

function chooseTrump(state: GameState, seat: number, suit: Suit): ApplyResult {
  if (state.phase !== "trump") return { ok: false, error: "It isn't time to choose trump" };
  if (!SUITS.includes(suit)) return { ok: false, error: "That isn't a suit" };
  // The player to the right of the highest bidder leads the first trick.
  const leader = previous(seat, state.playerCount);
  return {
    ok: true,
    state: { ...state, trump: suit, phase: "playing", currentTrick: { leader, plays: [], winner: null }, turn: leader },
  };
}

function play(state: GameState, seat: number, id: string): ApplyResult {
  if (state.phase !== "playing" || !state.currentTrick) return { ok: false, error: "It isn't time to play a card" };
  const hand = state.hands[seat] ?? [];
  const index = hand.findIndex((card) => cardId(card) === id);
  const card = hand[index];
  if (!card) return { ok: false, error: "You don't have that card" };
  if (!playableCards(hand, state.currentTrick).includes(card)) {
    return { ok: false, error: "You must follow the suit led" };
  }

  const hands = state.hands.map((h, s) => (s === seat ? h.filter((_, i) => i !== index) : h));
  const plays = [...state.currentTrick.plays, { seat, card }];
  if (plays.length < state.playerCount) {
    return {
      ok: true,
      state: { ...state, hands, currentTrick: { ...state.currentTrick, plays }, turn: next(seat, state.playerCount) },
    };
  }

  // The trick is complete. Its winner leads the next one.
  const winner = trickWinner(plays, state.trump);
  const tricks = [...state.tricks, { ...state.currentTrick, plays, winner }];
  const tricksWon = state.tricksWon.map((n, s) => (s === winner ? n + 1 : n));
  const played = { ...state, hands, tricks, tricksWon };
  if (tricks.length < HAND_SIZE) {
    return { ok: true, state: { ...played, currentTrick: { leader: winner, plays: [], winner: null }, turn: winner } };
  }
  return { ok: true, state: finishHand({ ...played, currentTrick: null }) };
}

/** Scores the hand, and ends the game if anyone has reached 15. */
function finishHand(state: GameState): GameState {
  const lastHand = state.bids
    .map(({ seat, bid }) => {
      const tricks = state.tricksWon[seat] ?? 0;
      return { seat, bid, tricks, points: handPoints(bid, tricks) };
    })
    .sort((a, b) => a.seat - b.seat);
  const scores = state.scores.map((score, seat) => score + (lastHand[seat]?.points ?? 0));
  const winner = gameWinner(scores, state.bids);
  return {
    ...state,
    scores,
    lastHand,
    winner,
    phase: winner === null ? "handOver" : "gameOver",
    turn: null,
  };
}

/**
 * Who has won, if anyone reached 15: the highest score; if tied, the higher bid this hand;
 * if that is tied too, whoever made that bid first.
 */
export function gameWinner(scores: readonly number[], bids: readonly Bid[]): number | null {
  let best: { seat: number; score: number; bid: number } | null = null;
  // Going through the bids in the order they were made, so a later equal bid never wins.
  for (const { seat, bid } of bids) {
    const score = scores[seat] ?? 0;
    if (score < WINNING_SCORE) continue;
    if (!best || score > best.score || (score === best.score && bid > best.bid)) {
      best = { seat, score, bid };
    }
  }
  return best?.seat ?? null;
}
