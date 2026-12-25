import { type FormEvent, useState } from "react";
import { MAX_PLAYERS, MIN_PLAYERS } from "@weirdy/engine";
import { CODE_LENGTH, LEVELS, type Level, NAME_MAX_LENGTH, cleanCode } from "@weirdy/protocol";
import { useInstallOption } from "../game/device";
import { LevelChoice } from "./LevelChoice";
import { HowToPlay } from "./Rules";

const NAME_KEY = "weirdy.name";
const PLAYERS_KEY = "weirdy.players";
const LEVEL_KEY = "weirdy.level";

export interface GameSetup {
  name: string;
  players: number;
  /** How well the computer players play. */
  level: Level;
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

interface Props {
  onPractice: (setup: GameSetup) => void;
  onCreate: (name: string) => void;
  onJoin: (name: string, code: string) => void;
  /** A room code from a shared link. */
  initialCode?: string;
  /** Why the last online game ended, if it did. */
  error?: string | null;
}

export function Home({ onPractice, onCreate, onJoin, initialCode = "", error = null }: Props) {
  const [name, setName] = useState(() => remembered(NAME_KEY) ?? "");
  const [code, setCode] = useState(initialCode);
  const [players, setPlayers] = useState(() => {
    const saved = Number(remembered(PLAYERS_KEY));
    return saved >= MIN_PLAYERS && saved <= MAX_PLAYERS ? saved : 4;
  });
  const [level, setLevel] = useState<Level>(() => {
    const saved = remembered(LEVEL_KEY) as Level;
    return LEVELS.includes(saved) ? saved : "standard";
  });
  const trimmed = name.trim();
  const validCode = cleanCode(code);

  function withName(then: (name: string) => void) {
    return (event?: FormEvent) => {
      event?.preventDefault();
      if (!trimmed) return;
      remember(NAME_KEY, trimmed);
      then(trimmed);
    };
  }

  const counts = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => MIN_PLAYERS + i);

  return (
    <main className="home">
      <h1>Weirdy</h1>
      <p className="tagline">A trick-taking card game. Bid what you'll take, then take it.</p>
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      <div className="panel">
        <label className="field">
          Your name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={NAME_MAX_LENGTH}
            autoComplete="nickname"
            placeholder="Name"
          />
        </label>
      </div>

      <section className="panel" aria-labelledby="friends">
        <h2 id="friends">Play with friends</h2>
        {!initialCode && (
          <button type="button" className="primary wide" disabled={!trimmed} onClick={() => withName(onCreate)()}>
            Create a game
          </button>
        )}
        <form className="join" onSubmit={withName((n) => validCode && onJoin(n, validCode))}>
          <label className="field">
            {initialCode ? "Game code" : "Or join with a code"}
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              maxLength={CODE_LENGTH + 2}
              autoCapitalize="characters"
              autoComplete="off"
              placeholder="ABCD"
              className="code-input"
            />
          </label>
          <button type="submit" className={initialCode ? "primary" : "secondary"} disabled={!trimmed || !validCode}>
            Join game
          </button>
        </form>
      </section>

      <section className="panel" aria-labelledby="practice">
        <h2 id="practice">Practice</h2>
        <form
          onSubmit={withName((n) => {
            remember(PLAYERS_KEY, String(players));
            remember(LEVEL_KEY, level);
            onPractice({ name: n, players, level });
          })}
        >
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
            <p className="hint">You and {players - 1} computer players, on this device.</p>
          </fieldset>
          <LevelChoice level={level} onChange={setLevel} />
          <button type="submit" className="secondary wide" disabled={!trimmed}>
            Start practice
          </button>
        </form>
      </section>
      <HowToPlay players={players} />
      <InstallHint />
      <Credits />
    </main>
  );
}

/** How to put the game on the home screen, on devices that can and where it isn't already. */
function InstallHint() {
  const option = useInstallOption();
  if (!option) return null;
  return (
    <section className="install" aria-label="Install">
      {option.kind === "button" ? (
        <>
          <p>Put Weirdy on your home screen, to open it like an app.</p>
          <button type="button" className="secondary" onClick={option.install}>
            Install Weirdy
          </button>
        </>
      ) : (
        <p>
          To open Weirdy like an app: tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.
        </p>
      )}
    </section>
  );
}

const INVENTOR = "Sundar D. Lakshminarayanan";
const WEB_VERSION = ["Sundar D. Lakshminarayanan", "Geetha B. Lakshminarayanan", "Jessica L. Jarecki", "Lakshmi N. Bairavasundaram"];

/** Who made Weirdy. Each name is kept on one line. */
export function Credits() {
  const name = (n: string) => <span className="person">{n}</span>;
  return (
    <footer className="credits">
      <p>Weirdy was invented by {name(INVENTOR)}.</p>
      <p>
        Web version designed and built by{" "}
        {WEB_VERSION.map((n, i) => (
          <span key={n}>
            {name(n)}
            {i < WEB_VERSION.length - 2 ? ", " : i === WEB_VERSION.length - 2 ? " and " : "."}
          </span>
        ))}
      </p>
    </footer>
  );
}
