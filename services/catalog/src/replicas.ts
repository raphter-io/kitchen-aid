import { establishmentSaved, memberSaved } from "@app/contracts";
import { type EventHandler, setScope } from "@app/shared";

/** Keeps the catalog's copies of establishments and people up to date. */
export const replicaHandlers: Record<string, EventHandler> = {
  [establishmentSaved.shape.type.value]: async (db, event) => {
    const { establishmentId, ...establishment } = establishmentSaved.parse(event).data;
    await setScope(db, { establishmentId });
    await db.query(
      `INSERT INTO establishment_replicas (id, name, timezone, service_day_cutoff, version)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (id) DO UPDATE SET name = excluded.name, timezone = excluded.timezone,
         service_day_cutoff = excluded.service_day_cutoff, version = excluded.version
       WHERE establishment_replicas.version < excluded.version`,
      [
        establishmentId,
        establishment.name,
        establishment.timezone,
        establishment.serviceDayCutoff,
        establishment.version,
      ],
    );
    // Only once: categories are archived, never deleted, so a chef's own list is left alone.
    await db.query(
      `INSERT INTO categories (establishment_id, name, position)
       SELECT $1, name, position FROM starter_categories
       WHERE NOT EXISTS (SELECT FROM categories)`,
      [establishmentId],
    );
  },

  [memberSaved.shape.type.value]: async (db, event) => {
    const { establishmentId, userId, displayName, version } = memberSaved.parse(event).data;
    await setScope(db, { establishmentId });
    await db.query(
      `INSERT INTO user_replicas (establishment_id, user_id, display_name, version)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (establishment_id, user_id) DO UPDATE
         SET display_name = excluded.display_name, version = excluded.version
       WHERE user_replicas.version < excluded.version`,
      [establishmentId, userId, displayName, version],
    );
  },
};
