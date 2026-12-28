import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { loadContract } from "./testing.ts";

const guide = readFileSync(
  new URL("../../../apps/web/public/agent-guide.md", import.meta.url),
  "utf8",
);
const routes = (["identity", "catalog"] as const).flatMap((service) =>
  loadContract(service).routes.map((route) => route.replace(" ", ` /api/${service}`)),
);
const told = [...guide.matchAll(/\b(?:GET|POST|PATCH) \/api\/[\w/{}.-]+/g)].map(([route]) => route);

test("the guide names requests", () => {
  expect(told.length).toBeGreaterThan(8);
});

test.each(told)("the agent guide's « %s » is in a contract", (route) => {
  expect(routes).toContain(route);
});

test("the guide lists every request that an agent can make to the catalog", () => {
  // Only a person can say that an order was sent.
  const refused = "POST /api/catalog/v1/purchase-orders/{orderId}/send";
  const open = routes.filter((it) => it.includes(" /api/catalog/v1/") && it !== refused);
  expect(open.filter((route) => !told.includes(route))).toEqual([]);
  expect(told).not.toContain(refused);
});

test("the guide explains every refusal of the catalog", () => {
  const contract = readFileSync(new URL("../openapi/catalog.yaml", import.meta.url), "utf8");
  const codes = [...contract.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)].map(([, code]) => code);
  expect(codes.length).toBeGreaterThan(10);
  // Only met when sending an order, which an agent cannot do.
  const missing = codes.filter((code) => code !== "not_orderable" && !guide.includes(`${code}\``));
  expect(missing).toEqual([]);
});
