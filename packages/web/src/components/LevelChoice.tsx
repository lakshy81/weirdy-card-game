import { LEVELS, type Level } from "@weirdy/protocol";

export const LEVEL_NAMES: Record<Level, string> = { standard: "Standard", strong: "Strong" };

const LEVEL_HINTS: Record<Level, string> = {
  standard: "Simple rules of thumb.",
  strong: "They count cards, bid boldly and spoil other players' bids.",
};

/** The choice of how well the computer players play. */
export function LevelChoice({ level, onChange }: { level: Level; onChange: (level: Level) => void }) {
  return (
    <fieldset>
      <legend>Computer players</legend>
      <div className="choices">
        {LEVELS.map((option) => (
          <button
            key={option}
            type="button"
            className={option === level ? "choice level selected" : "choice level"}
            aria-pressed={option === level}
            onClick={() => onChange(option)}
          >
            {LEVEL_NAMES[option]}
          </button>
        ))}
      </div>
      <p className="hint">{LEVEL_HINTS[level]}</p>
    </fieldset>
  );
}
