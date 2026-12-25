import Link from "next/link";
import { type ComponentProps, type ReactNode, useId } from "react";
import type { StorageZone, ZoneType } from "../lib/api.ts";
import {
  type Pictured,
  type PictureName,
  pictureOfItem,
  type Storage,
  type Surroundings,
  storageOf,
} from "../lib/pictures.ts";
import { Icon } from "./icon.tsx";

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

/** Only an ornament: whatever it stands for is also written next to it. */
export function Picture({ name }: { name: PictureName }) {
  return (
    <span className="picture">
      {/* biome-ignore lint/performance/noImgElement: a few kB, already at the right size */}
      <img src={`/pictures/${name}.webp`} alt="" width={36} height={36} />
    </span>
  );
}

const STORAGES: Readonly<Record<Storage, string>> = {
  frozen: "Surgelé",
  chilled: "Frais",
  dry: "Sec",
  cleaning: "Entretien",
};

/** What an item is, and in the corner how it is stored. Only the corner is read aloud. */
export function ItemPicture({ item, ...kitchen }: Surroundings & { item: Pictured }) {
  const storage = storageOf(item, kitchen);
  return (
    <span className="item-picture">
      <Picture name={pictureOfItem(item, kitchen)} />
      {storage && (
        <span className={`storage storage-${storage}`} role="img" aria-label={STORAGES[storage]}>
          <Icon name={storage} />
        </span>
      )}
    </span>
  );
}

/** A zone among others to go to. */
export function ZoneLink({ zone, href, hint }: { zone: StorageZone; href: string; hint?: string }) {
  return (
    <Link href={href}>
      <Picture name={zone.zoneType} />
      <span>
        <strong>{zone.name}</strong>
        {hint && <small>{hint}</small>}
      </span>
    </Link>
  );
}

/** The name of a zone, in the color of its temperature. */
export function ZoneName({ type, children }: { type: ZoneType; children: ReactNode }) {
  return <span className={`zone zone-${type}`}>{children}</span>;
}
