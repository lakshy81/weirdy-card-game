// A game played entirely in the browser: one person against computer players.

import { chooseAction } from "@weirdy/bots";
import { type Action, type GameState, type PlayerView, apply, newGame, startNextHand, view } from "@weirdy/engine";
import type { GameClient, Seat } from "./client";

/** Names for computer players, in the order seats are filled. */
export const COMPUTER_NAMES = ["Ada", "Bo", "Cleo", "Dev", "Ezra"];

export interface LocalGameOptions {
  /** 3 to 6. */
  players: number;
  /** The person's name. They sit in seat 0. */
  name: string;
  /** Fixes the deals, to replay a game. */
  seed?: number;
  /** How long a computer player takes to move, in milliseconds. */
  moveDelay?: number;
  /**
   * How long a finished trick is shown, in milliseconds, before the game goes on: before the
   * next leader is highlighted (and, if a computer player, starts its move) or the end of the
   * hand is shown.
   */
  trickDelay?: number;
}

export class LocalGame implements GameClient {
  readonly seats: Seat[];
  readonly mySeat = 0;
  private state: GameState;
  private readonly listeners = new Set<(view: PlayerView) => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private paused = false;
  private closed = false;
  private showingTrick = false;
  private readonly moveDelay: number;
  private readonly trickDelay: number;

  constructor(options: LocalGameOptions) {
    this.state = newGame(options.players, options.seed === undefined ? {} : { seed: options.seed });
    this.seats = [
      { name: options.name, computer: false },
      ...COMPUTER_NAMES.slice(0, options.players - 1).map((name) => ({ name, computer: true })),
    ];
    this.moveDelay = options.moveDelay ?? 2000;
    this.trickDelay = options.trickDelay ?? 2000;
    this.scheduleNext();
  }

  current(): PlayerView {
    return view(this.state, this.mySeat);
  }

  subscribe(listener: (view: PlayerView) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  send(action: Action): string | null {
    return this.move(this.mySeat, action);
  }

  nextHand(): void {
    if (this.state.phase !== "handOver") return;
    this.update(startNextHand(this.state));
  }

  isShowingTrick(): boolean {
    return this.showingTrick;
  }

  isPaused(): boolean {
    return this.paused;
  }

  pause(): void {
    if (this.paused) return;
    this.paused = true;
    this.cancelTimer();
    this.notify();
  }

  /** The game goes on: a finished trick is shown again in full, and computer players take their full time. */
  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    this.notify();
    this.scheduleNext();
  }

  close(): void {
    this.closed = true;
    this.cancelTimer();
    this.listeners.clear();
  }

  private move(seat: number, action: Action): string | null {
    const result = apply(this.state, seat, action);
    if (!result.ok) return result.error;
    this.update(result.state);
    return null;
  }

  private update(state: GameState): void {
    // A move that finished a trick starts showing it; any other move ends the showing.
    this.showingTrick = state.tricks.length > this.state.tricks.length;
    this.state = state;
    this.notify();
    this.scheduleNext();
  }

  private notify(): void {
    const current = this.current();
    for (const listener of this.listeners) listener(current);
  }

  private cancelTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /**
   * What happens next on its own: the finished trick stops being shown after a moment, or a
   * computer player whose turn it is moves after a short wait.
   */
  private scheduleNext(): void {
    this.cancelTimer();
    if (this.closed || this.paused) return;
    if (this.showingTrick) {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.showingTrick = false;
        this.notify();
        this.scheduleNext();
      }, this.trickDelay);
      return;
    }
    const seat = this.state.turn;
    if (seat === null || !this.seats[seat]?.computer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      const error = this.move(seat, chooseAction(view(this.state, seat)));
      if (error) throw new Error(`Computer player in seat ${seat}: ${error}`);
    }, this.moveDelay);
  }
}
