import { useEffect, useState } from "react";
import { type PlayerView, type Suit, type Trick, MAX_BID, SUITS, cardId } from "@weirdy/engine";
import type { GameClient, Seat } from "../game/client";
import { CardFace, SUIT_NAME, SUIT_SYMBOL } from "./CardFace";
import { RulesDialog } from "./Rules";

/** How long a finished trick stays on the table, if no one leads the next one sooner. */
export const TRICK_CLEAR_DELAY = 5000;

interface Props {
  client: GameClient;
  onPlayAgain: () => void;
  onQuit: () => void;
  /** Milliseconds; TRICK_CLEAR_DELAY unless testing. */
  trickClearDelay?: number;
}

export function Table({ client, onPlayAgain, onQuit, trickClearDelay = TRICK_CLEAR_DELAY }: Props) {
  const [view, setView] = useState(() => client.current());
  const [paused, setPaused] = useState(() => client.isPaused());
  const [showingTrick, setShowingTrick] = useState(() => client.isShowingTrick());
  // The Rules window pauses the game while it's open, unless it was already paused.
  const [rules, setRules] = useState<{ pausedIt: boolean } | null>(null);
  useEffect(() => {
    setView(client.current());
    setPaused(client.isPaused());
    setShowingTrick(client.isShowingTrick());
    return client.subscribe((next) => {
      setView(next);
      setPaused(client.isPaused());
      setShowingTrick(client.isShowingTrick());
    });
  }, [client]);

  const seats = client.seats;
  const me = client.mySeat;
  // A finished trick is cleared from the table after a while, so when it's your lead after
  // winning it, the empty table shows it's time to play.
  const lastTrick = `${view.handNumber}-${view.tricks.length}`;
  const [clearedTrick, setClearedTrick] = useState<string | null>(null);
  useEffect(() => {
    if (view.tricks.length === 0) return;
    const timer = setTimeout(() => setClearedTrick(lastTrick), trickClearDelay);
    return () => clearTimeout(timer);
  }, [lastTrick, view.tricks.length, trickClearDelay]);

  const myTurn = view.turn === me;
  // While a finished trick is shown, no one is highlighted, so it's clear who won it.
  const highlighted = showingTrick ? null : view.turn;
  const others = Array.from({ length: view.playerCount - 1 }, (_, i) => (me + 1 + i) % view.playerCount);
  const playable = new Set(view.legalActions.flatMap((a) => (a.type === "play" ? [a.card] : [])));

  return (
    <main className="table">
      <header className="bar">
        <span>Hand {view.handNumber}</span>
        <span className="trump">
          Trump:{" "}
          {view.trump ? (
            <strong className={`suit-${view.trump}`}>
              {SUIT_SYMBOL[view.trump]} {SUIT_NAME[view.trump]}
            </strong>
          ) : (
            "not chosen yet"
          )}
        </span>
        <span className="bar-buttons">
          <button
            type="button"
            className="link"
            onClick={() => {
              setRules({ pausedIt: !client.isPaused() });
              client.pause();
            }}
          >
            Rules
          </button>
          <button type="button" className="link" onClick={() => client.pause()} disabled={paused}>
            Pause
          </button>
          <button type="button" className="link" onClick={onQuit}>
            Quit
          </button>
        </span>
      </header>

      {/* Play goes left, which is clockwise: from you to the left side, across the top, to the right. */}
      <section className="opponents" aria-label="Other players">
        {others.map((seat) => (
          <PlayerBox key={seat} seat={seat} seats={seats} view={view} highlighted={highlighted} />
        ))}
      </section>

      <section className="center" aria-label="Table">
        <div className="center-row">
          {view.trump && (
            <div className={`trump-coin suit-${view.trump}`} aria-label={`Trump: ${SUIT_NAME[view.trump]}`}>
              <span className="label">Trump</span>
              <span className="symbol">{SUIT_SYMBOL[view.trump]}</span>
            </div>
          )}
          <TrickArea view={view} seats={seats} showFinished={clearedTrick !== lastTrick} />
        </div>
        <p className="status" role="status">
          {statusText(view, seats, me, showingTrick)}
        </p>
      </section>

      <section className="mine" aria-label="You">
        <PlayerBox seat={me} seats={seats} view={view} highlighted={highlighted} />
        {myTurn && view.phase === "bidding" && <BidPanel onBid={(bid) => client.send({ type: "bid", bid })} />}
        {myTurn && view.phase === "trump" && (
          <TrumpPanel onChoose={(suit) => client.send({ type: "chooseTrump", suit })} />
        )}
        <div className="hand" aria-label="Your cards">
          {view.hand.map((card, i) => {
            const id = cardId(card);
            const canPlay = playable.has(id);
            const newSuit = i > 0 && view.hand[i - 1]?.suit !== card.suit;
            return (
              <CardFace
                key={id}
                card={card}
                {...(newSuit ? { className: "new-suit" } : {})}
                disabled={view.phase === "playing" && myTurn && !canPlay}
                trump={card.suit === view.trump}
                {...(canPlay ? { onClick: () => client.send({ type: "play", card: id }) } : {})}
              />
            );
          })}
        </div>
      </section>

      {rules && (
        <RulesDialog
          players={view.playerCount}
          onClose={() => {
            if (rules.pausedIt) client.resume();
            setRules(null);
          }}
        />
      )}
      {!rules && paused && (
        <div className="overlay" role="dialog" aria-label="Paused">
          <div className="panel result">
            <h2>Paused</h2>
            <p className="hint">The computer players are waiting for you.</p>
            <div className="buttons">
              <button type="button" className="primary" onClick={() => client.resume()} autoFocus>
                Resume
              </button>
              <button type="button" onClick={() => setRules({ pausedIt: false })}>
                Rules
              </button>
            </div>
          </div>
        </div>
      )}
      {!paused && !showingTrick && view.phase === "handOver" && <HandOver view={view} seats={seats} onNext={() => client.nextHand()} />}
      {!showingTrick && view.phase === "gameOver" && (
        <GameOver view={view} seats={seats} me={me} onPlayAgain={onPlayAgain} onQuit={onQuit} />
      )}
    </main>
  );
}

const nameOf = (seats: readonly Seat[], seat: number, me: number) => (seat === me ? "You" : (seats[seat]?.name ?? "?"));

function PlayerBox(props: { seat: number; seats: readonly Seat[]; view: PlayerView; highlighted: number | null }) {
  const { seat, seats, view } = props;
  const isTurn = props.highlighted === seat;
  const bid = view.bids.find((b) => b.seat === seat)?.bid;
  const info = seats[seat];
  const classes = ["player", isTurn ? "turn" : ""].filter(Boolean).join(" ");
  return (
    <div className={classes} aria-current={isTurn ? "true" : undefined}>
      <div className="name">
        {info?.name}
        {info?.computer && (
          <span className="tag" title="Computer player">
            {" "}
            🤖
          </span>
        )}
        {view.dealer === seat && (
          <span className="badge" title="Dealer">
            D
          </span>
        )}
        {view.bidWinner === seat && (
          <span className="badge gold" title="Won the bidding">
            ★
          </span>
        )}
      </div>
      <div className="numbers">
        <span>Bid {bid ?? "–"}</span>
        <span>Won {view.phase === "bidding" ? "–" : (view.tricksWon[seat] ?? 0)}</span>
        <span>Score {view.scores[seat]}</span>
      </div>
    </div>
  );
}

/** The trick being played or, between tricks, the one just won until it is cleared. */
function TrickArea({ view, seats, showFinished }: { view: PlayerView; seats: readonly Seat[]; showFinished: boolean }) {
  const playing = view.currentTrick && view.currentTrick.plays.length > 0 ? view.currentTrick : null;
  const trick: Trick | null = playing ?? (showFinished ? (view.tricks.at(-1) ?? null) : null);
  if (!trick || view.phase === "bidding" || view.phase === "trump") {
    return <div className="trick empty" />;
  }
  return (
    <div className="trick">
      {trick.plays.map((play) => (
        <figure key={cardId(play.card)} className={trick.winner === play.seat ? "played winner" : "played"}>
          <CardFace card={play.card} trump={play.card.suit === view.trump} raised={trick.winner === play.seat} />
          <figcaption>
            {seats[play.seat]?.name}
            {trick.winner === play.seat && <strong> wins</strong>}
          </figcaption>
        </figure>
      ))}
    </div>
  );
}

function statusText(view: PlayerView, seats: readonly Seat[], me: number, showingTrick: boolean): string {
  const turn = view.turn;
  const name = (seat: number) => nameOf(seats, seat, me);
  switch (view.phase) {
    case "bidding":
      return turn === me ? "Your bid: how many tricks will you take?" : `${name(turn!)} is bidding…`;
    case "trump": {
      const bid = view.bids.find((b) => b.seat === view.bidWinner)?.bid;
      return turn === me
        ? `You won the bidding with ${bid}. Choose trump.`
        : `${name(turn!)} won the bidding with ${bid} and is choosing trump…`;
    }
    case "playing": {
      const trick = view.currentTrick;
      const last = view.tricks.at(-1);
      if (trick && trick.plays.length === 0 && last) {
        if (showingTrick) {
          const won = last.winner === me ? "You won the trick." : `${name(last.winner!)} won the trick.`;
          return turn === me ? `${won} Your lead.` : won;
        }
        return turn === me ? "Your lead: play any card." : `${name(turn!)} is leading…`;
      }
      if (turn === me) return trick?.plays.length ? "Your turn: play a card." : "Your lead: play any card.";
      return `${name(turn!)} is playing…`;
    }
    case "handOver":
    case "gameOver": {
      const last = view.tricks.at(-1);
      if (showingTrick && last) {
        return last.winner === me ? "You won the last trick." : `${name(last.winner!)} won the last trick.`;
      }
      return view.phase === "handOver" ? "The hand is over." : "The game is over.";
    }
  }
}

function BidPanel({ onBid }: { onBid: (bid: number) => void }) {
  return (
    <div className="panel actions" role="group" aria-label="Your bid">
      {Array.from({ length: MAX_BID + 1 }, (_, bid) => (
        <button key={bid} type="button" className="choice" onClick={() => onBid(bid)}>
          {bid}
        </button>
      ))}
    </div>
  );
}

function TrumpPanel({ onChoose }: { onChoose: (suit: Suit) => void }) {
  return (
    <div className="panel actions" role="group" aria-label="Choose trump">
      {SUITS.map((suit) => (
        <button
          key={suit}
          type="button"
          className={`choice suit suit-${suit}`}
          onClick={() => onChoose(suit)}
          aria-label={SUIT_NAME[suit]}
        >
          {SUIT_SYMBOL[suit]}
        </button>
      ))}
    </div>
  );
}

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

function HandOver({ view, seats, onNext }: { view: PlayerView; seats: readonly Seat[]; onNext: () => void }) {
  return (
    <div className="overlay" role="dialog" aria-label="End of hand">
      <div className="panel result">
        <h2>End of hand {view.handNumber}</h2>
        <ResultTable view={view} seats={seats} />
        <button type="button" className="primary" onClick={onNext} autoFocus>
          Next hand
        </button>
      </div>
    </div>
  );
}

function GameOver(props: {
  view: PlayerView;
  seats: readonly Seat[];
  me: number;
  onPlayAgain: () => void;
  onQuit: () => void;
}) {
  const { view, seats, me } = props;
  const winner = view.winner ?? 0;
  return (
    <div className="overlay" role="dialog" aria-label="Game over">
      <div className="panel result">
        <h2>{winner === me ? "You win! 🎉" : `${seats[winner]?.name} wins`}</h2>
        <ResultTable view={view} seats={seats} />
        <div className="buttons">
          <button type="button" className="primary" onClick={props.onPlayAgain} autoFocus>
            Play again
          </button>
          <button type="button" onClick={props.onQuit}>
            Back to start
          </button>
        </div>
      </div>
    </div>
  );
}

/** Each player's bid, tricks and points this hand, and their score, highest score first. */
function ResultTable({ view, seats }: { view: PlayerView; seats: readonly Seat[] }) {
  const rows = [...(view.lastHand ?? [])].sort((a, b) => (view.scores[b.seat] ?? 0) - (view.scores[a.seat] ?? 0));
  return (
    <table>
      <thead>
        <tr>
          <th>Player</th>
          <th>Bid</th>
          <th>Took</th>
          <th>Points</th>
          <th>Score</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.seat} className={view.winner === row.seat ? "winner" : ""}>
            <td>{seats[row.seat]?.name}</td>
            <td>{row.bid}</td>
            <td>{row.tricks}</td>
            <td className={row.points > 0 ? "plus" : row.points < 0 ? "minus" : ""}>{signed(row.points)}</td>
            <td>{view.scores[row.seat]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
