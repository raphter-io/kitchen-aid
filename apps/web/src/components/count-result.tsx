import type { StockCount, StorageZone } from "../lib/api.ts";
import { formatMoment, formatQuantity, nameOfActor } from "../lib/quantities.ts";

/** What was counted, and what the app expected if the person may know. */
export function CountResult({ count, zones }: { count: StockCount; zones: StorageZone[] }) {
  return (
    <>
      <p>
        Compté {formatMoment(count.countedAt)}
        {` par ${nameOfActor(count.actor)}`}.
      </p>
      <ul className="lines">
        {count.items.map((item) => {
          const gap = item.expected === null ? null : item.counted - item.expected;
          const elsewhere = zones.filter((zone) => item.otherZoneIds.includes(zone.id));
          return (
            <li key={item.itemId}>
              <div>
                <strong>{item.name}</strong>
                {gap !== null && (
                  <small>
                    {Math.abs(gap) < 0.001
                      ? "Comme prévu"
                      : `${formatQuantity(Math.abs(gap), item.baseUnit)} de ${gap > 0 ? "plus" : "moins"} que prévu`}
                  </small>
                )}
                {item.misplaced && <small>Sans doute une perte récente, retrouvée ici</small>}
                {elsewhere.length > 0 && (
                  <small>Pas compté dans : {elsewhere.map((zone) => zone.name).join(", ")}</small>
                )}
              </div>
              <strong>{formatQuantity(item.counted, item.baseUnit)}</strong>
            </li>
          );
        })}
      </ul>
    </>
  );
}
