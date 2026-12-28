import createClient from "openapi-fetch";
import type { paths as CatalogPaths, components as catalog } from "./generated/catalog.ts";
import type { paths as IdentityPaths, components as identity } from "./generated/identity.ts";

export type Me = identity["schemas"]["Me"];
export type AgentToken = identity["schemas"]["AgentToken"];
export type NewAgentToken = identity["schemas"]["NewAgentToken"];
export type NewInvitation = identity["schemas"]["NewInvitation"];
export type Item = catalog["schemas"]["Item"];
export type ChangeItem = catalog["schemas"]["ChangeItem"];
export type StorageZone = catalog["schemas"]["StorageZone"];
export type ZoneType = StorageZone["zoneType"];
export type SpokenQuantity = catalog["schemas"]["SpokenQuantity"];
export type Actor = catalog["schemas"]["Actor"];
export type StockCount = catalog["schemas"]["StockCount"];
export type MovementType = catalog["schemas"]["NewStockMovements"]["type"];
export type Supplier = catalog["schemas"]["Supplier"];
export type ChangeSupplier = catalog["schemas"]["ChangeSupplier"];
export type SupplierProduct = catalog["schemas"]["SupplierProduct"];
export type ChangeSupplierProduct = catalog["schemas"]["ChangeSupplierProduct"];
export type PurchaseOrder = catalog["schemas"]["PurchaseOrder"];
export type NewPurchaseOrder = catalog["schemas"]["NewPurchaseOrder"];
export type OrderNeed = catalog["schemas"]["OrderNeeds"]["needs"][number];
export type Recipe = catalog["schemas"]["Recipe"];
export type RecipeLine = catalog["schemas"]["RecipeLine"];
export type ChangeRecipe = catalog["schemas"]["ChangeRecipe"];
export type RecipeNeed = catalog["schemas"]["RecipeNeeds"]["lines"][number];
export type NewProduction = catalog["schemas"]["NewProduction"];
export type Production = catalog["schemas"]["Production"];
export type JournalEntry = catalog["schemas"]["JournalEntry"];
export type JournalActor = catalog["schemas"]["JournalActor"];
export type Category = catalog["schemas"]["Category"];
export type ReferenceData = catalog["schemas"]["ReferenceData"];

/** A request that did not succeed. `code` comes from the API, or is `network`. */
export class ApiFailure extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status = 0) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

/** Returns the answer, or throws an `ApiFailure`. */
export async function read<Data>(
  request: Promise<{ data?: Data; error?: unknown; response: Response }>,
): Promise<Data> {
  let result: Awaited<typeof request>;
  try {
    result = await request;
  } catch (error) {
    throw error instanceof ApiFailure ? error : new ApiFailure("network");
  }
  const { data, error, response } = result;
  if (response.ok) return data as Data;
  const code = (error as { code?: unknown } | undefined)?.code;
  // A full page load, so that nothing of the previous person stays in memory.
  if (code === "not_signed_in") location.replace("/connexion");
  throw new ApiFailure(typeof code === "string" ? code : "unavailable", response.status);
}

export const identityApi = createClient<IdentityPaths>({ baseUrl: "/api/identity" });

const RENEW_BEFORE_MS = 60_000;

/**
 * Calls the catalog for one establishment. The access token only lives in memory, and is
 * renewed shortly before it expires.
 */
export function createCatalogApi(establishmentId: string) {
  let current: { value: string; until: number } | undefined;
  let renewal: Promise<string> | undefined;

  async function renew(): Promise<string> {
    const { accessToken, expiresIn } = await read(
      identityApi.POST("/v1/establishments/{establishmentId}/access-tokens", {
        params: { path: { establishmentId } },
      }),
    );
    current = { value: accessToken, until: performance.now() + expiresIn * 1000 - RENEW_BEFORE_MS };
    return accessToken;
  }

  function token(): Promise<string> | string {
    if (current && performance.now() < current.until) return current.value;
    renewal ??= renew().finally(() => {
      renewal = undefined;
    });
    return renewal;
  }

  const client = createClient<CatalogPaths>({ baseUrl: "/api/catalog" });
  client.use({
    async onRequest({ request }) {
      request.headers.set("authorization", `Bearer ${await token()}`);
      return request;
    },
    onResponse({ response }) {
      if (response.status === 401) current = undefined; // the next call asks for a new one
    },
  });
  return client;
}

export type CatalogApi = ReturnType<typeof createCatalogApi>;
