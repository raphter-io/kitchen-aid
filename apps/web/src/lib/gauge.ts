interface Levels {
  minStock: number | null;
  parLevel: number | null;
}

/**
 * How full the gauge is, from 0 to 1. Full is the stock aimed for, or the alert level when
 * that is all there is. `null` without either: there is nothing to compare with.
 */
export function gaugeOf(quantity: number, { minStock, parLevel }: Levels): number | null {
  const full = Math.max(minStock ?? 0, parLevel ?? 0);
  return full > 0 ? Math.min(Math.max(quantity / full, 0), 1) : null;
}
