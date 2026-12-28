interface MobileMathKeypadProps {
  value: string;
  showSubmit: boolean;
  onInsert: (ch: string) => void;
  onBackspace: () => void;
  onClear: () => void;
  onSubmit: () => void;
}

export function MobileMathKeypad({
  value,
  showSubmit,
  onInsert,
  onBackspace,
  onClear,
  onSubmit,
}: MobileMathKeypadProps) {
  const press = (ch: string) => (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    onInsert(ch);
  };

  return (
    <div className="math-keypad" role="group" aria-label="Math keypad">
      {['1', '2', '3'].map((d) => (
        <button key={d} type="button" className="kp-btn" tabIndex={-1} onPointerDown={press(d)}>
          {d}
        </button>
      ))}
      <button
        type="button"
        className="kp-btn kp-btn--fn"
        tabIndex={-1}
        aria-label="Backspace"
        onPointerDown={(e) => {
          e.preventDefault();
          onBackspace();
        }}
      >
        {'\u232b'}
      </button>

      {['4', '5', '6'].map((d) => (
        <button key={d} type="button" className="kp-btn" tabIndex={-1} onPointerDown={press(d)}>
          {d}
        </button>
      ))}
      <button
        type="button"
        className="kp-btn kp-btn--fn"
        tabIndex={-1}
        aria-label="Negative sign"
        onPointerDown={press('-')}
      >
        {'\u2212'}
      </button>

      {['7', '8', '9'].map((d) => (
        <button key={d} type="button" className="kp-btn" tabIndex={-1} onPointerDown={press(d)}>
          {d}
        </button>
      ))}
      <button
        type="button"
        className="kp-btn kp-btn--fn"
        tabIndex={-1}
        aria-label="Decimal point"
        onPointerDown={press('.')}
      >
        .
      </button>

      <button
        type="button"
        className="kp-btn kp-btn--fn"
        tabIndex={-1}
        aria-label="Fraction slash"
        onPointerDown={press('/')}
      >
        /
      </button>
      <button type="button" className="kp-btn" tabIndex={-1} onPointerDown={press('0')}>
        0
      </button>
      {showSubmit ? (
        <button
          type="button"
          className="kp-btn kp-btn--submit"
          tabIndex={-1}
          disabled={value.trim().length === 0}
          aria-label="Submit answer"
          onPointerDown={(e) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          {'\u21b5'}
        </button>
      ) : (
        <button
          type="button"
          className="kp-btn kp-btn--fn kp-btn--wide"
          tabIndex={-1}
          aria-label="Clear input"
          onPointerDown={(e) => {
            e.preventDefault();
            onClear();
          }}
        >
          Clear
        </button>
      )}
    </div>
  );
}
