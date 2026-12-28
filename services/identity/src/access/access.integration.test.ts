import "reflect-metadata";
import type { AddressInfo } from "node:net";
import { establishmentSaved, memberSaved } from "@app/contracts";
import { createTokenVerifier, type TokenVerifier } from "@app/shared";
import { afterAll, beforeAll, expect, test } from "vitest";
import { authenticatorCode } from "../auth/totp.ts";
import { PASSWORD, startIdentity } from "../testing.ts";

type Identity = Awaited<ReturnType<typeof startIdentity>>;

interface Person {
  email: string;
  token: string;
  establishment: string;
}

let identity: Identity;
let call: Identity["call"];
let verify: TokenVerifier;
let chef: Person;
let rival: Person;

async function newChef(name: string): Promise<Person> {
  await identity.newOwner(name);
  const email = `${name}@example.com`;
  const token = await identity.signedIn(email);
  const { establishments } = (await call("GET", "/v1/me", { token })).json();
  return { email, token, establishment: `/v1/establishments/${establishments[0].id}` };
}

async function enableTwoFactor(token: string): Promise<void> {
  const setup = await call("POST", "/v1/me/two-factor", { body: { password: PASSWORD }, token });
  const body = { code: authenticatorCode(setup.json().secret) };
  await call("POST", "/v1/me/two-factor/confirmation", { body, token });
}

beforeAll(async () => {
  identity = await startIdentity();
  call = identity.call;
  await identity.app.listen(0, "127.0.0.1");
  const { port } = identity.app.getHttpServer().address() as AddressInfo;
  verify = createTokenVerifier(`http://127.0.0.1:${port}/.well-known/jwks.json`);
  chef = await newChef("chef");
  rival = await newChef("rival");
});

afterAll(() => identity?.stop());

/** Gives an establishment a role with few permissions. Returns its id. */
async function newRole(person: Person, name: string, permissions: string[]): Promise<string> {
  const establishmentId = person.establishment.split("/").at(-1);
  const { rows } = await identity.owner.query(
    "INSERT INTO roles (establishment_id, name) VALUES ($1, $2) RETURNING id",
    [establishmentId, name],
  );
  await identity.owner.query(
    `INSERT INTO role_permissions (establishment_id, role_id, permission_code)
     SELECT $1, $2, unnest($3::text[])`,
    [establishmentId, rows[0].id, permissions],
  );
  return rows[0].id;
}

const invite = (email: string, roleId: string, person = chef) =>
  call("POST", `${person.establishment}/invitations`, {
    body: { email, roleId },
    token: person.token,
  });

const accept = (token: string, password = PASSWORD) =>
  call("POST", "/v1/invitations/acceptance", { body: { token, displayName: "New", password } });

const createAgent = (permissions: string[], token = chef.token) =>
  call("POST", `${chef.establishment}/agent-tokens`, {
    body: { agentName: "Helper", permissions },
    token,
  });

test("a chef without two-factor authentication can manage nothing", async () => {
  for (const response of [
    await call("POST", `${chef.establishment}/access-tokens`, { token: chef.token }),
    await call("GET", `${chef.establishment}/roles`, { token: chef.token }),
    await createAgent(["stock.view"]),
  ]) {
    expect(response.statusCode).toBe(403);
    expect(response.json().code).toBe("two_factor_setup_required");
  }
  await enableTwoFactor(chef.token);
  await enableTwoFactor(rival.token);
});

test("the access token says who, where and what, for 5 minutes", async () => {
  const response = await call("POST", `${chef.establishment}/access-tokens`, { token: chef.token });
  const { accessToken, expiresIn } = response.json();
  const claims = await verify(accessToken);
  expect(expiresIn).toBe(300);
  expect(claims).toMatchObject({
    actor: "user",
    establishment: chef.establishment.split("/").at(-1),
  });
  expect(claims?.permissions).toHaveLength(17);
});

test("the public keys do not contain the private one", async () => {
  const { keys } = (await call("GET", "/.well-known/jwks.json")).json();
  expect(Object.keys(keys[0]).sort()).toEqual(["alg", "crv", "kid", "kty", "use", "x"]);
});

test("no route of an establishment opens to someone from another one", async () => {
  const id = "0198f000-0000-7000-8000-000000000001";
  const routes = identity.contract.routes.filter((route) => route.includes("{establishmentId}"));
  expect(routes.length).toBeGreaterThan(5);
  const bodies: Record<string, object> = {
    invitations: { email: "spy@example.com", roleId: id },
    "agent-tokens": { agentName: "Spy", permissions: ["stock.view"] },
  };
  for (const route of routes) {
    const [method, path = ""] = route.split(" ") as ["GET" | "POST" | "DELETE", string];
    const url = path
      .replace("/v1/establishments/{establishmentId}", chef.establishment)
      .replace(/\{\w+\}/, id);
    const body = method === "POST" ? bodies[path.split("/").at(-1) ?? ""] : undefined;
    const response = await call(method, url, { token: rival.token, ...(body ? { body } : {}) });
    expect(response.statusCode, route).toBe(403);
    expect(response.json().code, route).toBe("forbidden");
  }
});

test("an invited person creates their account with the role chosen for them", async () => {
  const roleId = await newRole(chef, "Cook", ["stock.view"]);
  const invitation = (await invite("cook@example.com", roleId)).json();
  const preview = await call("POST", "/v1/invitations/preview", {
    body: { token: invitation.token },
  });
  expect(preview.json()).toEqual({
    establishmentName: "chef's place",
    email: "cook@example.com",
    accountExists: false,
  });

  const response = await accept(invitation.token);
  expect(response.statusCode).toBe(201);
  const token = response.cookies[0]?.value ?? "";
  const access = await call("POST", `${chef.establishment}/access-tokens`, { token });
  expect((await verify(access.json().accessToken))?.permissions).toEqual(["stock.view"]);

  // Has access, but cannot manage people.
  expect((await call("GET", `${chef.establishment}/invitations`, { token })).statusCode).toBe(403);
  expect((await createAgent(["stock.view"], token)).statusCode).toBe(403);
});

test("the other services are told about establishments and the people who join them", async () => {
  const { rows } = await identity.owner.query(
    "SELECT id, event_type AS type, occurred_at, payload AS data FROM outbox ORDER BY id",
  );
  const events = rows.map(({ occurred_at, ...event }) => ({
    ...event,
    occurredAt: occurred_at.toISOString(),
  }));
  const establishments = events.flatMap((event) => establishmentSaved.safeParse(event).data ?? []);
  expect(establishments.map((event) => event.data.name)).toEqual(["chef's place", "rival's place"]);
  const members = events.flatMap((event) => memberSaved.safeParse(event).data ?? []);
  expect(members.map((event) => event.data.displayName)).toEqual(["chef", "rival", "New"]);
});

test("an invitation link works once, even opened twice at the same time", async () => {
  const roleId = await newRole(chef, "Helper", []);
  const { token } = (await invite("twice@example.com", roleId)).json();
  const answers = await Promise.all([accept(token), accept(token)]);
  const statuses = answers.map((response) => response.statusCode);
  expect(statuses.filter((status) => status === 201)).toHaveLength(1);
  expect((await accept(token)).statusCode).toBe(404);
});

test("an invitation that expired, was cancelled or replaced no longer works", async () => {
  const roleId = await newRole(chef, "Extra", []);
  const expired = (await invite("expired@example.com", roleId)).json();
  await identity.owner.query("UPDATE invitations SET expires_at = now() WHERE id = $1", [
    expired.id,
  ]);
  const cancelled = (await invite("cancelled@example.com", roleId)).json();
  const url = `${chef.establishment}/invitations/${cancelled.id}`;
  expect((await call("DELETE", url, { token: chef.token })).statusCode).toBe(204);
  expect((await call("DELETE", url, { token: chef.token })).statusCode).toBe(404);
  const replaced = (await invite("replaced@example.com", roleId)).json();
  const latest = (await invite("Replaced@example.com", roleId)).json();

  for (const { token } of [expired, cancelled, replaced]) {
    expect((await accept(token)).statusCode).toBe(404);
  }
  const waiting = await call("GET", `${chef.establishment}/invitations`, { token: chef.token });
  expect(waiting.json().map((invitation: { id: string }) => invitation.id)).toEqual([latest.id]);
});

test("a short password does not use the invitation up", async () => {
  const roleId = await newRole(chef, "Trainee", []);
  const { token } = (await invite("trainee@example.com", roleId)).json();
  expect((await accept(token, "elevenchars")).statusCode).toBe(400);
  expect((await accept(token)).statusCode).toBe(201);
});

test("someone who already has an account joins with it, and nobody else can", async () => {
  const roleId = await newRole(chef, "Second", ["stock.view"]);
  const { token } = (await invite("Rival@example.com", roleId)).json();
  expect((await accept(token)).json().code).toBe("account_exists");

  const join = (person: Person) =>
    call("POST", "/v1/me/memberships", { body: { token }, token: person.token });
  expect((await join(chef)).statusCode).toBe(404);
  expect((await join(rival)).json().establishments).toHaveLength(2);

  const again = (await invite("rival@example.com", roleId)).json();
  const response = await call("POST", "/v1/me/memberships", {
    body: { token: again.token },
    token: rival.token,
  });
  expect(response.json().code).toBe("already_member");
});

test("a manager runs the kitchen, but does not administer the app", async () => {
  const roles = (await call("GET", `${chef.establishment}/roles`, { token: chef.token })).json();
  const manager = roles.find((role: { name: string }) => role.name === "Responsable");
  const { token: link } = (await invite("yes-chef@example.com", manager.id)).json();
  const token = (await accept(link)).cookies[0]?.value ?? "";

  // No second factor is asked for: the role opens nothing sensitive.
  const access = await call("POST", `${chef.establishment}/access-tokens`, { token });
  expect((await verify(access.json().accessToken))?.permissions).toEqual([
    "item.archive",
    "item.create",
    "item.update",
    "order.prepare",
    "order.send",
    "recipe.manage",
    "recipe.view",
    "stock.view",
    "stock_count.submit",
    "stock_movement.create",
    "stock_movement.view",
    "supplier.manage",
    "supplier.view",
    "threshold.update",
    "zone.manage",
  ]);
  for (const path of ["roles", "invitations", "agent-tokens"]) {
    const response = await call("GET", `${chef.establishment}/${path}`, { token });
    expect(response.statusCode, path).toBe(403);
  }
});

test("nobody can hand out more than they have", async () => {
  const chefRole = (await call("GET", `${chef.establishment}/roles`, { token: chef.token }))
    .json()
    .find((role: { name: string }) => role.name === "Chef");
  const manager = await newRole(chef, "Manager", ["member.manage", "stock.view"]);
  const accepted = await accept((await invite("manager@example.com", manager)).json().token);
  const token = accepted.cookies[0]?.value ?? "";
  await enableTwoFactor(token);

  const promotion = await invite("friend@example.com", chefRole.id, { ...chef, token });
  expect(promotion.json().code).toBe("permission_not_grantable");
  expect((await createAgent(["item.create"], token)).statusCode).toBe(403);
  expect((await createAgent(["stock.view"], token)).statusCode).toBe(201);
});

test("a role of another establishment cannot be given", async () => {
  const foreign = await newRole(rival, "Spy", []);
  expect((await invite("spy@example.com", foreign)).json().code).toBe("unknown_role");
});

test("an agent gets what it was given, until it is revoked", async () => {
  const agent = (await createAgent(["stock_count.submit", "stock.view"])).json();
  const exchange = () => call("POST", "/v1/agent/access-tokens", { bearer: agent.token });
  expect(await verify((await exchange()).json().accessToken)).toMatchObject({
    sub: agent.id,
    actor: "agent",
    name: "Helper",
    permissions: ["stock.view", "stock_count.submit"],
  });

  const list = await call("GET", `${chef.establishment}/agent-tokens`, { token: chef.token });
  const listed = list.json().find((it: { id: string }) => it.id === agent.id);
  expect(listed.lastUsedAt).not.toBeNull();
  expect(list.body).not.toContain(agent.token);

  const url = `${chef.establishment}/agent-tokens/${agent.id}`;
  expect((await call("DELETE", url, { token: chef.token })).statusCode).toBe(204);
  expect((await exchange()).statusCode).toBe(401);
});

test("an agent never gets to manage people, nor to act as a person", async () => {
  expect((await createAgent(["member.manage"])).statusCode).toBe(403);
  expect((await createAgent(["made.up"])).statusCode).toBe(403);

  const { token } = (await createAgent(["stock.view"])).json();
  expect((await call("GET", "/v1/me", { token })).statusCode).toBe(401);
  expect((await call("GET", "/v1/me", { bearer: token })).statusCode).toBe(401);
  expect((await call("POST", "/v1/agent/access-tokens")).statusCode).toBe(401);
  expect((await call("POST", "/v1/agent/access-tokens", { bearer: chef.token })).statusCode).toBe(
    401,
  );
});

test("someone who left gets no new access token", async () => {
  const token =
    (await accept((await invite("left@example.com", await newRole(chef, "Left", []))).json().token))
      .cookies[0]?.value ?? "";
  const ask = () => call("POST", `${chef.establishment}/access-tokens`, { token });
  expect((await ask()).statusCode).toBe(201);
  await identity.owner.query(
    `UPDATE memberships SET starts_on = '2026-01-01', ends_on = current_date - 2
     WHERE user_id = (SELECT id FROM users WHERE email = 'left@example.com')`,
  );
  expect((await ask()).statusCode).toBe(403);
});
