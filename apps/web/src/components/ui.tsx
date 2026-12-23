import { type ComponentProps, type ReactNode, useId } from "react";
import type { ZoneType } from "../lib/api.ts";

/** Says what went wrong and what to do. Read aloud as soon as it appears. */
export function Notice({ children }: { children: ReactNode }) {
  return (
    <p className="notice" role="alert">
      {children}
    </p>
  );
}

interface FieldProps extends ComponentProps<"input"> {
  label: string;
  hint?: string | undefined;
}

export function Field({ label, hint, ...input }: FieldProps) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {hint && <p id={`${id}-hint`}>{hint}</p>}
      <input id={id} aria-describedby={hint && `${id}-hint`} {...input} />
    </div>
  );
}

interface SelectProps extends ComponentProps<"select"> {
  label: string;
}

export function Select({ label, children, ...select }: SelectProps) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} {...select}>
        {children}
      </select>
    </div>
  );
}

export const ZONE_TYPES: Readonly<Record<ZoneType, string>> = {
  chilled: "Froid positif",
  frozen: "Froid négatif",
  dry: "Sec",
};

/** A strip of kitchen tape, in the color of the zone's temperature. */
export function Tape({ type, children }: { type: ZoneType; children: ReactNode }) {
  return <span className={`tape tape-${type}`}>{children}</span>;
}
