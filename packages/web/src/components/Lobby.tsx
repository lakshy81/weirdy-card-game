import { useState } from "react";
import { MAX_PLAYERS, MIN_PLAYERS } from "@weirdy/engine";
import type { RoomState } from "@weirdy/protocol";
import { copyText } from "../game/device";
import type { OnlineConnection } from "../game/online";
import { LEVEL_NAMES, LevelChoice } from "./LevelChoice";
import { HowToPlay } from "./Rules";

/** The room before the game: who's here, the code to share, and (for the host) the start. */
export function Lobby({ connection, room, onLeave }: { connection: OnlineConnection; room: RoomState; onLeave: () => void }) {
  const isHost = room.mySeat === room.hostSeat;
  const link = `${location.origin}/?room=${room.code}`;
  const [shared, setShared] = useState<string | null>(null);
  const count = room.seats.length;

  // The phone's share sheet is only offered on secure (https) pages; Copy link works everywhere.
  const canShare = typeof navigator.share === "function";

  async function share() {
    try {
      await navigator.share({ title: "Weirdy", text: `Join my Weirdy game: code ${room.code}`, url: link });
    } catch (error) {
      if ((error as Error).name !== "AbortError") setShared("Sharing didn't work here. Use Copy link instead.");
    }
  }

  async function copy() {
    setShared((await copyText(link)) ? "Link copied. Paste it into a message." : "Couldn't copy: select the link below and copy it.");
  }

  return (
    <main className="home lobby">
      <h1>Weirdy</h1>
      <section className="panel code-panel" aria-label="Game code">
        <p className="hint">Game code</p>
        <p className="code" aria-label={`Game code ${room.code.split("").join(" ")}`}>
          {room.code}
        </p>
        <div className="buttons">
          <button type="button" className="secondary" onClick={copy}>
            Copy link
          </button>
          {canShare && (
            <button type="button" className="secondary" onClick={share}>
              Share…
            </button>
          )}
        </div>
        {shared && (
          <p className="hint" role="status">
            {shared}
          </p>
        )}
        <p className="link-text">{link}</p>
      </section>

      <section className="panel" aria-labelledby="players">
        <h2 id="players">
          Players ({count} of {MAX_PLAYERS})
        </h2>
        <ul className="seats">
          {room.seats.map((seat, index) => (
            <li key={`${index}-${seat.name}`} className={seat.connected ? "" : "gone"}>
              <span className="seat-name">
                <span className="seat-number" aria-label={`Seat ${index + 1}`}>
                  {index + 1}
                </span>
                {seat.name}
                {seat.computer && " 🤖"}
                {index === room.mySeat && <span className="badge">you</span>}
                {index === room.hostSeat && (
                  <span className="badge gold" title="Created the game">
                    host
                  </span>
                )}
                {!seat.connected && <span className="badge away-badge">left</span>}
              </span>
              {isHost && index !== room.hostSeat && (seat.computer || !seat.connected) && (
                <button
                  type="button"
                  className="close"
                  aria-label={`Remove ${seat.name}`}
                  onClick={() => connection.send({ t: "removeSeat", seat: index })}
                >
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
        {isHost ? (
          <LevelChoice level={room.level} onChange={(level) => connection.send({ t: "setLevel", level })} />
        ) : (
          <p className="hint">Computer players: {LEVEL_NAMES[room.level]}.</p>
        )}
        {isHost ? (
          <div className="buttons">
            <button
              type="button"
              className="secondary"
              disabled={count >= MAX_PLAYERS}
              onClick={() => connection.send({ t: "addComputer" })}
            >
              Add computer player
            </button>
            <button
              type="button"
              className="primary"
              disabled={count < MIN_PLAYERS}
              onClick={() => connection.send({ t: "start" })}
            >
              Start game
            </button>
          </div>
        ) : (
          <p className="hint">Waiting for {room.seats[room.hostSeat]?.name} to start the game.</p>
        )}
        {isHost && count < MIN_PLAYERS && (
          <p className="hint">A game needs at least {MIN_PLAYERS} players: wait for friends, or add computer players.</p>
        )}
      </section>

      <div className="buttons">
        <button type="button" onClick={onLeave}>
          Leave
        </button>
      </div>
      {count >= MIN_PLAYERS && <HowToPlay players={count} />}
    </main>
  );
}
