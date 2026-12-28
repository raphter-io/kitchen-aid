import { z } from "zod";

export const TOKEN_ISSUER = "identity";
export const TOKEN_AUDIENCE = "services";

/** What an access token says about its holder, besides its dates. */
export const accessTokenClaims = z.object({
  sub: z.uuid(),
  actor: z.enum(["user", "agent"]),
  establishment: z.uuid(),
  permissions: z.array(z.string()),
  /** Of an agent, as the chef named it. People are announced by events. */
  name: z.string().optional(),
});

export type AccessTokenClaims = z.infer<typeof accessTokenClaims>;
