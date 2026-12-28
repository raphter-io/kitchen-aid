// For tests only: the service's API on a disposable database.
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { AccessTokenClaims } from "@app/contracts";
import { loadContract } from "@app/contracts/testing";
import { createAdapter, runMigrations, useApiErrors, withScope } from "@app/shared";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import pg from "pg";
import { AccessModule } from "./access/access.module.ts";
import { TOKEN_VERIFIER } from "./access/token.guard.ts";
import { CatalogModule } from "./catalog.module.ts";
import { DatabaseModule } from "./database.module.ts";
import { replicaHandlers } from "./replicas.ts";

export const CHEF = [
  "stock.view",
  "stock_count.submit",
  "stock_movement.create",
  "stock_movement.view",
  "item.create",
  "item.update",
  "item.archive",
  "threshold.update",
  "zone.manage",
  "supplier.view",
  "supplier.manage",
  "order.prepare",
  "order.send",
  "recipe.view",
  "recipe.manage",
];

type Method = "GET" | "POST" | "PATCH";

export async function startCatalog() {
  const container = await new PostgreSqlContainer("postgres:18.7-alpine").start();
  /** Owns the tables: sees and changes everything. */
  const owner = new pg.Pool({ connectionString: container.getConnectionUri() });
  owner.on("error", () => {}); // the database stops before its last connections do
  await owner.query("CREATE ROLE catalog_app LOGIN PASSWORD 'test'");
  const migrations = fileURLToPath(new URL("../migrations", import.meta.url));
  await runMigrations(container.getConnectionUri(), migrations);

  const url = new URL(container.getConnectionUri());
  url.username = "catalog_app";
  url.password = "test";
  process.env.DATABASE_URL = url.href;

  // Tokens have their own tests: here, a token is just what it says.
  const readToken = async (token: string) => JSON.parse(Buffer.from(token, "base64url").toString());
  const module = await Test.createTestingModule({
    imports: [DatabaseModule, AccessModule, CatalogModule],
  })
    .overrideProvider(TOKEN_VERIFIER)
    .useValue(readToken)
    .compile();
  const adapter = createAdapter();
  const routes: string[] = [];
  adapter.getInstance().addHook("onRoute", (route) => {
    for (const method of [route.method].flat()) {
      if (method !== "HEAD") routes.push(`${method} ${route.url.replace(/:(\w+)/g, "{$1}")}`);
    }
  });
  const app = module.createNestApplication<NestFastifyApplication>(adapter);
  useApiErrors(app);
  await app.init();

  const contract = loadContract("catalog");

  /** Someone in an establishment. Every answer they get is checked against the contract. */
  function person(
    establishment: string,
    permissions = CHEF,
    actor: "user" | "agent" = "user",
    name?: string,
  ) {
    const claims: AccessTokenClaims = {
      sub: randomUUID(),
      actor,
      establishment,
      permissions,
      ...(name && { name }),
    };
    const token = Buffer.from(JSON.stringify(claims)).toString("base64url");
    async function call(method: Method, url: string, body?: unknown, key: string = randomUUID()) {
      const response = await app.inject({
        method,
        url,
        headers: {
          authorization: `Bearer ${token}`,
          ...(method === "POST" && key ? { "idempotency-key": key } : {}),
        },
        ...(body === undefined ? {} : { payload: body as object }),
      });
      contract.check(method, url.split("?")[0] ?? "", response.statusCode, response.body);
      return response;
    }
    return { id: claims.sub, call };
  }

  /** Announces a new establishment the way identity does. Returns its id. */
  async function newEstablishment(name: string): Promise<string> {
    const establishmentId = randomUUID();
    const type = "identity.establishment.saved.v1";
    const data = {
      establishmentId,
      name,
      timezone: "Europe/Paris",
      serviceDayCutoff: "04:00:00",
      version: 1,
    };
    const event = { id: randomUUID(), type, occurredAt: new Date().toISOString(), data };
    await withScope(app.get(pg.Pool), {}, async (db) => replicaHandlers[type]?.(db, event));
    return establishmentId;
  }

  return {
    owner,
    routes,
    contract,
    person,
    newEstablishment,
    async stop() {
      await app.close();
      await owner.end();
      await container.stop();
    },
  };
}
