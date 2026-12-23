import { HAND_SIZE, WINNING_SCORE, cardsFor } from "@weirdy/engine";

/** The facts of a game with this many players: decks, ranks, cards dealt and set aside. */
export function GameFacts({ players }: { players: number }) {
  const { decks, ranks, cards } = cardsFor(players);
  const dealt = players * HAND_SIZE;
  const facts: [string, string][] = [
    ["Players", String(players)],
    ["Decks", String(decks)],
    ["Ranks used", ranks.join(", ")],
    ["Lowest card", ranks.at(-1) ?? ""],
    ["Cards used", String(cards.length)],
    ["Cards dealt", `${dealt} (${HAND_SIZE} each)`],
    ["Set aside, unseen", String(cards.length - dealt)],
    ["To win", `${WINNING_SCORE} points`],
  ];
  // A compact grid of name and value pairs, two to a row.
  return (
    <dl className="facts">
      {facts.map(([name, value]) => (
        <div key={name} className="fact">
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The rules in brief. */
export function RulesList({ players }: { players: number }) {
  const { decks, ranks } = cardsFor(players);
  return (
    <ul className="rules-list">
      <li>Cards rank {ranks.join(", ")}, highest first: the Jack is the highest of each suit.</li>
      {decks === 2 && <li>Every card appears twice. If both copies land in the same trick, the one played first wins.</li>}
      <li>
        Starting to the dealer's left, everyone bids once how many tricks they will take (0 to {HAND_SIZE}). No one
        can pass.
      </li>
      <li>The highest bidder names trump; a tie goes to whoever bid it first. The player to their right leads.</li>
      <li>Follow the suit led if you can. The highest trump wins the trick, or else the highest card of the suit led.</li>
      <li>Make your bid and score bid + 1; miss it and lose your bid. Bid 0 and take no tricks for 1 point.</li>
      <li>
        The game ends at the end of the hand in which someone reaches {WINNING_SCORE} points. If several do, the
        highest score wins, then the higher bid that hand, then whoever bid it first.
      </li>
    </ul>
  );
}

/** "How to play" on the start screen: opens to show the facts and the rules. */
export function HowToPlay({ players }: { players: number }) {
  return (
    <details className="panel how-to">
      <summary>How to play with {players} players</summary>
      <GameFacts players={players} />
      <RulesList players={players} />
    </details>
  );
}

/** The Rules button's window during a game. */
export function RulesDialog({ players, onClose }: { players: number; onClose: () => void }) {
  return (
    <div className="overlay" role="dialog" aria-label="Rules" onClick={onClose}>
      <div className="panel result rules" onClick={(e) => e.stopPropagation()}>
        <div className="dialog-head">
          {/* Focus starts at the top, so the window opens at the start rather than at its button. */}
          <h2 tabIndex={-1} ref={(h) => h?.focus({ preventScroll: true })}>
            This game
          </h2>
          <button type="button" className="close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <GameFacts players={players} />
        <h3>Rules</h3>
        <RulesList players={players} />
        <button type="button" className="primary" onClick={onClose}>
          Back to the game
        </button>
      </div>
    </div>
  );
}
