import type { AccessTokenClaims } from "@app/contracts";

/** What things cost is for those who see the suppliers' prices. */
export const seesCosts = (access: AccessTokenClaims) =>
  access.permissions.includes("supplier.view");
