import {
  type AccessTokenClaims,
  accessTokenClaims,
  TOKEN_AUDIENCE,
  TOKEN_ISSUER,
} from "@app/contracts";
import { createRemoteJWKSet, errors, jwtVerify } from "jose";

export type TokenVerifier = (token: string) => Promise<AccessTokenClaims | undefined>;

/** Not the caller's fault: the public keys could not be read. */
const isOutage = (error: unknown) =>
  !(error instanceof errors.JOSEError) ||
  error instanceof errors.JWKSTimeout ||
  error.code === "ERR_JOSE_GENERIC";

/**
 * Checks access tokens with the identity service's public keys, which are kept in
 * memory: identity is not called for each request. Returns undefined for a bad token.
 */
export function createTokenVerifier(keysUrl: string): TokenVerifier {
  const keys = createRemoteJWKSet(new URL(keysUrl));
  return async (token) => {
    try {
      const { payload } = await jwtVerify(token, keys, {
        algorithms: ["Ed25519"],
        issuer: TOKEN_ISSUER,
        audience: TOKEN_AUDIENCE,
        requiredClaims: ["exp"],
        clockTolerance: 5,
      });
      return accessTokenClaims.safeParse(payload).data;
    } catch (error) {
      if (isOutage(error)) throw error;
      return undefined;
    }
  };
}
