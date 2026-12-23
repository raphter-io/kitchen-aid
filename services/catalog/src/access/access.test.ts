import "reflect-metadata";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { loadContract } from "@app/contracts/testing";
import { createAdapter, useApiErrors } from "@app/shared";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { type CryptoKey, exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterAll, beforeAll, expect, test } from "vitest";
import { AccessModule } from "./access.module.ts";

const contract = loadContract("catalog");
const USER = "0198f000-0000-7000-8000-000000000001";
const ESTABLISHMENT = "0198f000-0000-7000-8000-000000000002";

let identity: Server;
let keyReads = 0;
let app: NestFastifyApplication;
let key: CryptoKey;
let otherKey: CryptoKey;

beforeAll(async () => {
  const pair = await generateKeyPair("Ed25519");
  key = pair.privateKey;
  otherKey = (await generateKeyPair("Ed25519")).privateKey;
  const publicKey = { ...(await exportJWK(pair.publicKey)), alg: "Ed25519", kid: "test" };
  identity = createServer((_, response) => {
    keyReads++;
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ keys: [publicKey] }));
  });
  await new Promise<void>((resolve) => identity.listen(0, "127.0.0.1", resolve));
  process.env.IDENTITY_KEYS_URL = `http://127.0.0.1:${(identity.address() as AddressInfo).port}`;

  const module = await Test.createTestingModule({ imports: [AccessModule] }).compile();
  app = module.createNestApplication<NestFastifyApplication>(createAdapter());
  useApiErrors(app);
  await app.init();
});

afterAll(async () => {
  await app?.close();
  identity?.close();
});

const claims = { actor: "user", establishment: ESTABLISHMENT, permissions: ["stock.view"] };

/** A valid token, except for what `change` does to it. */
const sign = (change: (token: SignJWT) => SignJWT = (token) => token, signWith = key) =>
  change(
    new SignJWT(claims)
      .setProtectedHeader({ alg: "Ed25519", kid: "test" })
      .setSubject(USER)
      .setIssuer("identity")
      .setAudience("services")
      .setExpirationTime("5m"),
  ).sign(signWith);

async function read(authorization?: string) {
  const response = await app.inject({
    url: "/v1/access",
    ...(authorization ? { headers: { authorization } } : {}),
  });
  contract.check("GET", "/v1/access", response.statusCode, response.body);
  return response;
}

test("reads who is asking from a valid token", async () => {
  expect((await read(`Bearer ${await sign()}`)).json()).toEqual({
    actor: "user",
    actorId: USER,
    establishmentId: ESTABLISHMENT,
    permissions: ["stock.view"],
  });
});

test("does not ask identity about each request", async () => {
  const before = keyReads;
  for (let i = 0; i < 5; i++) await read(`Bearer ${await sign()}`);
  expect(keyReads).toBe(before);
});

const unsigned = () => {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const payload = { ...claims, sub: USER, iss: "identity", aud: "services", exp: 9999999999 };
  return `${encode({ alg: "none" })}.${encode(payload)}.`;
};

test.each<[string, () => string | Promise<string>]>([
  ["expired", () => sign((token) => token.setExpirationTime("-1m"))],
  ["signed with another key", () => sign(undefined, otherKey)],
  ["from another issuer", () => sign((token) => token.setIssuer("intruder"))],
  ["meant for something else", () => sign((token) => token.setAudience("other"))],
  ["without a valid holder", () => sign((token) => token.setSubject("nobody"))],
  ["not signed", unsigned],
  ["not a token", () => "agt_anything"],
])("refuses a token that is %s", async (_, token) => {
  expect((await read(`Bearer ${await token()}`)).statusCode).toBe(401);
});

test("refuses a request without a token", async () => {
  expect((await read()).statusCode).toBe(401);
  expect((await read("Basic abc")).statusCode).toBe(401);
});
