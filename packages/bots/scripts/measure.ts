// Measures computer players in simulated games: how often each level wins, and how it bids.
//
//   npm run measure -w @weirdy/bots              one Strong player against Standard ones
//   npm run measure -w @weirdy/bots -- --all strong   every seat Strong (for its bid scales)
//   options: --games N (per number of players, default 2000), --players 3,4,
//            --scale 3=1.2,4=0.8 (try other Strong bid scales), --tune name=value (see TUNING)
//
// Seats are rotated, so the Strong player sits in every seat equally often.

import { type GameState, apply, newGame, startNextHand, view } from "@weirdy/engine";
import { type Level, chooseAction } from "../src";
import { STRONG_SCALE, TUNING } from "../src/strong";

const args = process.argv.slice(2);
const option = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const games = Number(option("games") ?? 2000);
const counts = (option("players") ?? "3,4,5,6").split(",").map(Number);
const all = option("all") as Level | undefined;
for (const pair of (option("scale") ?? "").split(",").filter(Boolean)) {
  const [n, v] = pair.split("=");
  STRONG_SCALE[Number(n)] = Number(v);
}
for (const pair of (option("tune") ?? "").split(",").filter(Boolean)) {
  const [k, v] = pair.split("=") as [keyof typeof TUNING, string];
  if (!(k in TUNING)) throw new Error(`No setting ${k}`);
  TUNING[k] = Number(v);
}

interface Tally {
  seats: number;
  wins: number;
  hands: number;
  points: number;
  bids: number;
  made: number;
  bidTotal: number;
  tricks: number;
  wonBidding: number;
}
let handsPlayed = 0;
const tally = (): Tally => ({ seats: 0, wins: 0, hands: 0, points: 0, bids: 0, made: 0, bidTotal: 0, tricks: 0, wonBidding: 0 });

for (const players of counts) {
  handsPlayed = 0;
  const byLevel = new Map<Level, Tally>();
  for (let g = 0; g < games; g++) {
    const levels: Level[] = Array.from({ length: players }, (_, seat) =>
      all ?? (seat === g % players ? "strong" : "standard"),
    );
    for (const level of new Set(levels)) if (!byLevel.has(level)) byLevel.set(level, tally());
    levels.forEach((level) => byLevel.get(level)!.seats++);

    let s: GameState = newGame(players, { seed: 1_000_003 * players + g });
    for (;;) {
      while (s.phase === "bidding" || s.phase === "trump" || s.phase === "playing") {
        const seat = s.turn!;
        const r = apply(s, seat, chooseAction(view(s, seat), levels[seat]));
        if (!r.ok) throw new Error(r.error);
        s = r.state;
      }
      for (const result of s.lastHand!) {
        const t = byLevel.get(levels[result.seat]!)!;
        t.hands++;
        t.points += result.points;
        t.bids++;
        t.bidTotal += result.bid;
        t.tricks += result.tricks;
        if (result.bid === 0 ? result.tricks === 0 : result.tricks >= result.bid) t.made++;
        if (s.bidWinner === result.seat) t.wonBidding++;
      }
      handsPlayed++;
      if (s.phase === "gameOver") break;
      s = startNextHand(s);
    }
    byLevel.get(levels[s.winner!]!)!.wins++;
  }

  console.log(
    `\n${players} players, ${games} games, ${(handsPlayed / games).toFixed(1)} hands a game (a fair share of wins: ${(100 / players).toFixed(1)}%)`,
  );
  console.log("level     wins/seat  points/hand  avg bid  avg tricks  bids made  won bidding");
  for (const [level, t] of byLevel) {
    const pct = (a: number, b: number) => `${((100 * a) / b).toFixed(1)}%`;
    console.log(
      `${level.padEnd(9)} ${pct(t.wins, t.seats).padStart(9)}  ${(t.points / t.hands).toFixed(2).padStart(11)}  ` +
        `${(t.bidTotal / t.bids).toFixed(2).padStart(7)}  ${(t.tricks / t.hands).toFixed(2).padStart(10)}  ` +
        `${pct(t.made, t.bids).padStart(9)}  ${pct(t.wonBidding, t.hands).padStart(11)}`,
    );
  }
}
