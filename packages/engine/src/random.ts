// A small random number generator that can be given a seed (mulberry32), so a game's deals
// can be replayed exactly. Its whole state is one number, kept in the game state.

/** Returns a number in [0, 1) and the generator's next state. */
export function nextRandom(state: number): [value: number, next: number] {
  const next = (state + 0x6d2b79f5) >>> 0;
  let t = next;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return [value, next];
}

/** Returns a whole number from 0 to `below - 1`, and the next state. */
export function randomInt(state: number, below: number): [value: number, next: number] {
  const [value, next] = nextRandom(state);
  return [Math.floor(value * below), next];
}

/** A shuffled copy (Fisher–Yates), and the next state. */
export function shuffle<T>(items: readonly T[], state: number): [shuffled: T[], next: number] {
  const result = [...items];
  let rng = state;
  for (let i = result.length - 1; i > 0; i--) {
    let j: number;
    [j, rng] = randomInt(rng, i + 1);
    [result[i], result[j]] = [result[j] as T, result[i] as T];
  }
  return [result, rng];
}

/** An unpredictable seed, for real games. */
export function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] as number;
}
