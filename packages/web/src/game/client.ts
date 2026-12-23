// How the screens talk to a game. The screens only use this interface, so the local game
// (everything in the browser, against computer players) can later be swapped for an online one
// without changing them.

import type { Action, PlayerView } from "@weirdy/engine";

export interface Seat {
  name: string;
  computer: boolean;
}

export interface GameClient {
  /** The seats, in playing order. */
  readonly seats: readonly Seat[];
  /** The seat of the person using this device. */
  readonly mySeat: number;
  /** The game as this player sees it now. */
  current(): PlayerView;
  /** Calls `listener` with the new view after every change. Returns a function that stops it. */
  subscribe(listener: (view: PlayerView) => void): () => void;
  /** Makes a move for this player. Returns why it isn't allowed, or null. */
  send(action: Action): string | null;
  /** After a hand is over, goes on to the next one. */
  nextHand(): void;
  /**
   * Whether the trick just finished is being shown. For a moment after a trick, no one is
   * highlighted and the end of a hand isn't shown yet, so everyone sees who won it.
   */
  isShowingTrick(): boolean;
  /** Whether the game is paused: computer players don't move while it is. */
  isPaused(): boolean;
  pause(): void;
  resume(): void;
  /** Stops the game (computer players stop moving). */
  close(): void;
}
