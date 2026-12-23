import { expect, test } from "vitest";
import { eventEnvelope } from "./events.ts";

const valid = {
  id: "0198c1d2-7a3b-7c4d-8e5f-0123456789ab",
  type: "catalog.ping.v1",
  occurredAt: "2026-12-23T10:00:00.000Z",
  data: {},
};

test("accepts a well-formed event", () => {
  expect(eventEnvelope.parse(valid)).toEqual(valid);
});

test.each([
  ["a type without a version", { type: "catalog.ping" }],
  ["an id that is not a UUID", { id: "1" }],
  ["a date without a time zone", { occurredAt: "2026-12-23T10:00:00" }],
])("rejects %s", (_, change) => {
  expect(eventEnvelope.safeParse({ ...valid, ...change }).success).toBe(false);
});
