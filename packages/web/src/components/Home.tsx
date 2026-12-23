import { type FormEvent, useState } from "react";
import { MAX_PLAYERS, MIN_PLAYERS } from "@weirdy/engine";
import { HowToPlay } from "./Rules";

const NAME_KEY = "weirdy.name";
const PLAYERS_KEY = "weirdy.players";

export interface GameSetup {
  name: string;
  players: number;
}

function remembered(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function remember(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private browsing can refuse storage; the game works without it.
  }
}

export function Home({ onStart }: { onStart: (setup: GameSetup) => void }) {
  const [name, setName] = useState(() => remembered(NAME_KEY) ?? "");
  const [players, setPlayers] = useState(() => {
    const saved = Number(remembered(PLAYERS_KEY));
    return saved >= MIN_PLAYERS && saved <= MAX_PLAYERS ? saved : 4;
  });
  const trimmed = name.trim();

  function start(event: FormEvent) {
    event.preventDefault();
    if (!trimmed) return;
    remember(NAME_KEY, trimmed);
    remember(PLAYERS_KEY, String(players));
    onStart({ name: trimmed, players });
  }

  const counts = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => MIN_PLAYERS + i);

  return (
    <main className="home">
      <h1>Weirdy</h1>
      <p className="tagline">A trick-taking card game. Bid what you'll take, then take it.</p>
      <form onSubmit={start} className="panel">
        <label>
          Your name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={20}
            autoComplete="nickname"
            placeholder="Name"
          />
        </label>
        <fieldset>
          <legend>Players</legend>
          <div className="choices">
            {counts.map((count) => (
              <button
                key={count}
                type="button"
                className={count === players ? "choice selected" : "choice"}
                aria-pressed={count === players}
                onClick={() => setPlayers(count)}
              >
                {count}
              </button>
            ))}
          </div>
          <p className="hint">You and {players - 1} computer players.</p>
        </fieldset>
        <button type="submit" className="primary" disabled={!trimmed}>
          Start game
        </button>
      </form>
      <HowToPlay players={players} />
    </main>
  );
}

