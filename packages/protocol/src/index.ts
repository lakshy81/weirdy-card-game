// The messages between a player's device and the game server, sent as JSON over a WebSocket.
// Everything a device sends is checked here before the server acts on it.

import { LEVELS, type Level } from "@weirdy/bots";

export { LEVELS, type Level };
import { type Action, MAX_BID, type PlayerView, SUITS, type Suit } from "@weirdy/engine";

// Names and room codes

export const NAME_MAX_LENGTH = 20;

/**
 * A name as typed, made safe to show: invisible control and direction characters removed,
 * spaces tidied, at most 20 characters. Null if nothing is left.
 */
export function cleanName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw
    .normalize("NFC")
    // Control characters, and the characters that reverse the direction of text.
    .replace(/[\p{Cc}\u202A-\u202E\u2066-\u2069\u200E\u200F]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  const characters = [...cleaned].slice(0, NAME_MAX_LENGTH).join("").trim();
  return characters.length > 0 ? characters : null;
}

/** Room codes avoid letters and digits that look alike (I and 1, O and 0). */
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 4;

/** A room code as typed, in capitals without spaces, or null if it can't be one. */
export function cleanCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const code = raw.replace(/\s+/g, "").toUpperCase();
  if (code.length !== CODE_LENGTH) return null;
  return [...code].every((c) => CODE_ALPHABET.includes(c)) ? code : null;
}

// Reactions

/** The emoji players can react with. Only these can be sent. */
export const REACTIONS = {
  ghost: "👻",
  exploding: "🤯",
  laughing: "😂",
  surprised: "😮",
  grimacing: "😬",
  clapping: "👏",
  party: "🎉",
  monkey: "🙈",
} as const;
export type Reaction = keyof typeof REACTIONS;
export const REACTION_NAMES = Object.keys(REACTIONS) as Reaction[];

// From a device to the server

export type ClientMessage =
  | { t: "create"; name: string }
  | { t: "join"; code: string; name: string }
  | { t: "rejoin"; code: string; key: string }
  | { t: "addComputer" }
  | { t: "removeSeat"; seat: number }
  /** The host chooses how well the computer players play, before the game starts. */
  | { t: "setLevel"; level: Level }
  | { t: "start" }
  | { t: "leave" }
  | { t: "move"; action: Action }
  | { t: "nextHand" }
  | { t: "pause" }
  | { t: "resume" }
  | { t: "playAgain" }
  | { t: "react"; reaction: Reaction }
  /** Nothing to do: sent every few minutes so a host that sleeps when idle keeps the game going. */
  | { t: "ping" };

/** How often an open page sends a ping, in milliseconds (the host sleeps after 15 minutes). */
export const PING_INTERVAL = 4 * 60 * 1000;

/** The largest message a device may send, in bytes. */
export const MAX_MESSAGE_BYTES = 1024;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function parseAction(raw: unknown): Action | null {
  if (!isObject(raw)) return null;
  switch (raw.type) {
    case "bid":
      return Number.isInteger(raw.bid) && (raw.bid as number) >= 0 && (raw.bid as number) <= MAX_BID
        ? { type: "bid", bid: raw.bid as number }
        : null;
    case "chooseTrump":
      return (SUITS as readonly unknown[]).includes(raw.suit) ? { type: "chooseTrump", suit: raw.suit as Suit } : null;
    case "play":
      return typeof raw.card === "string" && raw.card.length <= 20 ? { type: "play", card: raw.card } : null;
    default:
      return null;
  }
}

/** A message from a device, checked; null if it isn't a valid one. */
export function parseClientMessage(text: string): ClientMessage | null {
  if (text.length > MAX_MESSAGE_BYTES) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(raw)) return null;
  switch (raw.t) {
    case "create": {
      const name = cleanName(raw.name);
      return name ? { t: "create", name } : null;
    }
    case "join": {
      const name = cleanName(raw.name);
      const code = cleanCode(raw.code);
      return name && code ? { t: "join", code, name } : null;
    }
    case "rejoin": {
      const code = cleanCode(raw.code);
      const key = typeof raw.key === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(raw.key) ? raw.key : null;
      return code && key ? { t: "rejoin", code, key } : null;
    }
    case "removeSeat":
      return Number.isInteger(raw.seat) ? { t: "removeSeat", seat: raw.seat as number } : null;
    case "setLevel":
      return LEVELS.includes(raw.level as Level) ? { t: "setLevel", level: raw.level as Level } : null;
    case "move": {
      const action = parseAction(raw.action);
      return action ? { t: "move", action } : null;
    }
    case "react":
      return REACTION_NAMES.includes(raw.reaction as Reaction) ? { t: "react", reaction: raw.reaction as Reaction } : null;
    case "addComputer":
    case "start":
    case "leave":
    case "nextHand":
    case "pause":
    case "resume":
    case "playAgain":
    case "ping":
      return { t: raw.t };
    default:
      return null;
  }
}

// From the server to a device

export interface SeatInfo {
  name: string;
  computer: boolean;
  /** For a person: whether their device is connected. */
  connected: boolean;
}

/** The game as one player sees it, with the table's timing. */
export interface GameSnapshot {
  view: PlayerView;
  paused: boolean;
  showingTrick: boolean;
  /** Milliseconds left in the current person's turn when this was sent, or null. */
  turnMsLeft: number | null;
  /** Milliseconds until the next hand starts on its own when this was sent, or null. */
  nextHandMsLeft: number | null;
  away: number[];
  playedFor: number[];
  ready: number[];
}

export interface RoomState {
  code: string;
  mySeat: number;
  hostSeat: number;
  seats: SeatInfo[];
  /** How well the computer players play. */
  level: Level;
  /** Null before the host starts the game. */
  game: GameSnapshot | null;
}

export type ServerMessage =
  /** You have a seat in a room. Keep the key to get the seat back after a dropped connection. */
  | { t: "joined"; code: string; seat: number; key: string }
  | { t: "room"; room: RoomState }
  | { t: "reaction"; seat: number; reaction: Reaction }
  /**
   * Something you asked for can't be done. `fatal` means go back to the start; `gone` means the
   * game or seat no longer exists, so its key can be forgotten.
   */
  | { t: "error"; message: string; fatal?: boolean; gone?: boolean };
