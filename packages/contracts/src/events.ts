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
