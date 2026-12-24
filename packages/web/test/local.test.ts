// The practice game. Its timing comes from the shared table module, which has its own tests
// (packages/table); these check how the practice game uses it.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COMPUTER_NAMES, LocalGame } from "../src/game/local";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** Lets the computer players move until it's the person's turn or the hand is over. */
function runComputers(game: LocalGame) {
  for (let i = 0; i < 200; i++) {
    const v = game.current();
    if ((v.turn === game.mySeat || v.turn === null) && !game.status().showingTrick) return v;
    vi.runOnlyPendingTimers();
  }
  throw new Error("The computer players didn't stop");
}

describe("a practice game", () => {
  it("seats the person in seat 0 and computer players in the rest", () => {
    const game = new LocalGame({ players: 5, name: "Lee", seed: 1 });
    expect(game.seats).toEqual([
      { name: "Lee", computer: false },
      ...COMPUTER_NAMES.slice(0, 4).map((name) => ({ name, computer: true })),
    ]);
    expect(game).toMatchObject({ mySeat: 0, canPause: true, canPlayAgain: true, online: false });
    game.close();
  });

  it("shows the person only their own view", () => {
    const game = new LocalGame({ players: 4, name: "Lee", seed: 1 });
    const v = game.current();
    expect(v.seat).toBe(0);
    expect(v).not.toHaveProperty("hands");
    game.close();
  });

  it("gives computer players 2 seconds a move, and the person all the time they want", () => {
    const game = new LocalGame({ players: 4, name: "Lee", seed: 8 }); // Seat 1 bids first.
    expect(game.current().turn).toBe(1);
    vi.advanceTimersByTime(1999);
    expect(game.current().bids).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(game.current().bids).toHaveLength(1);
    runComputers(game);
    expect(game.status().turnEndsAt).toBeNull();
    vi.advanceTimersByTime(600_000);
    expect(game.current().bids.some((b) => b.seat === 0)).toBe(false);
    game.close();
  });

  it("tells subscribers about every change", () => {
    const game = new LocalGame({ players: 3, name: "Lee", seed: 2 });
    let changes = 0;
    game.subscribe(() => changes++);
    runComputers(game);
    const before = changes;
    expect(game.send({ type: "bid", bid: 2 })).toBeNull();
    expect(changes).toBe(before + 1);
    game.close();
  });

  it("refuses a move that isn't allowed, and says why", () => {
    const game = new LocalGame({ players: 3, name: "Lee", seed: 2 });
    runComputers(game);
    expect(game.send({ type: "bid", bid: 12 })).toBe("A bid must be a whole number from 0 to 11");
    expect(game.send({ type: "chooseTrump", suit: "hearts" })).toBe("It isn't time to choose trump");
    game.close();
  });

  it("pauses and resumes", () => {
    const game = new LocalGame({ players: 6, name: "Lee", seed: 7 }); // Seat 1 bids first.
    game.pause();
    vi.advanceTimersByTime(60_000);
    expect(game.current().bids).toHaveLength(0);
    expect(game.status().paused).toBe(true);
    game.resume();
    vi.advanceTimersByTime(2000);
    expect(game.current().bids).toHaveLength(1);
    game.close();
  });

  it("stops when closed", () => {
    const game = new LocalGame({ players: 6, name: "Lee", seed: 7 });
    const before = game.current();
    game.close();
    vi.advanceTimersByTime(60_000);
    expect(game.current()).toEqual(before);
  });

  it("plays a whole game to the end, the next hand starting when the person is ready", () => {
    const game = new LocalGame({ players: 4, name: "Lee", seed: 5 });
    let hands = 1;
    for (;;) {
      const v = runComputers(game);
      if (v.phase === "gameOver") break;
      if (v.phase === "handOver") {
        expect(game.status().nextHandAt).toBeNull(); // It waits for the person.
        game.nextHand();
        hands++;
        expect(game.current().handNumber).toBe(hands);
        continue;
      }
      expect(game.send(v.legalActions[0]!)).toBeNull();
    }
    expect(game.current().winner).not.toBeNull();
    game.close();
  });
});
