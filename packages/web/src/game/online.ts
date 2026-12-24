// An online game: this device's connection to the game server, and the game it is in.

import type { Action, PlayerView } from "@weirdy/engine";
import { type ClientMessage, PING_INTERVAL, type Reaction, type RoomState, type ServerMessage } from "@weirdy/protocol";
import type { ClientStatus, GameClient, Seat } from "./client";

/** What this device asks the server for when it connects. */
export type Intent =
  | { kind: "create"; name: string }
  | { kind: "join"; code: string; name: string }
  | { kind: "rejoin"; code: string; key: string };

export interface OnlineState {
  /** "reconnecting" after a dropped connection; "ended" if the game can't go on (see `error`). */
  connection: "connecting" | "open" | "reconnecting" | "ended";
  room: RoomState | null;
  /** When `room` arrived, by this device's clock. */
  receivedAt: number;
  /** The last thing that went wrong, for showing. */
  error: string | null;
}

// Seat keys are kept on the device, one per room, so a reloaded page gets its seat back.
const KEY_PREFIX = "weirdy.seat.";

export function savedKey(code: string): string | null {
  try {
    return localStorage.getItem(KEY_PREFIX + code);
  } catch {
    return null;
  }
}

function saveKey(code: string, key: string | null): void {
  try {
    if (key) localStorage.setItem(KEY_PREFIX + code, key);
    else localStorage.removeItem(KEY_PREFIX + code);
  } catch {
    // Without storage, a reload can't get the seat back, but the game still works.
  }
}

const serverAddress = () => `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`;

/** Waits before each try to reconnect: 1, 2, 4, then every 8 seconds. */
const RECONNECT_DELAYS = [1000, 2000, 4000, 8000];

export class OnlineConnection {
  state: OnlineState = { connection: "connecting", room: null, receivedAt: 0, error: null };
  private ws: WebSocket | null = null;
  private intent: Intent;
  private closed = false;
  private attempts = 0;
  private retry: ReturnType<typeof setTimeout> | null = null;
  /** Pings the server every few minutes, so a host that sleeps when idle keeps the game going. */
  private readonly pinger = setInterval(() => this.send({ t: "ping" }), PING_INTERVAL);
  private readonly listeners = new Set<() => void>();
  private readonly reactionListeners = new Set<(seat: number, reaction: Reaction) => void>();
  private readonly onVisible = () => {
    // A phone coming back to the page reconnects straight away, rather than waiting.
    if (document.visibilityState === "visible" && !this.ws && !this.closed) this.connect();
  };

  constructor(
    intent: Intent,
    private readonly address = serverAddress(),
  ) {
    this.intent = intent;
    document.addEventListener("visibilitychange", this.onVisible);
    this.connect();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onReaction(listener: (seat: number, reaction: Reaction) => void): () => void {
    this.reactionListeners.add(listener);
    return () => this.reactionListeners.delete(listener);
  }

  send(message: ClientMessage): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message));
  }

  /** Gives up this device's seat (before the game) or leaves it to a computer player (during it). */
  leave(): void {
    this.send({ t: "leave" });
    const code = this.state.room?.code;
    if (code) saveKey(code, null);
    this.close();
  }

  close(): void {
    this.closed = true;
    clearInterval(this.pinger);
    if (this.retry) clearTimeout(this.retry);
    document.removeEventListener("visibilitychange", this.onVisible);
    this.ws?.close();
    this.ws = null;
    this.listeners.clear();
    this.reactionListeners.clear();
  }

  private connect(): void {
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    const ws = new WebSocket(this.address);
    this.ws = ws;
    ws.onopen = () => {
      this.attempts = 0;
      const i = this.intent;
      this.send(
        i.kind === "create"
          ? { t: "create", name: i.name }
          : i.kind === "join"
            ? { t: "join", code: i.code, name: i.name }
            : { t: "rejoin", code: i.code, key: i.key },
      );
    };
    ws.onmessage = (event) => {
      let message: ServerMessage;
      try {
        message = JSON.parse(String(event.data)) as ServerMessage;
      } catch {
        return;
      }
      this.receive(message);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.closed || this.state.connection === "ended") return;
      // Only a device that had a seat can get it back.
      if (this.intent.kind !== "rejoin") {
        this.update({ connection: "ended", error: "Couldn't reach the game server." });
        return;
      }
      this.update({ connection: "reconnecting" });
      const delay = RECONNECT_DELAYS[Math.min(this.attempts, RECONNECT_DELAYS.length - 1)]!;
      this.attempts++;
      this.retry = setTimeout(() => this.connect(), delay);
    };
  }

  private receive(message: ServerMessage): void {
    switch (message.t) {
      case "joined":
        saveKey(message.code, message.key);
        this.intent = { kind: "rejoin", code: message.code, key: message.key };
        return;
      case "room":
        this.update({ connection: "open", room: message.room, receivedAt: Date.now(), error: null });
        return;
      case "reaction":
        for (const listener of this.reactionListeners) listener(message.seat, message.reaction);
        return;
      case "error":
        if (message.fatal) {
          // Forget the seat only if it's gone, not when the server is just busy.
          if (message.gone && this.intent.kind === "rejoin") saveKey(this.intent.code, null);
          this.update({ connection: "ended", error: message.message });
          this.ws?.close();
        } else {
          this.update({ error: message.message });
        }
        return;
    }
  }

  private update(changes: Partial<OnlineState>): void {
    this.state = { ...this.state, ...changes };
    for (const listener of this.listeners) listener();
  }
}

/** The game in an online room, for the table screen. */
export class OnlineGame implements GameClient {
  readonly online = true;

  constructor(private readonly connection: OnlineConnection) {}

  private get room(): RoomState {
    const room = this.connection.state.room;
    if (!room?.game) throw new Error("The game hasn't started");
    return room;
  }

  get seats(): Seat[] {
    return this.room.seats.map((s) => ({ name: s.name, computer: s.computer }));
  }

  get mySeat(): number {
    return this.room.mySeat;
  }

  get canPause(): boolean {
    return this.room.mySeat === this.room.hostSeat;
  }

  get canPlayAgain(): boolean {
    return this.canPause;
  }

  current(): PlayerView {
    return this.room.game!.view;
  }

  status(): ClientStatus {
    const game = this.room.game!;
    const at = (left: number | null) => (left === null ? null : this.connection.state.receivedAt + left);
    return {
      paused: game.paused,
      showingTrick: game.showingTrick,
      turnEndsAt: at(game.turnMsLeft),
      nextHandAt: at(game.nextHandMsLeft),
      away: game.away,
      playedFor: game.playedFor,
      ready: game.ready,
    };
  }

  subscribe(listener: () => void): () => void {
    return this.connection.subscribe(() => {
      if (this.connection.state.room?.game) listener();
    });
  }

  send(action: Action): string | null {
    this.connection.send({ t: "move", action });
    return null;
  }

  nextHand(): void {
    this.connection.send({ t: "nextHand" });
  }

  pause(): void {
    this.connection.send({ t: "pause" });
  }

  resume(): void {
    this.connection.send({ t: "resume" });
  }

  react(reaction: Reaction): void {
    this.connection.send({ t: "react", reaction });
  }

  onReaction(listener: (seat: number, reaction: Reaction) => void): () => void {
    return this.connection.onReaction(listener);
  }
}
