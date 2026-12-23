import "reflect-metadata";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { createOwner } from "../owner.ts";
import { PASSWORD, startIdentity } from "../testing.ts";

const EMAIL = "chef@example.com";

let identity: Awaited<ReturnType<typeof startIdentity>>;
let owner: pg.Pool;
let app: (typeof identity)["app"];
let call: (typeof identity)["call"];

beforeAll(async () => {
  identity = await startIdentity();
  ({ owner, app, call } = identity);
  await identity.newOwner("chef");
});

afterAll(() => identity?.stop());

beforeEach(async () => {
  await owner.query(
    "UPDATE users SET failed_login_count = 0, locked_until = NULL, status = 'active'",
  );
  await owner.query("TRUNCATE security_events");
});

const signIn = (password = PASSWORD, email = EMAIL) => identity.signIn(email, password);
const signedIn = () => identity.signedIn(EMAIL);

const events = async () =>
  (await owner.query("SELECT event_type, details FROM security_events ORDER BY id")).rows;

test("the API has exactly the routes of the contract", () => {
  expect(identity.routes.sort()).toEqual(identity.contract.routes.sort());
});

test("signs in, tells who is there, then signs out", async () => {
  const response = await signIn();
  expect(response.statusCode).toBe(201);
  expect(response.json()).toMatchObject({
    email: EMAIL,
    establishments: [{ name: "chef's place" }],
  });
  expect(response.cookies[0]).toMatchObject({
    name: "__Host-session",
    httpOnly: true,
    secure: true,
    sameSite: "Strict",
    path: "/",
  });

  const token = response.cookies[0]?.value ?? "";
  expect((await call("GET", "/v1/me", { token })).statusCode).toBe(200);
  expect((await call("DELETE", "/v1/sessions/current", { token })).statusCode).toBe(204);
  expect((await events()).map((event) => event.event_type)).toEqual([
    "sign_in.succeeded",
    "sign_out",
  ]);
});

test("the address can be typed with capitals", async () => {
  expect((await signIn(PASSWORD, "Chef@Example.com")).statusCode).toBe(201);
});

test("gives the same answer for a wrong password, an unknown address and a blocked account", async () => {
  const wrong = await signIn("wrong password");
  const unknown = await signIn(PASSWORD, "nobody@example.com");
  await owner.query("UPDATE users SET locked_until = now() + interval '1 minute'");
  const blocked = await signIn();

  expect([wrong, unknown, blocked].map((response) => response.statusCode)).toEqual([401, 401, 401]);
  expect(unknown.json()).toEqual(wrong.json());
  expect(blocked.json()).toEqual(wrong.json());
  expect((await events()).map((event) => event.details.reason)).toEqual([
    "wrong_password",
    "unknown_account",
    "blocked",
  ]);
});

test.each([
  ["a missing password", { email: EMAIL }],
  ["an unknown field", { email: EMAIL, password: PASSWORD, admin: true }],
  ["a password that is not text", { email: EMAIL, password: { $ne: "" } }],
])("refuses %s", async (_, body) => {
  expect((await call("POST", "/v1/sessions", { body })).statusCode).toBe(400);
});

test("brute force: after 5 failures, even the right password is refused for a while", async () => {
  for (let i = 0; i < 5; i++) expect((await signIn(`guess ${i}`)).statusCode).toBe(401);
  expect((await signIn()).statusCode).toBe(401);

  await owner.query("UPDATE users SET locked_until = now() - interval '1 second'");
  expect((await signIn()).statusCode).toBe(201);
});

test("brute force: guesses sent all at once do not get past the limit", async () => {
  await Promise.all(Array.from({ length: 20 }, (_, i) => signIn(`guess ${i}`)));

  const reasons = (await events()).map((event) => event.details.reason);
  expect(reasons.filter((reason) => reason === "wrong_password")).toHaveLength(5);
  expect(reasons.filter((reason) => reason === "blocked")).toHaveLength(15);
});

test("the block gets longer with each new failure, up to 15 minutes", async () => {
  const minutes: number[] = [];
  for (let failures = 4; failures < 11; failures++) {
    await owner.query("UPDATE users SET failed_login_count = $1, locked_until = NULL", [failures]);
    await signIn("wrong password");
    const { rows } = await owner.query(
      "SELECT round(extract(epoch FROM locked_until - now()) / 60)::int AS minutes FROM users",
    );
    minutes.push(rows[0].minutes);
  }
  expect(minutes).toEqual([1, 2, 4, 8, 15, 15, 15]);
});

test("a success clears earlier failures", async () => {
  for (let i = 0; i < 4; i++) await signIn("wrong password");
  await signIn();
  const { rows } = await owner.query("SELECT failed_login_count, locked_until FROM users");
  expect(rows).toEqual([{ failed_login_count: 0, locked_until: null }]);
});

test("stolen session: it stops working once the person signs out", async () => {
  const token = await signedIn();
  await call("DELETE", "/v1/sessions/current", { token });

  expect((await call("GET", "/v1/me", { token })).statusCode).toBe(401);
});

test("signing out of one device leaves the others signed in", async () => {
  const [phone, tablet] = [await signedIn(), await signedIn()];
  await call("DELETE", "/v1/sessions/current", { token: phone });

  expect((await call("GET", "/v1/me", { token: tablet })).statusCode).toBe(200);
});

test("stolen database: what is stored cannot be used as a session", async () => {
  await signedIn();
  const { rows } = await owner.query("SELECT token_hash FROM sessions ORDER BY id DESC LIMIT 1");
  for (const encoding of ["hex", "base64", "base64url"] as const) {
    const token = rows[0].token_hash.toString(encoding);
    expect((await call("GET", "/v1/me", { token })).statusCode).toBe(401);
  }
});

test.each([
  ["an expired session", "UPDATE sessions SET expires_at = now() - interval '1 second'"],
  ["the session of a disabled account", "UPDATE users SET status = 'disabled'"],
])("refuses %s", async (_, sql) => {
  const token = await signedIn();
  await owner.query(sql);

  expect((await call("GET", "/v1/me", { token })).statusCode).toBe(401);
});

test("logs the address seen by the gateway, not one made up by the client", async () => {
  await app.inject({
    method: "POST",
    url: "/v1/sessions",
    payload: { email: EMAIL, password: "wrong password" },
    headers: { "x-forwarded-for": "203.0.113.1, 198.51.100.7" },
  });
  const { rows } = await owner.query("SELECT host(ip_address) AS ip FROM security_events");
  expect(rows).toEqual([{ ip: "198.51.100.7" }]);
});

test("refuses a request without a session", async () => {
  expect((await call("GET", "/v1/me")).statusCode).toBe(401);
  expect((await call("DELETE", "/v1/sessions/current")).statusCode).toBe(401);
});

test("an establishment left yesterday is no longer listed", async () => {
  const token = await signedIn();
  await owner.query("UPDATE memberships SET starts_on = '2026-01-01', ends_on = current_date - 2");
  expect((await call("GET", "/v1/me", { token })).json().establishments).toEqual([]);
  await owner.query("UPDATE memberships SET ends_on = NULL");
});

test("does not create an account with a short password", async () => {
  await expect(
    createOwner(app.get(pg.Pool), {
      email: "short@example.com",
      displayName: "Short",
      establishment: "Short",
      password: "elevenchars",
    }),
  ).rejects.toThrow("between 12 and 128");
});
