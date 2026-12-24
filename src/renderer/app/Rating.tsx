const choices = [
  { value: 0, label: 'None' },
  { value: 25, label: '' },
  { value: 50, label: 'About half' },
  { value: 75, label: '' },
  { value: 100, label: 'All of it' },
];
const feelings: Record<number, string> = { 0: 'Not at all', 50: 'Somewhat', 100: 'Very' };

interface RatingProps {
  /** Progress on a goal, or a general feeling about the session. */
  hasGoal: boolean;
  value: number | null;
  onChoose(value: number): void;
}

/** Five large choices. Each is a small halo, lit as far as its value. */
export function Rating({ hasGoal, value, onChoose }: RatingProps) {
  const around = 2 * Math.PI * 27;
  return (
    <div className="rating" role="group" aria-label={hasGoal ? 'How much did you get done?' : 'How productive did this session feel?'}>
      {choices.map((choice) => {
        const label = hasGoal ? choice.label : (feelings[choice.value] ?? '');
        return (
          <button
            key={choice.value}
            className="rating-choice"
            aria-label={label ? `${choice.value} percent, ${label}` : `${choice.value} percent`}
            aria-pressed={value === choice.value}
            onClick={() => onChoose(choice.value)}
          >
            <span className="rating-ring">
              <svg viewBox="0 0 64 64" aria-hidden="true">
                <defs>
                  <linearGradient id={`rating-${choice.value}`} x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0" stopColor="#B4B9FF" />
                    <stop offset="1" stopColor="#BEE7E8" />
                  </linearGradient>
                </defs>
                <circle cx="32" cy="32" r="27" className="rating-track" />
                {choice.value > 0 && (
                  <circle
                    cx="32"
                    cy="32"
                    r="27"
                    className="rating-light"
                    stroke={`url(#rating-${choice.value})`}
                    strokeDasharray={`${(around * choice.value) / 100} ${around}`}
                    transform="rotate(-90 32 32)"
                  />
                )}
              </svg>
              <span>{choice.value}</span>
            </span>
            <span className="rating-label">{label}</span>
          </button>
        );
      })}
    </div>
  );
}
