import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type PlayerView, type Suit, type Trick, MAX_BID, SUITS, cardId } from "@weirdy/engine";
import { REACTIONS, REACTION_NAMES, type Reaction } from "@weirdy/protocol";
import type { ClientStatus, GameClient, Seat } from "../game/client";
import { playHandOver, playYourTurn, reduceMotion, useKeepAwake, useSoundSetting } from "../game/device";
import { CardFace, SUIT_NAME, SUIT_SYMBOL } from "./CardFace";
import { RulesDialog } from "./Rules";

/** How long a finished trick stays on the table, if no one leads the next one sooner. */
export const TRICK_CLEAR_DELAY = 5000;
/** How long a reaction shows next to a player. */
const REACTION_SHOW_TIME = 3000;
/** The shortest time between your reactions (the server allows no more). */
const REACTION_INTERVAL = 2000;

interface Props {
  client: GameClient;
  onPlayAgain: () => void;
  onQuit: () => void;
  /** "Quit" for a practice game, "Leave" online. */
  quitLabel?: string;
  /** A line shown at the top, for example "Reconnecting…". */
  notice?: string | null;
  /** Milliseconds; TRICK_CLEAR_DELAY unless testing. */
  trickClearDelay?: number;
}

/** The time now, updated a few times a second while `active`, for countdowns. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

const secondsLeft = (at: number, now: number) => Math.max(0, Math.ceil((at - now) / 1000));

export function Table(props: Props) {
  const { client, onPlayAgain, onQuit, trickClearDelay = TRICK_CLEAR_DELAY } = props;
  useState(() => {
    tableOpenedAt = performance.now();
  });
  const [view, setView] = useState(() => client.current());
  const [status, setStatus] = useState<ClientStatus>(() => client.status());
  // In a practice game, the Rules window pauses the game while it's open, unless it was already paused.
  const [rules, setRules] = useState<{ pausedIt: boolean } | null>(null);
  useEffect(() => {
    const refresh = () => {
      setView(client.current());
      setStatus(client.status());
    };
    refresh();
    return client.subscribe(refresh);
  }, [client]);

  // Reactions show next to the player who sent them for a few seconds.
  const [reactions, setReactions] = useState<Record<number, { reaction: Reaction; id: number }>>({});
  useEffect(() => {
    let next = 0;
    return client.onReaction((seat, reaction) => {
      const id = ++next;
      setReactions((shown) => ({ ...shown, [seat]: { reaction, id } }));
      setTimeout(() => {
        setReactions((shown) => {
          if (shown[seat]?.id !== id) return shown;
          const { [seat]: _gone, ...rest } = shown;
          return rest;
        });
      }, REACTION_SHOW_TIME);
    });
  }, [client]);

  const now = useNow(status.turnEndsAt !== null || status.nextHandAt !== null);
  const { paused, showingTrick } = status;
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

  // The screen stays on while the game is going; phones would otherwise go dark between turns.
  useKeepAwake(view.phase !== "gameOver");

  // Sounds: a chime when it becomes your turn, and another when a hand is over.
  const [sound, setSound] = useSoundSetting();
  const yourTurnNow = myTurn && highlighted === me && !paused;
  const handOverNow = !showingTrick && (view.phase === "handOver" || view.phase === "gameOver");
  const before = useRef({ yourTurnNow, handOverNow });
  useEffect(() => {
    if (sound && yourTurnNow && !before.current.yourTurnNow) playYourTurn();
    if (sound && handOverNow && !before.current.handOverNow) playHandOver();
    before.current = { yourTurnNow, handOverNow };
  }, [sound, yourTurnNow, handOverNow]);
  const others = Array.from({ length: view.playerCount - 1 }, (_, i) => (me + 1 + i) % view.playerCount);
  const playable = new Set(view.legalActions.flatMap((a) => (a.type === "play" ? [a.card] : [])));
  const box = (seat: number) => (
    <PlayerBox
      key={seat}
      seat={seat}
      me={me}
      seats={seats}
      view={view}
      status={status}
      now={now}
      highlighted={highlighted}
      reaction={reactions[seat]?.reaction ?? null}
    />
  );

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
            className="link icon"
            onClick={() => setSound(!sound)}
            aria-label={sound ? "Sound on" : "Sound off"}
            aria-pressed={sound}
            title={sound ? "Sound on: tap to turn off" : "Sound off: tap to turn on"}
          >
            {sound ? "🔔" : "🔕"}
          </button>
          <button
            type="button"
            className="link"
            onClick={() => {
              const pauses = !client.online && !paused;
              setRules({ pausedIt: pauses });
              if (pauses) client.pause();
            }}
          >
            Rules
          </button>
          {client.canPause && (
            <button type="button" className="link" onClick={() => client.pause()} disabled={paused}>
              Pause
            </button>
          )}
          <button type="button" className="link" onClick={onQuit}>
            {props.quitLabel ?? "Quit"}
          </button>
        </span>
      </header>
      {props.notice && (
        <p className="notice" role="alert">
          {props.notice}
        </p>
      )}

      {/* Play goes left, which is clockwise: from you to the left side, across the top, to the right. */}
      <section className="opponents" aria-label="Other players">
        {others.map(box)}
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
        {box(me)}
        {client.online && <ReactionBar onReact={(r) => client.react(r)} />}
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
            <p className="hint">
              {client.canPause
                ? client.online
                  ? "Everyone's clocks have stopped."
                  : "The computer players are waiting for you."
                : "The player who created the game has paused it."}
            </p>
            <div className="buttons">
              {client.canPause && (
                <button type="button" className="primary" onClick={() => client.resume()} autoFocus>
                  Resume
                </button>
              )}
              <button type="button" onClick={() => setRules({ pausedIt: false })}>
                Rules
              </button>
            </div>
          </div>
        </div>
      )}
      {!paused && !showingTrick && view.phase === "handOver" && (
        <HandOver
          view={view}
          seats={seats}
          ready={status.ready.includes(me)}
          startsIn={status.nextHandAt === null ? null : secondsLeft(status.nextHandAt, now)}
          onNext={() => client.nextHand()}
        />
      )}
      {!showingTrick && view.phase === "gameOver" && (
        <GameOver
          view={view}
          seats={seats}
          me={me}
          canPlayAgain={client.canPlayAgain}
          onPlayAgain={onPlayAgain}
          onQuit={onQuit}
        />
      )}
    </main>
  );
}

const nameOf = (seats: readonly Seat[], seat: number, me: number) => (seat === me ? "You" : (seats[seat]?.name ?? "?"));

function PlayerBox(props: {
  seat: number;
  me: number;
  seats: readonly Seat[];
  view: PlayerView;
  status: ClientStatus;
  now: number;
  highlighted: number | null;
  reaction: Reaction | null;
}) {
  const { seat, seats, view, status } = props;
  const isTurn = props.highlighted === seat;
  const bid = view.bids.find((b) => b.seat === seat)?.bid;
  const info = seats[seat];
  const away = status.away.includes(seat);
  const clock = isTurn && status.turnEndsAt !== null && !status.paused ? secondsLeft(status.turnEndsAt, props.now) : null;
  const classes = ["player", isTurn ? "turn" : "", isTurn && seat === props.me ? "my-turn" : "", away ? "away" : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <div className={classes} aria-current={isTurn ? "true" : undefined} data-seat={seat}>
      <div className="name">
        {/* Seats are numbered for the whole game, in playing order, so the order is clear. */}
        <span className="seat-number" aria-label={`Seat ${seat + 1}`}>
          {seat + 1}
        </span>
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
        {away && <span className="badge away-badge">away</span>}
        {clock !== null && (
          <span className={clock <= 10 ? "clock low" : "clock"} aria-label={`${clock} seconds left`}>
            {Math.floor(clock / 60)}:{String(clock % 60).padStart(2, "0")}
          </span>
        )}
      </div>
      <div className="numbers">
        <span>Bid {bid ?? "–"}</span>
        <span>Won {view.phase === "bidding" ? "–" : (view.tricksWon[seat] ?? 0)}</span>
        <span>Score {view.scores[seat]}</span>
      </div>
      {status.playedFor.includes(seat) && (
        <div className="played-for">🤖 Played for {seat === props.me ? "you" : "them"}: time ran out</div>
      )}
      {props.reaction && (
        <span className="reaction" role="img" aria-label={`${info?.name} reacted ${props.reaction}`}>
          {REACTIONS[props.reaction]}
        </span>
      )}
    </div>
  );
}

/** The emoji you can react with. */
function ReactionBar({ onReact }: { onReact: (reaction: Reaction) => void }) {
  const [waiting, setWaiting] = useState(false);
  return (
    <div className="reactions" role="group" aria-label="React">
      {REACTION_NAMES.map((name) => (
        <button
          key={name}
          type="button"
          className="reaction-button"
          disabled={waiting}
          aria-label={`React ${name}`}
          onClick={() => {
            onReact(name);
            setWaiting(true);
            setTimeout(() => setWaiting(false), REACTION_INTERVAL);
          }}
        >
          {REACTIONS[name]}
        </button>
      ))}
    </div>
  );
}

/** The trick being played or, between tricks, the one just won until it is cleared. */
function TrickArea({ view, seats, showFinished }: { view: PlayerView; seats: readonly Seat[]; showFinished: boolean }) {
  const playing = view.currentTrick && view.currentTrick.plays.length > 0 ? view.currentTrick : null;
  const trick: Trick | null = playing ?? (showFinished ? (view.tricks.at(-1) ?? null) : null);
  // With 5 or 6 players, a phone shows the trick in two rows of 3 (see styles.css).
  const classes = view.playerCount >= 5 ? "trick two-rows" : "trick";
  // Room for two rows is only kept once cards are being played, leaving room for the bid buttons.
  if (view.phase === "bidding" || view.phase === "trump") return <div className="trick empty" />;
  if (!trick) return <div className={`${classes} empty`} />;
  return (
    <div className={classes}>
      {trick.plays.map((play) => (
        <PlayedCard key={cardId(play.card)} seat={play.seat} winner={trick.winner === play.seat}>
          <CardFace card={play.card} trump={play.card.suit === view.trump} raised={trick.winner === play.seat} />
          <figcaption>
            {seats[play.seat]?.name}
            {trick.winner === play.seat && <strong> wins</strong>}
          </figcaption>
        </PlayedCard>
      ))}
    </div>
  );
}

/** Cards already on the table when the screen opens (after a reload, say) don't slide in. */
let tableOpenedAt = 0;

/** A card on the table. When it's played, it slides in from the player's box. */
function PlayedCard(props: { seat: number; winner: boolean; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const card = ref.current;
    if (!card || reduceMotion() || performance.now() - tableOpenedAt < 300) return;
    const from = document.querySelector(`.player[data-seat="${props.seat}"]`)?.getBoundingClientRect();
    if (!from) return;
    const to = card.getBoundingClientRect();
    const dx = from.left + from.width / 2 - (to.left + to.width / 2);
    const dy = from.top + from.height / 2 - (to.top + to.height / 2);
    card.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(0.6)`, opacity: 0.3 },
        { transform: "none", opacity: 1 },
      ],
      { duration: 320, easing: "cubic-bezier(0.2, 0.8, 0.3, 1)" },
    );
  }, []);
  return (
    <figure ref={ref} className={props.winner ? "played winner" : "played"}>
      {props.children}
    </figure>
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

function HandOver(props: {
  view: PlayerView;
  seats: readonly Seat[];
  ready: boolean;
  /** Seconds until the next hand starts on its own, or null. */
  startsIn: number | null;
  onNext: () => void;
}) {
  return (
    <div className="overlay" role="dialog" aria-label="End of hand">
      <div className="panel result">
        <h2>End of hand {props.view.handNumber}</h2>
        <ResultTable view={props.view} seats={props.seats} />
        {props.ready ? (
          <p className="hint">Waiting for the others…</p>
        ) : (
          <button type="button" className="primary" onClick={props.onNext} autoFocus>
            Next hand
          </button>
        )}
        {props.startsIn !== null && <p className="hint">The next hand starts in {props.startsIn} s.</p>}
      </div>
    </div>
  );
}

function GameOver(props: {
  view: PlayerView;
  seats: readonly Seat[];
  me: number;
  canPlayAgain: boolean;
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
        {!props.canPlayAgain && <p className="hint">The player who created the game can start another.</p>}
        <div className="buttons">
          {props.canPlayAgain && (
            <button type="button" className="primary" onClick={props.onPlayAgain} autoFocus>
              Play again
            </button>
          )}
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
