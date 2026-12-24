import { useState } from "react";
import type { GameClient } from "./game/client";
import { LocalGame } from "./game/local";
import { type GameSetup, Home } from "./components/Home";
import { Table } from "./components/Table";

/**
 * Options from the address, for testing and replaying:
 * `?seed=123` deals the same game again, and `?fast` makes computer players move at once and
 * clears finished tricks after a moment.
 */
function addressOptions() {
  const params = new URLSearchParams(location.search);
  const seed = Number(params.get("seed"));
  const fast = params.has("fast");
  return {
    ...(params.has("seed") && Number.isInteger(seed) ? { seed } : {}),
    ...(fast ? { moveDelay: 10, trickDelay: 10 } : {}),
  };
}

export function App() {
  const [setup, setSetup] = useState<GameSetup | null>(null);
  const [game, setGame] = useState<{ client: GameClient; number: number } | null>(null);

  // A game that is left is closed here, rather than in an effect, so its computer players stop.
  function start(next: GameSetup) {
    game?.client.close();
    setSetup(next);
    setGame({ client: new LocalGame({ ...next, ...addressOptions() }), number: (game?.number ?? 0) + 1 });
  }

  function quit() {
    game?.client.close();
    setGame(null);
    setSetup(null);
  }

  if (!game || !setup) return <Home onStart={start} />;
  const fast = new URLSearchParams(location.search).has("fast");
  return (
    <Table
      key={game.number}
      client={game.client}
      onPlayAgain={() => start(setup)}
      onQuit={quit}
      {...(fast ? { trickClearDelay: 300 } : {})}
    />
  );
}
