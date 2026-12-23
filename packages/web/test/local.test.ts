import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlayerView } from "@weirdy/engine";
import { COMPUTER_NAMES, LocalGame } from "../src/game/local";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** Lets the computer players move until it's the person's turn or the hand is over. */
function runComputers(game: LocalGame) {
  for (let i = 0; i < 100; i++) {
    const v = game.current();
    if (v.turn === game.mySeat || v.turn === null) return v;
    vi.runOnlyPendingTimers();
  }
  throw new Error("The computer players didn't stop");
}

describe("a local game", () => {
  it("seats the person in seat 0 and computer players in the rest", () => {
    const game = new LocalGame({ players: 5, name: "Lee", seed: 1 });
    expect(game.seats).toEqual([
      { name: "Lee", computer: false },
      ...COMPUTER_NAMES.slice(0, 4).map((name) => ({ name, computer: true })),
    ]);
    game.close();
  });

  it("shows the person only their own view", () => {
    const game = new LocalGame({ players: 4, name: "Lee", seed: 1 });
    const v = game.current();
    expect(v.seat).toBe(0);
    expect(v).not.toHaveProperty("hands");
    game.close();
  });

  it("has computer players move on their own, after a wait, and never for the person", () => {
    const game = new LocalGame({ players: 4, name: "Lee", seed: 3, moveDelay: 500 });
    const first = game.current();
    if (first.turn !== 0) {
      vi.advanceTimersByTime(499);
      expect(game.current().bids).toHaveLength(0);
      vi.advanceTimersByTime(1);
      expect(game.current().bids).toHaveLength(1);
    }
    const v = runComputers(game);
    expect(v.turn).toBe(0);
    vi.advanceTimersByTime(60_000);
    expect(game.current().bids.some((b) => b.seat === 0)).toBe(false);
    game.close();
  });

  it("tells subscribers about every change", () => {
    const game = new LocalGame({ players: 3, name: "Lee", seed: 2 });
    const seen: PlayerView[] = [];
    game.subscribe((v) => seen.push(v));
    runComputers(game);
    game.send({ type: "bid", bid: 2 });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.at(-1)!.bids.some((b) => b.seat === 0 && b.bid === 2)).toBe(true);
    game.close();
  });

  it("refuses a move that isn't allowed, and says why", () => {
    const game = new LocalGame({ players: 3, name: "Lee", seed: 2 });
    runComputers(game);
    expect(game.send({ type: "bid", bid: 12 })).toBe("A bid must be a whole number from 0 to 11");
    expect(game.send({ type: "chooseTrump", suit: "hearts" })).toBe("It isn't time to choose trump");
    expect(game.send({ type: "bid", bid: 3 })).toBeNull();
    game.close();
  });

  it("takes 2 seconds for each computer player's move, and shows a finished trick 2 seconds", () => {
    const game = new LocalGame({ players: 3, name: "Lee", seed: 3 });
    expect(game["moveDelay"]).toBe(2000);
    expect(game["trickDelay"]).toBe(2000);
    game.close();
  });

  it("holds the computer players while paused, and gives them their full time after", () => {
    const game = new LocalGame({ players: 6, name: "Lee", seed: 7, moveDelay: 500 }); // Seat 1 bids first.
    const seen: boolean[] = [];
    game.subscribe(() => seen.push(game.isPaused()));
    expect(game.current().turn).not.toBe(0);
    vi.advanceTimersByTime(400);
    game.pause();
    expect(game.isPaused()).toBe(true);
    const before = game.current();
    vi.advanceTimersByTime(60_000);
    expect(game.current()).toEqual(before);

    game.resume();
    expect(game.isPaused()).toBe(false);
    vi.advanceTimersByTime(499);
    expect(game.current()).toEqual(before);
    vi.advanceTimersByTime(1);
    expect(game.current().bids).toHaveLength(before.bids.length + 1);
    // Subscribers heard about the pause and the resume.
    expect(seen.slice(0, 2)).toEqual([true, false]);
    game.close();
  });

  it("stays stopped once closed, even if resumed", () => {
    const game = new LocalGame({ players: 6, name: "Lee", seed: 4 });
    game.pause();
    game.close();
    game.resume();
    const before = game.current();
    vi.advanceTimersByTime(60_000);
    expect(game.current()).toEqual(before);
  });

  it("stops the computer players when closed", () => {
    const game = new LocalGame({ players: 6, name: "Lee", seed: 4 });
    const before = game.current();
    game.close();
    vi.advanceTimersByTime(60_000);
    expect(game.current()).toEqual(before);
  });

  it("plays a whole game to the end", () => {
    const game = new LocalGame({ players: 4, name: "Lee", seed: 5 });
    let hands = 0;
    for (;;) {
      const v = runComputers(game);
      if (v.phase === "gameOver") break;
      if (v.phase === "handOver") {
        hands++;
        game.nextHand();
        expect(game.current().handNumber).toBe(hands + 1);
        continue;
      }
      // The person plays their first legal move.
      expect(game.send(v.legalActions[0]!)).toBeNull();
    }
    expect(game.current().winner).not.toBeNull();
    game.nextHand(); // Does nothing once the game is over.
    expect(game.current().phase).toBe("gameOver");
    game.close();
  });

  it("only goes on to the next hand when the hand is over", () => {
    const game = new LocalGame({ players: 3, name: "Lee", seed: 6 });
    const before = game.current();
    game.nextHand();
    expect(game.current()).toEqual(before);
    game.close();
  });

});

/** Plays (the person's first legal move each time) until `done` says so. */
function playUntil(game: LocalGame, done: (game: LocalGame) => boolean) {
  for (let i = 0; i < 2000; i++) {
    if (done(game)) return;
    const v = game.current();
    if (game.isShowingTrick()) vi.runOnlyPendingTimers();
    else if (v.turn === 0) game.send(v.legalActions[0]!);
    else if (v.phase === "handOver") game.nextHand();
    else vi.runOnlyPendingTimers();
  }
  throw new Error("It didn't happen");
}

describe("a finished trick", () => {
  const computerToLead = (g: LocalGame) =>
    g.isShowingTrick() && g.current().phase === "playing" && g.current().turn !== 0;

  it("is shown for a moment before the next leader starts their move", () => {
    const game = new LocalGame({ players: 3, name: "Lee", seed: 7, moveDelay: 100, trickDelay: 1000 });
    playUntil(game, computerToLead);
    const seen: boolean[] = [];
    game.subscribe(() => seen.push(game.isShowingTrick()));
    vi.advanceTimersByTime(999);
    expect(game.isShowingTrick()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(game.isShowingTrick()).toBe(false);
    expect(seen).toEqual([false]); // Subscribers heard that it ended.
    // Then the leader takes its usual time.
    expect(game.current().currentTrick?.plays).toHaveLength(0);
    vi.advanceTimersByTime(99);
    expect(game.current().currentTrick?.plays).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(game.current().currentTrick?.plays).toHaveLength(1);
    game.close();
  });

  it("ends as soon as the person leads the next trick", () => {
    const game = new LocalGame({ players: 3, name: "Lee", seed: 7, trickDelay: 1000 });
    playUntil(game, (g) => g.isShowingTrick() && g.current().turn === 0);
    expect(game.send(game.current().legalActions[0]!)).toBeNull();
    expect(game.isShowingTrick()).toBe(false);
    game.close();
  });

  it("is shown after the last trick too, before the hand is over", () => {
    const game = new LocalGame({ players: 4, name: "Lee", seed: 7, trickDelay: 1000 });
    playUntil(game, (g) => g.current().phase === "handOver");
    expect(game.isShowingTrick()).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(game.isShowingTrick()).toBe(false);
    game.close();
  });

  it("is held while paused, and shown in full again after", () => {
    const game = new LocalGame({ players: 3, name: "Lee", seed: 7, trickDelay: 1000 });
    playUntil(game, computerToLead);
    vi.advanceTimersByTime(900);
    game.pause();
    vi.advanceTimersByTime(60_000);
    expect(game.isShowingTrick()).toBe(true);
    game.resume();
    vi.advanceTimersByTime(999);
    expect(game.isShowingTrick()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(game.isShowingTrick()).toBe(false);
    game.close();
  });

  it("isn't shown before any trick is played", () => {
    const game = new LocalGame({ players: 3, name: "Lee", seed: 7 });
    expect(game.isShowingTrick()).toBe(false);
    game.close();
  });
});
