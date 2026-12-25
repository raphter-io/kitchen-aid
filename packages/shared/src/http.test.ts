import { expect, test } from "vitest";
import { createAdapter } from "./http.ts";

async function addressSeen(hops: number | undefined, forwarded: string) {
  const server = createAdapter(hops).getInstance();
  server.get("/", async (request) => request.ip);
  const { body } = await server.inject({ url: "/", headers: { "x-forwarded-for": forwarded } });
  return body;
}

test("behind the gateway alone, the last address is the client's", async () => {
  expect(await addressSeen(undefined, "203.0.113.1, 198.51.100.7")).toBe("198.51.100.7");
});

test("behind a tunnel and the gateway, the one before is", async () => {
  expect(await addressSeen(2, "203.0.113.1, 198.51.100.7, 172.18.0.1")).toBe("198.51.100.7");
});

test("a wrong number of proxies stops the service", () => {
  expect(() => createAdapter(0)).toThrow("PROXY_HOPS");
  expect(() => createAdapter(Number.NaN)).toThrow("PROXY_HOPS");
});
