/// <reference types="node" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RoomState, ServerMessage } from "@weirdy/protocol";
import { type Connection, IDLE_ROOM_LIMIT, type Room, Rooms } from "../src/rooms";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** A stand-in for a device, keeping what it was sent. */
class Device implements Connection {
  messages: ServerMessage[] = [];
  send(message: ServerMessage) {
    this.messages.push(message);
  }
  /** The latest room state it was sent. */
  get room(): RoomState {
    const last = this.messages.findLast((m) => m.t === "room");
    if (!last || last.t !== "room") throw new Error("No room state");
    return last.room;
  }
  get key(): string {
    const joined = this.messages.find((m) => m.t === "joined");
    if (!joined || joined.t !== "joined") throw new Error("Not joined");
    return joined.key;
  }
  errors(): string[] {
    return this.messages.flatMap((m) => (m.t === "error" ? [m.message] : []));
  }
}

const settings = { moveDelay: 100, trickDelay: 100, turnLimit: 60_000, nextHandDelay: 30_000 };

function roomWith(...names: string[]): { rooms: Rooms; room: Room; devices: Device[] } {
  const rooms = new Rooms(settings);
  const devices = names.map(() => new Device());
  const room = rooms.create(names[0]!, devices[0]!) as Room;
  names.slice(1).forEach((name, i) => expect(room.join(name, devices[i + 1]!)).toBeNull());
  return { rooms, room, devices };
}

describe("creating and joining a room", () => {
  it("gives the creator seat 0 and a 4-letter code, and makes them the host", () => {
    const { room, devices } = roomWith("Lee");
    expect(room.code).toMatch(/^[A-HJ-NP-Z2-9]{4}$/);
    expect(devices[0]!.messages[0]).toEqual({ t: "joined", code: room.code, seat: 0, key: devices[0]!.key });
    expect(devices[0]!.room).toMatchObject({ code: room.code, mySeat: 0, hostSeat: 0, game: null });
  });

  it("seats people in the order they join, and tells everyone", () => {
    const { devices } = roomWith("Lee", "Sam", "Kai");
    expect(devices[0]!.room.seats.map((s) => s.name)).toEqual(["Lee", "Sam", "Kai"]);
    expect(devices[2]!.room.mySeat).toBe(2);
  });

  it("gives every seat a different key", () => {
    const { devices } = roomWith("Lee", "Sam", "Kai");
    expect(new Set(devices.map((d) => d.key)).size).toBe(3);
  });

  it("holds at most 6, and no one new once the game has started", () => {
    const { room } = roomWith("A", "B", "C", "D", "E", "F");
    expect(room.join("G", new Device())).toBe("This game is full (6 players).");
    const other = roomWith("A", "B", "C");
    other.room.handle(other.devices[0]!, { t: "start" });
    expect(other.room.join("D", new Device())).toBe("This game has already started.");
  });

  it("makes different codes for different rooms", () => {
    const rooms = new Rooms(settings);
    const codes = new Set(Array.from({ length: 50 }, () => (rooms.create("X", new Device()) as Room).code));
    expect(codes.size).toBe(50);
  });

  it("refuses new rooms when the server has too many", () => {
    const rooms = new Rooms(settings, 2);
    rooms.create("A", new Device());
    rooms.create("B", new Device());
    expect(rooms.create("C", new Device())).toMatch(/too many games/);
  });
});

describe("the host before the game", () => {
  it("adds and removes computer players, and starts with 3 to 6 players", () => {
    const { room, devices } = roomWith("Lee", "Sam");
    const host = devices[0]!;
    room.handle(host, { t: "start" });
    expect(host.errors()).toEqual(["A game needs at least 3 players."]);
    room.handle(host, { t: "addComputer" });
    room.handle(host, { t: "addComputer" });
    expect(host.room.seats).toEqual([
      { name: "Lee", computer: false, connected: true },
      { name: "Sam", computer: false, connected: true },
      { name: "Ada", computer: true, connected: true },
      { name: "Bo", computer: true, connected: true },
    ]);
    room.handle(host, { t: "removeSeat", seat: 2 });
    expect(host.room.seats.map((s) => s.name)).toEqual(["Lee", "Sam", "Bo"]);
    room.handle(host, { t: "start" });
    expect(host.room.game?.view.hand).toHaveLength(11);
    expect(devices[1]!.room.game?.view.seat).toBe(1);
  });

  it("chooses how well the computer players play, until the game starts", () => {
    const { room, devices } = roomWith("Lee", "Sam", "Kai");
    const [host, guest] = [devices[0]!, devices[1]!];
    expect(guest.room.level).toBe("standard");
    room.handle(host, { t: "setLevel", level: "strong" });
    expect(guest.room.level).toBe("strong");
    room.handle(host, { t: "start" });
    room.handle(host, { t: "setLevel", level: "standard" });
    expect(host.errors()).toEqual(["The game has started."]);
    expect(guest.room.level).toBe("strong");
  });

  it("is the only one who can do those things", () => {
    const { room, devices } = roomWith("Lee", "Sam", "Kai");
    const guest = devices[1]!;
    for (const t of ["addComputer", "start", "pause", "resume", "playAgain"] as const) room.handle(guest, { t });
    room.handle(guest, { t: "removeSeat", seat: 2 });
    room.handle(guest, { t: "setLevel", level: "strong" });
    expect(guest.errors()).toEqual(Array(7).fill("Only the player who created the game can do that."));
    expect(devices[0]!.room.game).toBeNull();
  });

  it("can't remove people who are still connected, or themselves", () => {
    const { room, devices } = roomWith("Lee", "Sam");
    room.handle(devices[0]!, { t: "removeSeat", seat: 1 });
    room.handle(devices[0]!, { t: "removeSeat", seat: 0 });
    expect(devices[0]!.room.seats).toHaveLength(2);
    expect(devices[0]!.errors()).toHaveLength(2);
  });

  it("passes on the host's role when the host leaves before the game", () => {
    const { room, devices } = roomWith("Lee", "Sam");
    room.handle(devices[0]!, { t: "leave" });
    expect(devices[1]!.room).toMatchObject({ hostSeat: 0, mySeat: 0 });
    expect(devices[1]!.room.seats.map((s) => s.name)).toEqual(["Sam"]);
  });
});

describe("during the game", () => {
  function started() {
    const setup = roomWith("Lee", "Sam");
    setup.room.handle(setup.devices[0]!, { t: "addComputer" });
    setup.room.handle(setup.devices[0]!, { t: "start" });
    return setup;
  }

  it("sends each person only their own cards", () => {
    const { devices } = started();
    const [lee, sam] = devices.map((d) => d.room.game!.view);
    expect(lee!.hand).not.toEqual(sam!.hand);
    expect(JSON.stringify(devices[0]!.messages)).not.toContain(JSON.stringify(sam!.hand[0]));
  });

  it("makes moves for the seat whose device sent them, and says why one isn't allowed", () => {
    const { room, devices } = started();
    const turn = devices[0]!.room.game!.view.turn!;
    const other = turn === 0 ? 1 : 0;
    if (turn !== 2) {
      room.handle(devices[other]!, { t: "move", action: { type: "bid", bid: 1 } });
      expect(devices[other]!.errors()).toEqual(["It isn't your turn"]);
      room.handle(devices[turn]!, { t: "move", action: { type: "bid", bid: 1 } });
      expect(devices[other]!.room.game!.view.bids).toEqual([{ seat: turn, bid: 1 }]);
    }
  });

  it("marks a person away when their device goes, and gives their seat back with its key", () => {
    const { room, devices } = started();
    room.disconnect(devices[1]!);
    expect(devices[0]!.room.seats[1]!.connected).toBe(false);
    expect(devices[0]!.room.game!.away).toEqual([1]);

    const again = new Device();
    expect(room.rejoin("wrong-key-wrong-key", again)).toBe("Your seat in this game wasn't found.");
    expect(room.rejoin(devices[1]!.key, again)).toBeNull();
    expect(again.messages[0]).toMatchObject({ t: "joined", seat: 1 });
    expect(again.room.game!.view.hand).toEqual(devices[1]!.room.game!.view.hand);
    expect(devices[0]!.room.game!.away).toEqual([]);
  });

  it("lets only the host pause, and tells everyone", () => {
    const { room, devices } = started();
    room.handle(devices[0]!, { t: "pause" });
    expect(devices[1]!.room.game!.paused).toBe(true);
    room.handle(devices[0]!, { t: "resume" });
    expect(devices[1]!.room.game!.paused).toBe(false);
  });

  it("shows how long the current person has left", () => {
    const { devices } = started();
    const game = devices[0]!.room.game!;
    if (game.view.turn !== 2) expect(game.turnMsLeft).toBe(60_000);
  });

  it("passes reactions to everyone, at most one every 2 seconds from each player", () => {
    const { room, devices } = started();
    room.handle(devices[1]!, { t: "react", reaction: "ghost" });
    room.handle(devices[1]!, { t: "react", reaction: "party" });
    const seen = (d: (typeof devices)[number]) => d.messages.filter((m) => m.t === "reaction");
    expect(seen(devices[0]!)).toEqual([{ t: "reaction", seat: 1, reaction: "ghost" }]);
    vi.advanceTimersByTime(2000);
    room.handle(devices[1]!, { t: "react", reaction: "party" });
    expect(seen(devices[0]!)).toHaveLength(2);
  });

  it("plays to the end with computer players moving for people who don't, and the host can play again", () => {
    const { room, devices } = started();
    for (let i = 0; i < 100_000 && devices[0]!.room.game!.view.phase !== "gameOver"; i++) vi.runOnlyPendingTimers();
    expect(devices[0]!.room.game!.view.phase).toBe("gameOver");
    expect(devices[0]!.room.game!.playedFor.length).toBeGreaterThan(0);
    room.handle(devices[1]!, { t: "playAgain" });
    expect(devices[1]!.errors()).toContain("Only the player who created the game can do that.");
    room.handle(devices[0]!, { t: "playAgain" });
    expect(devices[0]!.room.game!.view).toMatchObject({ phase: "bidding", handNumber: 1, scores: [0, 0, 0] });
  });

  it("refuses joining another game from the same device", () => {
    const { room, devices } = started();
    room.handle(devices[0]!, { t: "create", name: "Lee" });
    expect(devices[0]!.errors()).toEqual(["You're already in a game."]);
  });
});

describe("rooms no one uses", () => {
  it("are removed after a while with no one connected", () => {
    const { rooms, room, devices } = roomWith("Lee");
    room.disconnect(devices[0]!);
    rooms.sweep(Date.now() + IDLE_ROOM_LIMIT - 1);
    expect(rooms.size).toBe(1);
    rooms.sweep(Date.now() + IDLE_ROOM_LIMIT + 1);
    expect(rooms.size).toBe(0);
  });

  it("are kept while someone is connected", () => {
    const { rooms } = roomWith("Lee");
    rooms.sweep(Date.now() + IDLE_ROOM_LIMIT * 10);
    expect(rooms.size).toBe(1);
  });
});

describe("limits per address", () => {
  it("allows only so many rooms at once from one address, and frees one when it's abandoned", () => {
    const rooms = new Rooms(settings, 100, { rooms: 2, roomsPerMinute: 10 });
    const host = new Device();
    const first = rooms.create("A", host, "1.2.3.4") as Room;
    expect(rooms.create("B", new Device(), "1.2.3.4")).not.toBeTypeOf("string");
    expect(rooms.create("C", new Device(), "1.2.3.4")).toMatch(/Too many games are open from your network/);
    // Another address isn't affected.
    expect(rooms.create("D", new Device(), "5.6.7.8")).not.toBeTypeOf("string");
    // The only person leaves the first room before the game: it's removed, and a new one can be made.
    first.handle(host, { t: "leave" });
    rooms.removeIfAbandoned(first);
    expect(rooms.get(first.code)).toBeUndefined();
    expect(rooms.create("E", new Device(), "1.2.3.4")).not.toBeTypeOf("string");
  });

  it("allows only so many new rooms a minute from one address", () => {
    const rooms = new Rooms(settings, 100, { rooms: 10, roomsPerMinute: 2 });
    rooms.create("A", new Device(), "1.2.3.4");
    rooms.create("B", new Device(), "1.2.3.4");
    expect(rooms.create("C", new Device(), "1.2.3.4")).toMatch(/Try again in a minute/);
    vi.advanceTimersByTime(60_000);
    expect(rooms.create("C", new Device(), "1.2.3.4")).not.toBeTypeOf("string");
  });

  it("has no limits per address unless given them", () => {
    const rooms = new Rooms(settings);
    for (let i = 0; i < 20; i++) expect(rooms.create("A", new Device(), "1.2.3.4")).not.toBeTypeOf("string");
  });
});

describe("abandoned rooms", () => {
  function startedWithTwo() {
    const { rooms, room, devices } = roomWith("Lee", "Sam");
    room.handle(devices[0]!, { t: "addComputer" });
    room.handle(devices[0]!, { t: "start" });
    return { rooms, room, devices };
  }

  it("are removed once every person has chosen to leave the game", () => {
    const { rooms, room, devices } = startedWithTwo();
    room.handle(devices[0]!, { t: "leave" });
    rooms.removeIfAbandoned(room);
    expect(rooms.size).toBe(1);
    room.handle(devices[1]!, { t: "leave" });
    rooms.removeIfAbandoned(room);
    expect(rooms.size).toBe(0);
  });

  it("are kept while someone has only lost their connection, since they may come back", () => {
    const { rooms, room, devices } = startedWithTwo();
    room.handle(devices[0]!, { t: "leave" });
    room.disconnect(devices[1]!);
    rooms.removeIfAbandoned(room);
    expect(rooms.size).toBe(1);
  });

  it("aren't abandoned by someone who left and came back", () => {
    const { rooms, room, devices } = startedWithTwo();
    const key = devices[0]!.key;
    room.handle(devices[0]!, { t: "leave" });
    room.rejoin(key, new Device());
    room.handle(devices[1]!, { t: "leave" });
    rooms.removeIfAbandoned(room);
    expect(rooms.size).toBe(1);
  });
});
