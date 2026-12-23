import { describe, expect, it } from "vitest";
import { type GameState, cardId, legalActions, newGame, startNextHand, view } from "../src";
import { must } from "./helpers";

/** Every state of one game with seeded first moves, a hand and a half long. */
function statesOfAGame(players: number, seed: number): GameState[] {
  const states: GameState[] = [];
  let s = newGame(players, { seed });
  while (states.length < 200 && s.phase !== "gameOver") {
    states.push(s);
    if (s.phase === "handOver") s = startNextHand(s);
    else s = must(s, s.turn!, legalActions(s, s.turn!)[s.phase === "bidding" ? 2 : 0]!);
  }
  return states;
}

describe("what each player sees", () => {
  it.each([3, 4, 5, 6])("never includes other players' cards or the cards set aside (%i players)", (players) => {
    for (const state of statesOfAGame(players, players * 100)) {
      for (let seat = 0; seat < players; seat++) {
        const seen = JSON.stringify(view(state, seat));
        const hidden = [...state.hands.filter((_, s) => s !== seat).flat(), ...state.setAside];
        for (const card of hidden) {
          // Neither the card itself, nor its id.
          expect(seen).not.toContain(JSON.stringify(card));
          expect(seen).not.toContain(cardId(card));
        }
        expect(seen).not.toContain('"rng"');
      }
    }
  });

  it("includes the player's own cards and how many cards everyone holds", () => {
    const state = newGame(4, { seed: 9 });
    const v = view(state, 2);
    expect(v.seat).toBe(2);
    expect(v.hand).toEqual(state.hands[2]);
    expect(v.handSizes).toEqual([11, 11, 11, 11]);
  });

  it("includes what the player may do, only on their turn", () => {
    const state = newGame(4, { seed: 9 });
    expect(view(state, state.turn!).legalActions).toHaveLength(12);
    expect(view(state, (state.turn! + 1) % 4).legalActions).toEqual([]);
  });

  it("can't be used to change the game", () => {
    const state = newGame(3, { seed: 9 });
    const before = structuredClone(state);
    view(state, 0).hand.pop();
    expect(state).toEqual(before);
  });

  it("refuses a seat that doesn't exist", () => {
    expect(() => view(newGame(3), 3)).toThrow();
  });
});
