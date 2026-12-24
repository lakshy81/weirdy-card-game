// How the table screen talks to a game. It only uses this interface, so the same screen shows a
// practice game (everything in the browser) and an online one (through the server).

import type { Action, PlayerView } from "@weirdy/engine";
import type { Reaction } from "@weirdy/protocol";

export interface Seat {
  name: string;
  computer: boolean;
}

export interface ClientStatus {
  paused: boolean;
  /** A finished trick is being shown: no one is highlighted for a moment. */
  showingTrick: boolean;
  /** When the current person's turn runs out (this device's Date.now() milliseconds), or null. */
  turnEndsAt: number | null;
  /** When the next hand starts on its own (this device's Date.now() milliseconds), or null. */
  nextHandAt: number | null;
  /** Seats whose person isn't connected. */
  away: number[];
  /** Seats whose last move was made for them by a computer player. */
  playedFor: number[];
  /** Seats ready for the next hand. */
  ready: number[];
}

export interface GameClient {
  /** The seats, in playing order. */
  readonly seats: readonly Seat[];
  /** The seat of the person using this device. */
  readonly mySeat: number;
  /** Whether this person can pause the game (online, only the player who created it). */
  readonly canPause: boolean;
  /** Whether this person can start a new game once this one is over. */
  readonly canPlayAgain: boolean;
  /** Whether this is an online game (with reactions) rather than a practice game. */
  readonly online: boolean;
  /** The game as this player sees it now. */
  current(): PlayerView;
  status(): ClientStatus;
  /** Calls `listener` after every change. Returns a function that stops it. */
  subscribe(listener: () => void): () => void;
  /** Makes a move for this player. Returns why it isn't allowed, or null. */
  send(action: Action): string | null;
  /** After a hand is over, this player is ready for the next one. */
  nextHand(): void;
  pause(): void;
  resume(): void;
  react(reaction: Reaction): void;
  /** Calls `listener` when someone reacts. Returns a function that stops it. */
  onReaction(listener: (seat: number, reaction: Reaction) => void): () => void;
}
