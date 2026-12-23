import "reflect-metadata";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { PASSWORD, startIdentity } from "../testing.ts";
import { authenticatorCode } from "./totp.ts";

const EMAIL = "chef@example.com";

let identity: Awaited<ReturnType<typeof startIdentity>>;
let call: (typeof identity)["call"];
/** Signed in before two-factor authentication was turned on. */
let phone: string;
let tablet: string;
let secret: string;
let recoveryCodes: string[];

const start = (body: object, token = phone) => call("POST", "/v1/me/two-factor", { body, token });
const confirm = (code: string, token = phone) =>
  call("POST", "/v1/me/two-factor/confirmation", { body: { code }, token });

beforeAll(async () => {
  identity = await startIdentity();
  call = identity.call;
  await identity.newOwner("chef");
  phone = await identity.signedIn(EMAIL);
  tablet = await identity.signedIn(EMAIL);

  secret = (await start({ password: PASSWORD })).json().secret;
  recoveryCodes = (await confirm(authenticatorCode(secret))).json().recoveryCodes;
});

afterAll(() => identity?.stop());

beforeEach(async () => {
  await identity.owner.query(
    "UPDATE users SET failed_login_count = 0, locked_until = NULL, totp_last_step = 0",
  );
});

const failures = async () =>
  (await identity.owner.query("SELECT failed_login_count AS n FROM users")).rows[0].n;

test("turning it on signs out the other devices only", async () => {
  expect((await call("GET", "/v1/me", { token: tablet })).statusCode).toBe(401);
  expect((await call("GET", "/v1/me", { token: phone })).json().twoFactorEnabled).toBe(true);
});

test("the password alone is no longer enough", async () => {
  const response = await identity.signIn(EMAIL);
  expect(response.statusCode).toBe(401);
  expect(response.json().code).toBe("two_factor_required");
  expect(response.cookies).toEqual([]);
  expect(await failures()).toBe(0);

  expect((await identity.signIn(EMAIL, PASSWORD, authenticatorCode(secret))).statusCode).toBe(201);
});

test("a right code does not make up for a wrong password", async () => {
  const response = await identity.signIn(EMAIL, "wrong password", authenticatorCode(secret));
  expect(response.json().code).toBe("invalid_credentials");
});

test("a code seen over the shoulder cannot be used again", async () => {
  const code = authenticatorCode(secret);
  const answers = await Promise.all([1, 2, 3].map(() => identity.signIn(EMAIL, PASSWORD, code)));
  expect(answers.map((response) => response.statusCode).sort()).toEqual([201, 401, 401]);
  expect((await identity.signIn(EMAIL, PASSWORD, authenticatorCode(secret, -1))).statusCode).toBe(
    401,
  );
});

test("someone who has the password cannot guess codes without limit", async () => {
  for (let i = 0; i < 5; i++) {
    await identity.signIn(EMAIL); // a right password in between does not clear the count
    expect((await identity.signIn(EMAIL, PASSWORD, "AAAAAA")).json().code).toBe("invalid_code");
  }
  const blocked = await identity.signIn(EMAIL, PASSWORD, authenticatorCode(secret));
  expect(blocked.json().code).toBe("invalid_credentials");
});

test("sending the password first does not block an account that had failures", async () => {
  await identity.owner.query("UPDATE users SET failed_login_count = 7");
  await identity.signIn(EMAIL);
  expect((await identity.signIn(EMAIL, PASSWORD, authenticatorCode(secret))).statusCode).toBe(201);
});

test("a recovery code works once, however it is typed", async () => {
  expect(new Set(recoveryCodes).size).toBe(10);
  const typed = recoveryCodes[0]?.replaceAll("-", " ").toLowerCase();
  expect((await identity.signIn(EMAIL, PASSWORD, typed)).statusCode).toBe(201);
  expect((await identity.signIn(EMAIL, PASSWORD, typed)).statusCode).toBe(401);
});

test("a stolen session cannot replace the phone", async () => {
  expect((await start({ password: "wrong password" })).statusCode).toBe(401);
  expect((await start({ password: PASSWORD })).json().code).toBe("two_factor_required");
});

test("nothing in the database reveals the secret or the recovery codes", async () => {
  const { rows } = await identity.owner.query(
    `SELECT u::text AS dump FROM users u
     UNION ALL SELECT r::text FROM recovery_codes r
     UNION ALL SELECT e::text FROM security_events e`,
  );
  const dump = JSON.stringify(rows);
  for (const value of [secret, ...recoveryCodes]) expect(dump).not.toContain(value);
});

// Last: it changes the secret.
test("moving to a new phone changes nothing until it is confirmed", async () => {
  const response = await start({ password: PASSWORD, code: recoveryCodes[1] });
  const next = response.json().secret;
  expect(response.json().uri).toContain(`secret=${next}`);
  expect((await confirm("AAAAAA")).statusCode).toBe(400);
  expect((await identity.signIn(EMAIL, PASSWORD, authenticatorCode(secret))).statusCode).toBe(201);

  expect((await confirm(authenticatorCode(next))).statusCode).toBe(200);
  expect((await confirm(authenticatorCode(next))).statusCode).toBe(409);
  expect((await identity.signIn(EMAIL, PASSWORD, authenticatorCode(secret, 1))).statusCode).toBe(
    401,
  );
  expect((await identity.signIn(EMAIL, PASSWORD, recoveryCodes[2])).statusCode).toBe(401);
  expect((await identity.signIn(EMAIL, PASSWORD, authenticatorCode(next, 1))).statusCode).toBe(201);
});
