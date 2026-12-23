import { createPublicKey, type KeyObject } from "node:crypto";
import { type AccessTokenClaims, TOKEN_AUDIENCE, TOKEN_ISSUER } from "@app/contracts";
import { calculateJwkThumbprint, exportJWK, type JWK, SignJWT } from "jose";

const LIFETIME_SECONDS = 300;

/** Signs the short-lived tokens that the other services check on their own. */
export class TokenIssuer {
  readonly #key: KeyObject;
  readonly #publicKey: Promise<JWK & { kid: string }>;

  constructor(key: KeyObject) {
    this.#key = key;
    this.#publicKey = describe(key);
  }

  async issue({ sub, ...claims }: AccessTokenClaims) {
    const { kid } = await this.#publicKey;
    const accessToken = await new SignJWT(claims)
      .setProtectedHeader({ alg: "Ed25519", kid })
      .setSubject(sub)
      .setIssuer(TOKEN_ISSUER)
      .setAudience(TOKEN_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${LIFETIME_SECONDS}s`)
      .sign(this.#key);
    return { accessToken, expiresIn: LIFETIME_SECONDS };
  }

  async publicKeys() {
    return { keys: [await this.#publicKey] };
  }
}

async function describe(key: KeyObject) {
  const jwk = await exportJWK(createPublicKey(key));
  return { ...jwk, alg: "Ed25519", use: "sig", kid: await calculateJwkThumbprint(jwk) };
}
