import type { Card, Suit } from "@weirdy/engine";

export const SUIT_SYMBOL: Record<Suit, string> = { spades: "♠", hearts: "♥", diamonds: "♦", clubs: "♣" };
export const SUIT_NAME: Record<Suit, string> = { spades: "Spades", hearts: "Hearts", diamonds: "Diamonds", clubs: "Clubs" };
const RANK_NAME: Record<string, string> = { J: "Jack", A: "Ace", K: "King", Q: "Queen" };

/**
 * Pictures for the face cards: a knight for the Jack (the old "knave"), a queen and a king.
 * The text variation selector (U+FE0E) keeps them as plain symbols in the suit's colour.
 */
const FACE_PICTURE: Record<string, string> = { J: "\u265E\uFE0E", Q: "\u265B\uFE0E", K: "\u265A\uFE0E" };


/** For example "Jack of Spades", for screen readers. */
export function cardName(card: Card): string {
  return `${RANK_NAME[card.rank] ?? card.rank} of ${SUIT_NAME[card.suit]}`;
}

interface Props {
  card: Card;
  /** Dims the card. */
  disabled?: boolean;
  /** Marks the card as a trump, with a gold border. */
  trump?: boolean;
  /** Lifts the card, for example the winner of a trick. */
  raised?: boolean;
  onClick?: () => void;
  className?: string;
}

/**
 * A playing card drawn in code: the rank and suit in the corner, and a large suit, or a picture
 * for a Jack, Queen or King.
 * Each suit has its own colour (a four-colour deck), so hearts and diamonds, and spades and
 * clubs, are easy to tell apart.
 */
export function CardFace({ card, disabled = false, trump = false, raised = false, onClick, className: extra }: Props) {
  const className = [
    "card",
    `suit-${card.suit}`,
    extra ?? "",
    disabled ? "disabled" : "",
    trump ? "trump" : "",
    raised ? "raised" : "",
    onClick ? "playable" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const face = (
    <>
      <span className="corner">
        <span className="rank">{card.rank}</span>
        <span className="suit">{SUIT_SYMBOL[card.suit]}</span>
      </span>
      <span className={FACE_PICTURE[card.rank] ? "pip picture" : "pip"} aria-hidden="true">
        {FACE_PICTURE[card.rank] ?? SUIT_SYMBOL[card.suit]}
      </span>
    </>
  );
  if (onClick) {
    return (
      <button type="button" className={className} onClick={onClick} aria-label={cardName(card)}>
        {face}
      </button>
    );
  }
  return (
    <span className={className} role="img" aria-label={cardName(card)}>
      {face}
    </span>
  );
}
