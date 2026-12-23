import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  hkdfSync,
  type KeyObject,
  randomBytes,
} from "node:crypto";

const MIN_SECRET_LENGTH = 32;

/** Turns a secret setting into a 256-bit key that is used for `purpose` only. */
function deriveKey(secret: string, purpose: string): Buffer {
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`The ${purpose} secret must have at least ${MIN_SECRET_LENGTH} characters`);
  }
  return Buffer.from(hkdfSync("sha256", secret, "", purpose, 32));
}

const IV_LENGTH = 12;
const TAG_LENGTH = 16;

/** Encrypts small values with AES-256-GCM. A value only decrypts for the owner it was made for. */
export class SecretBox {
  readonly #key: Buffer;

  constructor(secret: string) {
    this.#key = deriveKey(secret, "two-factor");
  }

  seal(value: Buffer, owner: string): Buffer {
    const iv = randomBytes(IV_LENGTH);
    const cipher = createCipheriv("aes-256-gcm", this.#key, iv).setAAD(Buffer.from(owner));
    const data = Buffer.concat([cipher.update(value), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), data]);
  }

  open(sealed: Buffer, owner: string): Buffer {
    const iv = sealed.subarray(0, IV_LENGTH);
    const tag = sealed.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
    const decipher = createDecipheriv("aes-256-gcm", this.#key, iv, { authTagLength: TAG_LENGTH })
      .setAAD(Buffer.from(owner))
      .setAuthTag(tag);
    const data = sealed.subarray(IV_LENGTH + TAG_LENGTH);
    return Buffer.concat([decipher.update(data), decipher.final()]);
  }
}

// An Ed25519 private key in PKCS #8 is this header followed by its 32 bytes.
const ED25519_HEADER = Buffer.from("302e020100300506032b657004220420", "hex");

export const signingKey = (secret: string): KeyObject =>
  createPrivateKey({
    key: Buffer.concat([ED25519_HEADER, deriveKey(secret, "token-signing")]),
    format: "der",
    type: "pkcs8",
  });

export const newToken = () => randomBytes(32).toString("base64url");

/**
 * Only this hash of a random token is stored: reading the database does not give usable
 * tokens. A slow hash is for passwords, which can be guessed.
 */
export const hashToken = (token: string) => createHash("sha256").update(token).digest();
