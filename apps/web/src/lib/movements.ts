import type { MovementType } from "./api.ts";

interface MovementWords {
  label: string;
  done: string;
  /** Asked when the movement is chosen before the item. */
  question: string;
}

export const MOVEMENTS: Readonly<Record<MovementType, MovementWords>> = {
  receipt: { label: "Livraison", done: "Livraison notée", question: "Qu’est-ce qui est livré ?" },
  issue: { label: "Sortie", done: "Sortie notée", question: "Qu’est-ce qui sort ?" },
  waste: { label: "Perte", done: "Perte notée", question: "Qu’est-ce qui est perdu ?" },
};

export const MOVEMENT_TYPES = Object.keys(MOVEMENTS) as MovementType[];

/** Reads the address, where anything can be written. */
export const readMovementType = (text: string | null): MovementType | undefined =>
  MOVEMENT_TYPES.find((type) => type === text);
