import { z } from "zod";

/** What every event carries, whatever its type. */
export const eventEnvelope = z.object({
  id: z.uuid(),
  type: z.string().regex(/^[a-z]+(\.[a-z_]+)+\.v\d+$/, "expected <service>.<event>.v<version>"),
  occurredAt: z.iso.datetime(),
  data: z.record(z.string(), z.unknown()),
});

export type EventEnvelope = z.infer<typeof eventEnvelope>;

/** Proves that events flow from the catalog to its subscribers. Carries no business data. */
export const catalogPing = eventEnvelope.extend({
  type: z.literal("catalog.ping.v1"),
  data: z.object({}),
});

// Events can arrive out of order: `version` only grows, and a receiver ignores what is
// older than what it already has.

/** An establishment was created or changed. */
export const establishmentSaved = eventEnvelope.extend({
  type: z.literal("identity.establishment.saved.v1"),
  data: z.object({
    establishmentId: z.uuid(),
    name: z.string(),
    timezone: z.string(),
    /** Local time, such as `04:00:00`. Work done before it belongs to the previous day. */
    serviceDayCutoff: z.iso.time(),
    version: z.int(),
  }),
});

/** Someone joined an establishment, or changed their name. */
export const memberSaved = eventEnvelope.extend({
  type: z.literal("identity.member.saved.v1"),
  data: z.object({
    establishmentId: z.uuid(),
    userId: z.uuid(),
    displayName: z.string(),
    version: z.int(),
  }),
});

const actor = z.object({ type: z.enum(["user", "agent"]), id: z.uuid() });

/** An item was added, changed, archived or restored, by `actor`. */
export const itemSaved = eventEnvelope.extend({
  type: z.literal("catalog.item.saved.v1"),
  data: z.object({
    establishmentId: z.uuid(),
    itemId: z.uuid(),
    name: z.string(),
    kind: z.enum(["purchased", "produced"]),
    archived: z.boolean(),
    version: z.int(),
    actor,
  }),
});

/** A storage zone was added, changed, archived or restored, by `actor`. */
export const storageZoneSaved = eventEnvelope.extend({
  type: z.literal("catalog.storage_zone.saved.v1"),
  data: z.object({
    establishmentId: z.uuid(),
    zoneId: z.uuid(),
    name: z.string(),
    archived: z.boolean(),
    version: z.int(),
    actor,
  }),
});
