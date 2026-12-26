import { type Countable, type Entry, stepped, totalOf, unitsFor } from "../lib/count.ts";
import { formatQuantity, formatUnit } from "../lib/quantities.ts";

interface Props {
  item: Countable;
  entry: Entry;
  /** What the fields are about, read aloud. */
  name: string;
  onChange: (change: Partial<Entry>) => void;
}

/** A quantity of an item, in one of its packagings or in a unit. */
export function Measure({ item, entry, name, onChange }: Props) {
  return (
    <div className="measure">
      <div className="stepper">
        <StepButton entry={entry} direction={-1} label={`Moins de ${name}`} onStep={onChange} />
        <input
          aria-label={`Quantité de ${name}`}
          aria-invalid={Number.isNaN(totalOf(item, [entry]))}
          inputMode="decimal"
          enterKeyHint="next"
          autoComplete="off"
          value={entry.text}
          onChange={(event) => onChange({ text: event.target.value })}
        />
        <StepButton entry={entry} direction={1} label={`Plus de ${name}`} onStep={onChange} />
      </div>
      <select
        aria-label={`Unité pour ${name}`}
        value={entry.measure}
        onChange={(event) => onChange({ measure: event.target.value })}
      >
        {item.packagings.map(({ id, label, baseQuantity }) => (
          <option key={id} value={id}>
            {label} ({formatQuantity(baseQuantity, item.baseUnit)})
          </option>
        ))}
        {unitsFor(item.baseUnit).map(([code]) => (
          <option key={code} value={code}>
            {formatUnit(code)}
          </option>
        ))}
      </select>
    </div>
  );
}

interface StepButtonProps {
  entry: Entry;
  direction: 1 | -1;
  label: string;
  onStep: (change: { text: string }) => void;
}

function StepButton({ entry, direction, label, onStep }: StepButtonProps) {
  const next = stepped(entry, direction);
  return (
    <button
      type="button"
      aria-label={label}
      disabled={next === null}
      onClick={() => next !== null && onStep({ text: next })}
    >
      {direction > 0 ? "+" : "−"}
    </button>
  );
}
