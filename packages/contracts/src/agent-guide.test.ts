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
const told = [...guide.matchAll(/\b(?:GET|POST) \/api\/[\w/{}.-]+/g)].map(([route]) => route);

test("the guide names requests", () => {
  expect(told.length).toBeGreaterThan(8);
});

test.each(told)("the agent guide's « %s » is in a contract", (route) => {
  expect(routes).toContain(route);
});
