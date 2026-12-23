// For tests only: the service's API on a disposable database.
import { fileURLToPath } from "node:url";
import { loadContract } from "@app/contracts/testing";
import { createAdapter, runMigrations } from "@app/shared";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import pg from "pg";
import { AccessModule } from "./access/access.module.ts";
import { AuthModule } from "./auth/auth.module.ts";
import { DatabaseModule } from "./database.module.ts";
import { configureApp } from "./http.ts";
import { InvitationsModule } from "./invitations/invitations.module.ts";
import { createOwner } from "./owner.ts";

export const PASSWORD = "correct horse battery";

interface CallOptions {
  body?: unknown;
  /** Session cookie. */
  token?: string;
  bearer?: string;
}

export async function startIdentity() {
  const container = await new PostgreSqlContainer("postgres:18.7-alpine").start();
  /** Owns the tables: sees and changes everything. */
  const owner = new pg.Pool({ connectionString: container.getConnectionUri() });
  owner.on("error", () => {}); // the database stops before its last connections do
  await owner.query("CREATE ROLE identity_app LOGIN PASSWORD 'test'");
  const migrations = fileURLToPath(new URL("../migrations", import.meta.url));
  await runMigrations(container.getConnectionUri(), migrations);

  const url = new URL(container.getConnectionUri());
  url.username = "identity_app";
  url.password = "test";
  process.env.DATABASE_URL = url.href;
  process.env.TOKEN_SIGNING_SECRET = "test signing secret, 32 characters or more";
  process.env.TWO_FACTOR_SECRET = "test two-factor secret, 32 characters or more";

  const imports = [DatabaseModule, AuthModule, AccessModule, InvitationsModule];
  const module = await Test.createTestingModule({ imports }).compile();
  const adapter = createAdapter();
  const routes: string[] = [];
  adapter.getInstance().addHook("onRoute", (route) => {
    for (const method of [route.method].flat()) {
      if (method !== "HEAD") routes.push(`${method} ${route.url.replace(/:(\w+)/g, "{$1}")}`);
    }
  });
  const app = module.createNestApplication<NestFastifyApplication>(adapter);
  await configureApp(app);
  await app.init();

  const contract = loadContract("identity");

  /** Calls the API and checks the answer against the contract. */
  async function call(method: "GET" | "POST" | "DELETE", url: string, options: CallOptions = {}) {
    const { body, token, bearer } = options;
    const response = await app.inject({
      method,
      url,
      ...(body === undefined ? {} : { payload: body as object }),
      ...(token ? { cookies: { "__Host-session": token } } : {}),
      ...(bearer ? { headers: { authorization: `Bearer ${bearer}` } } : {}),
    });
    contract.check(method, url, response.statusCode, response.body);
    return response;
  }

  const signIn = (email: string, password = PASSWORD, code?: string) =>
    call("POST", "/v1/sessions", { body: { email, password, ...(code ? { code } : {}) } });

  /** Returns the session cookie of a new session. */
  async function signedIn(email: string, code?: string): Promise<string> {
    const token = (await signIn(email, PASSWORD, code)).cookies[0]?.value;
    if (!token) throw new Error("No session cookie");
    return token;
  }

  return {
    owner,
    app,
    routes,
    contract,
    call,
    signIn,
    signedIn,
    newOwner: (name: string) =>
      createOwner(app.get(pg.Pool), {
        email: `${name}@example.com`,
        displayName: name,
        establishment: `${name}'s place`,
        password: PASSWORD,
      }),
    async stop() {
      await app.close();
      await owner.end();
      await container.stop();
    },
  };
}
