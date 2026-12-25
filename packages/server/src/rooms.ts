/// <reference types="node" />
// Rooms: where people gather before a game, and the game they play there.

import { randomBytes, randomInt } from "node:crypto";
import { MAX_PLAYERS, MIN_PLAYERS } from "@weirdy/engine";
import {
  CODE_ALPHABET,
  CODE_LENGTH,
  type ClientMessage,
  type GameSnapshot,
  type RoomState,
  type ServerMessage,
  type Level,
} from "@weirdy/protocol";
import { COMPUTER_NAMES, Table, type TableOptions } from "@weirdy/table";
import { type AddressLimits, LastMinute } from "./limits";

/** One device's connection to the server. */
export interface Connection {
  send(message: ServerMessage): void;
}

/** How games in rooms are timed. */
export type RoomSettings = Omit<TableOptions, "computers">;

/** The longest a room with no one connected is kept, in milliseconds. */
export const IDLE_ROOM_LIMIT = 30 * 60 * 1000;
/** The most rooms at once. */
export const MAX_ROOMS = 100;
/** The shortest time between one player's reactions, in milliseconds. */
export const REACTION_INTERVAL = 2000;

interface Seat {
  name: string;
  computer: boolean;
  /** The secret that gets a person their seat back after a dropped connection. */
  key: string | null;
  connections: Set<Connection>;
  /** The person chose to leave during the game (rather than losing their connection). */
  left: boolean;
}

const newKey = () => randomBytes(18).toString("base64url");

export class Room {
  readonly code: string;
  private seats: Seat[] = [];
  private hostSeat = 0;
  private level: Level = "standard";
  private table: Table | null = null;
  private readonly lastReaction = new Map<number, number>();
  private lastActivity = Date.now();

  constructor(
    code: string,
    private readonly settings: RoomSettings,
    /** Where the room was created from, for the limits per address. */
    readonly address = "",
  ) {
    this.code = code;
  }

  /** Every person has chosen to leave, so no one will come back to it. */
  get abandoned(): boolean {
    return this.seats.every((s) => s.computer || s.left);
  }

  get started(): boolean {
    return this.table !== null;
  }

  /** Whether anyone is connected, or was recently. */
  isIdle(now: number): boolean {
    const connected = this.seats.some((s) => s.connections.size > 0);
    return !connected && now - this.lastActivity > IDLE_ROOM_LIMIT;
  }

  /** A person takes the next seat. Returns why they can't, or null. */
  join(name: string, connection: Connection): string | null {
    if (this.table) return "This game has already started.";
    if (this.seats.length >= MAX_PLAYERS) return `This game is full (${MAX_PLAYERS} players).`;
    const seat: Seat = { name, computer: false, key: newKey(), connections: new Set([connection]), left: false };
    this.seats.push(seat);
    this.touch();
    connection.send({ t: "joined", code: this.code, seat: this.seats.length - 1, key: seat.key! });
    this.broadcast();
    return null;
  }

  /** A person comes back to their seat with its key. Returns why they can't, or null. */
  rejoin(key: string, connection: Connection): string | null {
    const seat = this.seats.findIndex((s) => s.key === key);
    if (seat < 0) return "Your seat in this game wasn't found.";
    connection.send({ t: "joined", code: this.code, seat, key });
    this.seats[seat]!.connections.add(connection);
    this.seats[seat]!.left = false;
    this.touch();
    this.table?.setAway(seat, false);
    this.broadcast();
    return null;
  }

  /** A device has gone. If it was the person's last one, they are away. */
  disconnect(connection: Connection): void {
    const seat = this.seatOf(connection);
    if (seat === null) return;
    const info = this.seats[seat]!;
    info.connections.delete(connection);
    this.touch();
    if (info.connections.size === 0) this.table?.setAway(seat, true);
    this.broadcast();
  }

  handle(connection: Connection, message: ClientMessage): void {
    const seat = this.seatOf(connection);
    if (seat === null) return;
    this.touch();
    const error = this.act(seat, connection, message);
    if (error) connection.send({ t: "error", message: error });
  }

  close(): void {
    this.table?.close();
    this.table = null;
  }

  private act(seat: number, connection: Connection, message: ClientMessage): string | null {
    const isHost = seat === this.hostSeat;
    const hostOnly = "Only the player who created the game can do that.";
    switch (message.t) {
      case "addComputer": {
        if (!isHost) return hostOnly;
        if (this.table) return "The game has started.";
        if (this.seats.length >= MAX_PLAYERS) return `A game has at most ${MAX_PLAYERS} players.`;
        const used = new Set(this.seats.map((s) => s.name));
        const name = COMPUTER_NAMES.find((n) => !used.has(n)) ?? `Computer ${this.seats.length + 1}`;
        this.seats.push({ name, computer: true, key: null, connections: new Set(), left: false });
        break;
      }
      case "removeSeat": {
        if (!isHost) return hostOnly;
        if (this.table) return "The game has started.";
        const target = this.seats[message.seat];
        if (!target || message.seat === this.hostSeat) return "That seat can't be removed.";
        if (!target.computer && target.connections.size > 0) return "Only computer players and people who have left can be removed.";
        this.seats.splice(message.seat, 1);
        if (message.seat < this.hostSeat) this.hostSeat--;
        break;
      }
      case "setLevel":
        if (!isHost) return hostOnly;
        if (this.table) return "The game has started.";
        this.level = message.level;
        break;
      case "start":
        if (!isHost) return hostOnly;
        if (this.table) return "The game has started.";
        if (this.seats.length < MIN_PLAYERS) return `A game needs at least ${MIN_PLAYERS} players.`;
        this.startTable();
        return null;
      case "playAgain":
        if (!isHost) return hostOnly;
        if (this.table?.state.phase !== "gameOver") return "The game isn't over.";
        this.startTable();
        return null;
      case "move":
        return this.table ? this.table.move(seat, message.action) : "The game hasn't started.";
      case "nextHand":
        this.table?.nextHand(seat);
        return null;
      case "pause":
      case "resume":
        if (!isHost) return hostOnly;
        if (message.t === "pause") this.table?.pause();
        else this.table?.resume();
        return null;
      case "react": {
        const now = Date.now();
        if (now - (this.lastReaction.get(seat) ?? -Infinity) < REACTION_INTERVAL) return null;
        this.lastReaction.set(seat, now);
        this.sendToAll({ t: "reaction", seat, reaction: message.reaction });
        return null;
      }
      case "leave":
        this.leave(seat, connection);
        break;
      case "create":
      case "join":
      case "rejoin":
        return "You're already in a game.";
    }
    this.broadcast();
    return null;
  }

  /**
   * Before the game, leaving gives up the seat (and the host's role passes on). During it, the
   * person is away and a computer player plays for them.
   */
  private leave(seat: number, connection: Connection): void {
    const info = this.seats[seat]!;
    if (this.table) {
      info.connections.delete(connection);
      if (info.connections.size === 0) {
        info.left = true;
        this.table.setAway(seat, true);
      }
      return;
    }
    this.seats.splice(seat, 1);
    if (seat < this.hostSeat) this.hostSeat--;
    else if (seat === this.hostSeat) {
      const nextPerson = this.seats.findIndex((s) => !s.computer);
      this.hostSeat = Math.max(0, nextPerson);
    }
  }

  private startTable(): void {
    this.table?.close();
    const table = new Table({ ...this.settings, computers: this.seats.map((s) => s.computer), level: this.level });
    this.seats.forEach((s, seat) => {
      if (!s.computer && s.connections.size === 0) table.setAway(seat, true);
    });
    table.subscribe(() => this.broadcast());
    this.table = table;
    this.broadcast();
  }

  private seatOf(connection: Connection): number | null {
    const seat = this.seats.findIndex((s) => s.connections.has(connection));
    return seat < 0 ? null : seat;
  }

  private touch(): void {
    this.lastActivity = Date.now();
  }

  private sendToAll(message: ServerMessage): void {
    for (const seat of this.seats) for (const connection of seat.connections) connection.send(message);
  }

  /** Sends each person the room as they see it. */
  private broadcast(): void {
    this.seats.forEach((seat, index) => {
      if (seat.connections.size === 0) return;
      const message: ServerMessage = { t: "room", room: this.stateFor(index) };
      for (const connection of seat.connections) connection.send(message);
    });
  }

  stateFor(seat: number): RoomState {
    return {
      code: this.code,
      mySeat: seat,
      hostSeat: this.hostSeat,
      level: this.level,
      seats: this.seats.map((s) => ({ name: s.name, computer: s.computer, connected: s.computer || s.connections.size > 0 })),
      game: this.table ? this.snapshot(this.table, seat) : null,
    };
  }

  private snapshot(table: Table, seat: number): GameSnapshot {
    const status = table.status();
    const now = Date.now();
    const left = (at: number | null) => (at === null ? null : Math.max(0, at - now));
    return {
      view: table.view(seat),
      paused: status.paused,
      showingTrick: status.showingTrick,
      turnMsLeft: left(status.turnEndsAt),
      nextHandMsLeft: left(status.nextHandAt),
      away: status.away,
      playedFor: status.playedFor,
      ready: status.ready,
    };
  }
}

/** All the rooms on this server. */
export class Rooms {
  private readonly rooms = new Map<string, Room>();
  /** Rooms created from each address in the last minute. */
  private readonly created = new LastMinute();

  constructor(
    private readonly settings: RoomSettings,
    private readonly maxRooms = MAX_ROOMS,
    /** Limits per address, or null for none. */
    private readonly limits: Pick<AddressLimits, "rooms" | "roomsPerMinute"> | null = null,
  ) {}

  get size(): number {
    return this.rooms.size;
  }

  /** A new room, with this person as its host. Returns why it can't be made, or the room. */
  create(name: string, connection: Connection, address = ""): Room | string {
    if (this.rooms.size >= this.maxRooms) return "The server has too many games right now. Try again later.";
    if (this.limits) {
      const held = [...this.rooms.values()].filter((r) => r.address === address).length;
      if (held >= this.limits.rooms) {
        return "Too many games are open from your network. Leave one, or try again later.";
      }
      if (this.created.count(address) >= this.limits.roomsPerMinute) {
        return "Too many new games from your network. Try again in a minute.";
      }
    }
    this.created.add(address);
    let code: string;
    do {
      code = Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
    } while (this.rooms.has(code));
    const room = new Room(code, this.settings, address);
    this.rooms.set(code, room);
    room.join(name, connection);
    return room;
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code);
  }

  /** Removes a room once everyone has chosen to leave it. */
  removeIfAbandoned(room: Room): void {
    if (room.abandoned && this.rooms.get(room.code) === room) {
      room.close();
      this.rooms.delete(room.code);
    }
  }

  /** Removes rooms no one has been connected to for a while, and old records of new rooms. */
  sweep(now = Date.now()): void {
    for (const [code, room] of this.rooms) {
      if (room.isIdle(now)) {
        room.close();
        this.rooms.delete(code);
      }
    }
    this.created.prune(now);
  }

  closeAll(): void {
    for (const room of this.rooms.values()) room.close();
    this.rooms.clear();
  }
}
