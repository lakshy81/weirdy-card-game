import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newGame } from "@weirdy/engine";
import { MAX_PLAY_DELAY, Table } from "../src";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** Seeds where, with this many players, seat 1 bids first (seat 0 deals). */
function seedWhereSeat1BidsFirst(players: number): number {
  for (let seed = 0; ; seed++) if (newGame(players, { seed }).dealer === 0) return seed;
}

/** Seeds where seat 0 bids first. */
function seedWhereSeat0BidsFirst(players: number): number {
  for (let seed = 0; ; seed++) if (newGame(players, { seed }).dealer === players - 1) return seed;
}

describe("computer players", () => {
  it("move on their own after their delay, and never for a person without a time limit", () => {
    const table = new Table({ computers: [false, true, true, true], seed: seedWhereSeat1BidsFirst(4), moveDelay: 500 });
    vi.advanceTimersByTime(499);
    expect(table.state.bids).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(table.state.bids).toHaveLength(1);
    vi.advanceTimersByTime(10_000);
    expect(table.state.turn).toBe(0);
    vi.advanceTimersByTime(600_000);
    expect(table.state.turn).toBe(0);
    expect(table.status().turnEndsAt).toBeNull();
    table.close();
  });

  it("can't be moved for by a person", () => {
    const table = new Table({ computers: [false, true, true], seed: seedWhereSeat1BidsFirst(3) });
    expect(table.move(1, { type: "bid", bid: 2 })).toBe("That seat is a computer player");
    table.close();
  });
});

describe("the turn timer", () => {
  it("gives a person their time, then a computer player moves for them, marked as played for them", () => {
    const table = new Table({ computers: [false, false, true], seed: seedWhereSeat0BidsFirst(3), turnLimit: 60_000 });
    expect(table.state.turn).toBe(0);
    expect(table.status().turnEndsAt).toBe(Date.now() + 60_000);
    vi.advanceTimersByTime(59_999);
    expect(table.state.bids).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(table.state.bids).toHaveLength(1);
    expect(table.status().playedFor).toEqual([0]);
    // The next person gets their own full minute.
    expect(table.state.turn).toBe(1);
    expect(table.status().turnEndsAt).toBe(Date.now() + 60_000);
    table.close();
  });

  it("stops when the person moves, and their own move clears the mark", () => {
    const table = new Table({ computers: [false, false, true], seed: seedWhereSeat0BidsFirst(3), turnLimit: 1000 });
    vi.advanceTimersByTime(1000); // Seat 0 is moved for.
    vi.advanceTimersByTime(500);
    expect(table.move(1, { type: "bid", bid: 1 })).toBeNull();
    expect(table.status().playedFor).toEqual([0]);
    vi.advanceTimersByTime(2000); // The computer in seat 2 bids; seat 0 chooses trump or plays next.
    while (table.state.turn !== 0) vi.advanceTimersByTime(100);
    const action = table.view(0).legalActions[0]!;
    expect(table.status().playedFor).toContain(0);
    expect(table.move(0, action)).toBeNull();
    expect(table.status().playedFor).not.toContain(0);
    table.close();
  });

  it("moves for an away person at once on later turns, until they come back", () => {
    const table = new Table({
      computers: [false, true, true],
      seed: seedWhereSeat0BidsFirst(3),
      turnLimit: 60_000,
      moveDelay: 100,
    });
    table.setAway(0, true);
    // Their first turn while away still gets the full minute, in case they come straight back.
    vi.advanceTimersByTime(59_999);
    expect(table.state.bids).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(table.state.bids).toHaveLength(1);

    // Later turns are moved for them after the usual computer delay.
    while (table.state.turn !== 0) vi.advanceTimersByTime(100);
    expect(table.status().turnEndsAt).toBeNull();
    const before = table.state;
    vi.advanceTimersByTime(100);
    expect(table.state).not.toBe(before);

    // Back again: their next turn has the full minute again.
    table.setAway(0, false);
    while (table.state.turn !== 0 || table.status().showingTrick) vi.advanceTimersByTime(100);
    expect(table.status().turnEndsAt).toBe(Date.now() + 60_000);
    table.close();
  });

  it("gives a person who comes back on their own turn the full time again", () => {
    const table = new Table({ computers: [false, true, true], seed: seedWhereSeat0BidsFirst(3), turnLimit: 10_000 });
    table.setAway(0, true);
    vi.advanceTimersByTime(8000);
    table.setAway(0, false);
    expect(table.status().turnEndsAt).toBe(Date.now() + 10_000);
    vi.advanceTimersByTime(9999);
    expect(table.state.bids).toHaveLength(0);
    table.close();
  });
});

describe("pause", () => {
  it("stops every clock, and resume starts the current one again from the full time", () => {
    const table = new Table({ computers: [false, true, true], seed: seedWhereSeat0BidsFirst(3), turnLimit: 60_000 });
    vi.advanceTimersByTime(50_000);
    table.pause();
    expect(table.status()).toMatchObject({ paused: true, turnEndsAt: null });
    vi.advanceTimersByTime(600_000);
    expect(table.state.bids).toHaveLength(0);
    table.resume();
    expect(table.status()).toMatchObject({ paused: false, turnEndsAt: Date.now() + 60_000 });
    vi.advanceTimersByTime(59_999);
    expect(table.state.bids).toHaveLength(0);
    table.close();
  });

  it("still lets people move", () => {
    const table = new Table({ computers: [false, true, true], seed: seedWhereSeat0BidsFirst(3), moveDelay: 100 });
    table.pause();
    expect(table.move(0, { type: "bid", bid: 2 })).toBeNull();
    vi.advanceTimersByTime(10_000);
    expect(table.state.bids).toHaveLength(1); // The computer players wait.
    table.close();
  });

  it("tells subscribers", () => {
    const table = new Table({ computers: [false, true, true], seed: 1 });
    const seen: boolean[] = [];
    table.subscribe(() => seen.push(table.status().paused));
    table.pause();
    table.resume();
    expect(seen).toEqual([true, false]);
    table.close();
  });
});

/** Plays (each person's first legal move) until `done` says so. */
function playUntil(table: Table, done: () => boolean) {
  for (let i = 0; i < 5000; i++) {
    if (done()) return;
    const turn = table.state.turn;
    if (turn !== null && !table.isComputer(turn) && !table.status().showingTrick) {
      table.move(turn, table.view(turn).legalActions[0]!);
    } else if (table.state.phase === "handOver" && !table.status().showingTrick) {
      for (let seat = 0; seat < table.playerCount; seat++) table.nextHand(seat);
    } else {
      vi.runOnlyPendingTimers();
    }
  }
  throw new Error("It didn't happen");
}

describe("a finished trick", () => {
  const computerToLead = (table: Table) => () =>
    table.status().showingTrick && table.state.phase === "playing" && table.isComputer(table.state.turn!);

  it("is shown for a moment, then the next leader takes their usual time", () => {
    const table = new Table({ computers: [false, true, true], seed: 7, moveDelay: 100, trickDelay: 1000 });
    playUntil(table, computerToLead(table));
    vi.advanceTimersByTime(999);
    expect(table.status().showingTrick).toBe(true);
    vi.advanceTimersByTime(1);
    expect(table.status().showingTrick).toBe(false);
    vi.advanceTimersByTime(99);
    expect(table.state.currentTrick?.plays).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(table.state.currentTrick?.plays).toHaveLength(1);
    table.close();
  });

  it("is followed by the leader's usual time, then quicker cards from the other computer players", () => {
    const table = new Table({ computers: [false, true, true, true], seed: 7, moveDelay: 2000, trickDelay: 1000 });
    playUntil(table, () => table.status().showingTrick && table.state.phase === "playing" && table.state.turn === 1);
    vi.advanceTimersByTime(1000 + 1999);
    expect(table.state.currentTrick?.plays).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(table.state.currentTrick?.plays).toHaveLength(1);
    vi.advanceTimersByTime(MAX_PLAY_DELAY - 1);
    expect(table.state.currentTrick?.plays).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(table.state.currentTrick?.plays).toHaveLength(2);
    table.close();
  });

  it("holds a person's turn clock until it's over", () => {
    const table = new Table({ computers: [false, true, true], seed: 7, trickDelay: 1000, turnLimit: 5000 });
    playUntil(table, () => table.status().showingTrick && table.state.turn === 0);
    expect(table.status().turnEndsAt).toBeNull();
    vi.advanceTimersByTime(1000);
    expect(table.status().turnEndsAt).toBe(Date.now() + 5000);
    table.close();
  });

  it("ends as soon as the person leads", () => {
    const table = new Table({ computers: [false, true, true], seed: 7, trickDelay: 1000 });
    playUntil(table, () => table.status().showingTrick && table.state.turn === 0);
    expect(table.move(0, table.view(0).legalActions[0]!)).toBeNull();
    expect(table.status().showingTrick).toBe(false);
    table.close();
  });

  it("is shown after the last trick too, and held while paused", () => {
    const table = new Table({ computers: [false, true, true, true], seed: 7, trickDelay: 1000 });
    playUntil(table, () => table.state.phase === "handOver");
    expect(table.status().showingTrick).toBe(true);
    table.pause();
    vi.advanceTimersByTime(60_000);
    expect(table.status().showingTrick).toBe(true);
    table.resume();
    vi.advanceTimersByTime(1000);
    expect(table.status().showingTrick).toBe(false);
    table.close();
  });
});

describe("the next hand", () => {
  it("starts when every person present is ready", () => {
    const table = new Table({ computers: [false, false, true], seed: 3, trickDelay: 10 });
    playUntil(table, () => table.state.phase === "handOver" && !table.status().showingTrick);
    table.nextHand(0);
    expect(table.status().ready).toEqual([0]);
    expect(table.state.handNumber).toBe(1);
    table.nextHand(1);
    expect(table.state.handNumber).toBe(2);
    expect(table.status().ready).toEqual([]);
    table.close();
  });

  it("doesn't wait for people who are away", () => {
    const table = new Table({ computers: [false, false, true], seed: 3, trickDelay: 10 });
    playUntil(table, () => table.state.phase === "handOver" && !table.status().showingTrick);
    table.nextHand(0);
    table.setAway(1, true);
    expect(table.state.handNumber).toBe(2);
    table.close();
  });

  it("starts on its own after a while, if set to", () => {
    const table = new Table({ computers: [false, false, true], seed: 3, trickDelay: 10, nextHandDelay: 20_000 });
    playUntil(table, () => table.state.phase === "handOver" && !table.status().showingTrick);
    expect(table.status().nextHandAt).toBe(Date.now() + 20_000);
    vi.advanceTimersByTime(19_999);
    expect(table.state.handNumber).toBe(1);
    vi.advanceTimersByTime(1);
    expect(table.state.handNumber).toBe(2);
    table.close();
  });

  it("can't be asked for before the hand is over", () => {
    const table = new Table({ computers: [false, true, true], seed: 3 });
    table.nextHand(0);
    expect(table.state.handNumber).toBe(1);
    expect(table.status().ready).toEqual([]);
    table.close();
  });
});

describe("a whole game", () => {
  it("plays to the end between people who always run out of time and computer players", () => {
    const table = new Table({
      computers: [false, true, false, true],
      seed: 9,
      moveDelay: 10,
      trickDelay: 10,
      turnLimit: 50,
      nextHandDelay: 100,
    });
    for (let i = 0; i < 100_000 && table.state.phase !== "gameOver"; i++) vi.runOnlyPendingTimers();
    expect(table.state.phase).toBe("gameOver");
    expect(table.state.winner).not.toBeNull();
    table.close();
  });
});

describe("closing", () => {
  it("stops everything, even a later resume", () => {
    const table = new Table({ computers: [false, true, true], seed: seedWhereSeat1BidsFirst(3) });
    table.pause();
    table.close();
    table.resume();
    vi.advanceTimersByTime(600_000);
    expect(table.state.bids).toHaveLength(0);
    expect(table.move(0, { type: "bid", bid: 1 })).toBe("The game has ended");
  });
});
