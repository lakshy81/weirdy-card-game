// A practice game, played entirely in the browser: one person against computer players.

import type { Action, PlayerView } from "@weirdy/engine";
import type { Level } from "@weirdy/protocol";
import { COMPUTER_NAMES, Table } from "@weirdy/table";
import type { ClientStatus, GameClient, Seat } from "./client";

export { COMPUTER_NAMES };

export interface LocalGameOptions {
  /** 3 to 6. */
  players: number;
  /** The person's name. They sit in seat 0. */
  name: string;
  /** How well the computer players play. */
  level?: Level;
  /** Fixes the deals, to replay a game. */
  seed?: number;
  /** How long a computer player takes to move, in milliseconds. */
  moveDelay?: number;
  /** How long a finished trick is shown before the game goes on, in milliseconds. */
  trickDelay?: number;
}

export class LocalGame implements GameClient {
  readonly seats: Seat[];
  readonly mySeat = 0;
  readonly canPause = true;
  readonly canPlayAgain = true;
  readonly online = false;
  private readonly table: Table;

  constructor(options: LocalGameOptions) {
    this.seats = [
      { name: options.name, computer: false },
      ...COMPUTER_NAMES.slice(0, options.players - 1).map((name) => ({ name, computer: true })),
    ];
    // No time limit for the person: it's their own game.
    this.table = new Table({
      computers: this.seats.map((s) => s.computer),
      ...(options.level === undefined ? {} : { level: options.level }),
      ...(options.seed === undefined ? {} : { seed: options.seed }),
      ...(options.moveDelay === undefined ? {} : { moveDelay: options.moveDelay }),
      ...(options.trickDelay === undefined ? {} : { trickDelay: options.trickDelay }),
    });
  }

  current(): PlayerView {
    return this.table.view(this.mySeat);
  }

  status(): ClientStatus {
    return this.table.status();
  }

  subscribe(listener: () => void): () => void {
    return this.table.subscribe(listener);
  }

  send(action: Action): string | null {
    return this.table.move(this.mySeat, action);
  }

  nextHand(): void {
    this.table.nextHand(this.mySeat);
  }

  pause(): void {
    this.table.pause();
  }

  resume(): void {
    this.table.resume();
  }

  react(): void {}

  onReaction(): () => void {
    return () => {};
  }

  /** Stops the game: its computer players stop moving. */
  close(): void {
    this.table.close();
  }
}
