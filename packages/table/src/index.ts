// A game in progress at a table: the rules engine plus everything about time. Computer players
// move after a short wait, a finished trick is shown for a moment, a person's turn can have a
// time limit after which a computer player moves for them, and the game can be paused.
//
// Used both by the practice game in the browser and by the game server, so they behave the same.
// It knows nothing about screens or networks.

import { type Level, chooseAction } from "@weirdy/bots";
import { type Action, type GameState, type PlayerView, apply, newGame, startNextHand, view } from "@weirdy/engine";

export interface TableOptions {
  /** One entry per seat, in playing order: true for a computer player, false for a person. */
  computers: boolean[];
  /** How well the computer players play, and the one that moves for a person whose time runs out. */
  level?: Level;
  /** Fixes the deals, to replay a game. */
  seed?: number;
  /**
   * How long a computer player takes to move, in milliseconds. Playing a card takes at most
   * MAX_PLAY_DELAY, except when leading after a trick.
   */
  moveDelay?: number;
  /**
   * How long a finished trick is shown, in milliseconds, before the game goes on: before the
   * next leader is highlighted (and, if a computer player, starts its move) or the hand ends.
   */
  trickDelay?: number;
  /**
   * How long a person has for each turn, in milliseconds, before a computer player moves for
   * them. Null for no limit.
   */
  turnLimit?: number | null;
  /**
   * How long after a hand is over the next one starts on its own, in milliseconds. Null to wait
   * until every person who is present is ready.
   */
  nextHandDelay?: number | null;
}

export interface TableStatus {
  paused: boolean;
  /** A finished trick is being shown: no one is highlighted for a moment. */
  showingTrick: boolean;
  /** When the current person's turn runs out (Date.now() milliseconds), or null. */
  turnEndsAt: number | null;
  /** When the next hand starts on its own (Date.now() milliseconds), or null. */
  nextHandAt: number | null;
  /** Seats whose person is away (not connected). */
  away: number[];
  /** Seats whose last move was made for them by a computer player, because their time ran out. */
  playedFor: number[];
  /** Seats whose person is ready for the next hand. */
  ready: number[];
}

/** Names for computer players, in the order seats are filled. */
export const COMPUTER_NAMES = ["Ada", "Bo", "Cleo", "Dev", "Ezra"];

export const DEFAULT_MOVE_DELAY = 2000;
export const DEFAULT_TRICK_DELAY = 2000;
/** The longest a computer player takes to play a card, except when leading after a trick. */
export const MAX_PLAY_DELAY = 500;

export class Table {
  private game: GameState;
  private readonly computers: boolean[];
  private readonly level: Level;
  private readonly moveDelay: number;
  private readonly trickDelay: number;
  private readonly turnLimit: number | null;
  private readonly nextHandDelay: number | null;
  private readonly listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private paused = false;
  private closed = false;
  private showingTrick = false;
  private turnEndsAt: number | null = null;
  private nextHandAt: number | null = null;
  private readonly away = new Set<number>();
  /** Away seats whose turn already ran out once: later turns are moved for them at once. */
  private readonly timedOutAway = new Set<number>();
  private readonly playedFor = new Set<number>();
  private readonly ready = new Set<number>();

  constructor(options: TableOptions) {
    this.computers = [...options.computers];
    this.level = options.level ?? "standard";
    this.game = newGame(this.computers.length, options.seed === undefined ? {} : { seed: options.seed });
    this.moveDelay = options.moveDelay ?? DEFAULT_MOVE_DELAY;
    this.trickDelay = options.trickDelay ?? DEFAULT_TRICK_DELAY;
    this.turnLimit = options.turnLimit ?? null;
    this.nextHandDelay = options.nextHandDelay ?? null;
    this.scheduleNext();
  }

  get state(): GameState {
    return this.game;
  }

  get playerCount(): number {
    return this.computers.length;
  }

  isComputer(seat: number): boolean {
    return this.computers[seat] === true;
  }

  view(seat: number): PlayerView {
    return view(this.game, seat);
  }

  status(): TableStatus {
    const sorted = (set: Set<number>) => [...set].sort((a, b) => a - b);
    return {
      paused: this.paused,
      showingTrick: this.showingTrick,
      turnEndsAt: this.turnEndsAt,
      nextHandAt: this.nextHandAt,
      away: sorted(this.away),
      playedFor: sorted(this.playedFor),
      ready: sorted(this.ready),
    };
  }

  /** Calls `listener` after every change. Returns a function that stops it. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** A person's move. Returns why it isn't allowed, or null. */
  move(seat: number, action: Action): string | null {
    if (this.closed) return "The game has ended";
    if (this.isComputer(seat)) return "That seat is a computer player";
    const result = apply(this.game, seat, action);
    if (!result.ok) return result.error;
    this.playedFor.delete(seat);
    this.update(result.state);
    return null;
  }

  /** A person is ready for the next hand. It starts when everyone present is ready. */
  nextHand(seat: number): void {
    if (this.closed || this.game.phase !== "handOver" || this.isComputer(seat)) return;
    this.ready.add(seat);
    const waitingFor = this.people().filter((s) => !this.away.has(s) && !this.ready.has(s));
    if (waitingFor.length === 0) this.startNextHand();
    else this.notify();
  }

  pause(): void {
    if (this.paused || this.closed) return;
    this.paused = true;
    this.cancelTimer();
    this.notify();
  }

  /** The game goes on, with every clock starting again from its full time. */
  resume(): void {
    if (!this.paused || this.closed) return;
    this.paused = false;
    this.scheduleNext();
    this.notify();
  }

  /** A person has left (lost connection) or come back. */
  setAway(seat: number, away: boolean): void {
    if (this.closed || this.isComputer(seat) || this.away.has(seat) === away) return;
    if (away) {
      this.away.add(seat);
    } else {
      this.away.delete(seat);
      this.timedOutAway.delete(seat);
      // Coming back on their own turn gives them the full time for it.
      if (this.game.turn === seat) this.scheduleNext();
    }
    // Everyone else may now be ready for the next hand.
    if (away && this.game.phase === "handOver" && this.ready.size > 0) {
      const waitingFor = this.people().filter((s) => !this.away.has(s) && !this.ready.has(s));
      if (waitingFor.length === 0) return this.startNextHand();
    }
    this.notify();
  }

  close(): void {
    this.closed = true;
    this.cancelTimer();
    this.listeners.clear();
  }

  private people(): number[] {
    return this.computers.flatMap((computer, seat) => (computer ? [] : [seat]));
  }

  private startNextHand(): void {
    this.ready.clear();
    this.update(startNextHand(this.game));
  }

  /** A computer player moves for a seat: a computer player's own, or a person's whose time ran out. */
  private moveFor(seat: number): void {
    const result = apply(this.game, seat, chooseAction(view(this.game, seat), this.level));
    if (!result.ok) throw new Error(`Computer move for seat ${seat}: ${result.error}`);
    if (!this.isComputer(seat)) this.playedFor.add(seat);
    this.update(result.state);
  }

  private update(state: GameState): void {
    // A move that finished a trick starts showing it; any other move ends the showing.
    this.showingTrick = state.tricks.length > this.game.tricks.length;
    this.game = state;
    this.scheduleNext();
    this.notify();
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }

  private cancelTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.turnEndsAt = null;
    this.nextHandAt = null;
  }

  private after(delay: number, then: () => void): void {
    this.timer = setTimeout(() => {
      this.timer = null;
      this.turnEndsAt = null;
      this.nextHandAt = null;
      then();
    }, delay);
  }

  /** Sets up what happens next on its own, if anything. */
  private scheduleNext(): void {
    this.cancelTimer();
    if (this.closed || this.paused) return;

    if (this.showingTrick) {
      return this.after(this.trickDelay, () => {
        this.showingTrick = false;
        this.scheduleNext();
        this.notify();
      });
    }

    if (this.game.phase === "handOver") {
      if (this.nextHandDelay === null) return;
      this.nextHandAt = Date.now() + this.nextHandDelay;
      return this.after(this.nextHandDelay, () => this.startNextHand());
    }

    const seat = this.game.turn;
    if (seat === null) return;
    if (this.isComputer(seat) || (this.away.has(seat) && this.timedOutAway.has(seat))) {
      const leadsAfterTrick = this.game.tricks.length > 0 && this.game.currentTrick?.plays.length === 0;
      const quick = this.game.phase === "playing" && !leadsAfterTrick;
      const delay = quick ? Math.min(this.moveDelay, MAX_PLAY_DELAY) : this.moveDelay;
      return this.after(delay, () => this.moveFor(seat));
    }
    if (this.turnLimit === null) return;
    this.turnEndsAt = Date.now() + this.turnLimit;
    this.after(this.turnLimit, () => {
      if (this.away.has(seat)) this.timedOutAway.add(seat);
      this.moveFor(seat);
    });
  }
}
