import { useEffect, useMemo, useState } from "react";
import { cleanCode } from "@weirdy/protocol";
import { LocalGame } from "./game/local";
import { type Intent, OnlineConnection, OnlineGame, savedKey } from "./game/online";
import { type GameSetup, Home } from "./components/Home";
import { Lobby } from "./components/Lobby";
import { Table } from "./components/Table";

/**
 * Options from the address, for testing and replaying a practice game:
 * `?seed=123` deals the same game again, and `?fast` makes computer players move at once and
 * clears finished tricks after a moment.
 */
function practiceOptions() {
  const params = new URLSearchParams(location.search);
  const seed = Number(params.get("seed"));
  return {
    ...(params.has("seed") && Number.isInteger(seed) ? { seed } : {}),
    ...(params.has("fast") ? { moveDelay: 10, trickDelay: 10 } : {}),
  };
}

const fast = () => new URLSearchParams(location.search).has("fast");

/** The room code in the address (from a shared link, or a page reloaded during a game). */
const roomInAddress = () => cleanCode(new URLSearchParams(location.search).get("room") ?? "");

/** Puts the room code in the address, so a reload or a shared link comes back to the game. */
function setRoomInAddress(code: string | null) {
  const url = new URL(location.href);
  if (code) url.searchParams.set("room", code);
  else url.searchParams.delete("room");
  history.replaceState(null, "", url);
}

type Screen =
  | { kind: "home"; error?: string | null }
  | { kind: "practice"; setup: GameSetup; game: LocalGame; number: number }
  | { kind: "online"; connection: OnlineConnection };

function firstScreen(): Screen {
  // A reloaded page gets its seat back.
  const code = roomInAddress();
  const key = code ? savedKey(code) : null;
  if (code && key) return { kind: "online", connection: new OnlineConnection({ kind: "rejoin", code, key }) };
  return { kind: "home" };
}

// Worked out once, when the page loads: React may run a component's setup twice in
// development, which would open a second connection.
const initialScreen = firstScreen();

export function App() {
  const [screen, setScreen] = useState<Screen>(initialScreen);

  // Games are stopped here, as they are left, rather than in an effect.
  function leave(next: Screen) {
    if (screen.kind === "practice") screen.game.close();
    if (screen.kind === "online") screen.connection.close();
    setScreen(next);
  }

  function practice(setup: GameSetup) {
    const number = screen.kind === "practice" ? screen.number + 1 : 1;
    leave({ kind: "practice", setup, game: new LocalGame({ ...setup, ...practiceOptions() }), number });
  }

  function online(intent: Intent) {
    leave({ kind: "online", connection: new OnlineConnection(intent) });
  }

  switch (screen.kind) {
    case "home":
      return (
        <Home
          initialCode={roomInAddress() ?? ""}
          error={screen.error ?? null}
          onPractice={practice}
          onCreate={(name) => online({ kind: "create", name })}
          onJoin={(name, code) => online({ kind: "join", code, name })}
        />
      );
    case "practice":
      return (
        <Table
          key={screen.number}
          client={screen.game}
          onPlayAgain={() => practice(screen.setup)}
          onQuit={() => leave({ kind: "home" })}
          {...(fast() ? { trickClearDelay: 300 } : {})}
        />
      );
    case "online":
      return (
        <OnlineScreen
          connection={screen.connection}
          onEnd={(error) => {
            setRoomInAddress(null);
            leave({ kind: "home", error });
          }}
        />
      );
  }
}

/** An online room: the lobby before the game, then the table. */
function OnlineScreen({ connection, onEnd }: { connection: OnlineConnection; onEnd: (error: string | null) => void }) {
  const [state, setState] = useState(connection.state);
  useEffect(() => {
    setState(connection.state);
    return connection.subscribe(() => setState(connection.state));
  }, [connection]);
  const game = useMemo(() => new OnlineGame(connection), [connection]);

  const room = state.room;
  useEffect(() => {
    if (room) setRoomInAddress(room.code);
  }, [room?.code]);
  useEffect(() => {
    if (state.connection === "ended") onEnd(state.error);
  }, [state.connection]);

  const leave = () => {
    connection.leave();
    onEnd(null);
  };

  if (!room) {
    return (
      <main className="home">
        <h1>Weirdy</h1>
        <p className="tagline" role="status">
          {state.connection === "reconnecting" ? "Reconnecting…" : "Connecting…"}
        </p>
        <div className="buttons">
          <button type="button" onClick={() => onEnd(null)}>
            Back to start
          </button>
        </div>
      </main>
    );
  }
  if (!room.game) return <Lobby connection={connection} room={room} onLeave={leave} />;
  return (
    <Table
      client={game}
      quitLabel="Leave"
      notice={state.connection === "reconnecting" ? "Connection lost. Reconnecting…" : state.error}
      onPlayAgain={() => connection.send({ t: "playAgain" })}
      onQuit={leave}
      {...(fast() ? { trickClearDelay: 300 } : {})}
    />
  );
}
