import { argon2, randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";

const derive = promisify(argon2);

// Minimum recommended by OWASP for Argon2id: 19 MiB, 2 passes, 1 lane.
const MEMORY = 19_456;
const PASSES = 2;
const LANES = 1;

export const newPassword = z.string().min(12).max(128);

const base64 = (bytes: Buffer) => bytes.toString("base64").replace(/=+$/, "");

/** The same password can be typed as different Unicode sequences depending on the keyboard. */
const normalize = (password: string) => password.normalize("NFKC");

export async function hashPassword(password: string): Promise<string> {
  const nonce = randomBytes(16);
  const key = await derive("argon2id", {
    message: normalize(password),
    nonce,
    memory: MEMORY,
    passes: PASSES,
    parallelism: LANES,
    tagLength: 32,
  });
  return `$argon2id$v=19$m=${MEMORY},t=${PASSES},p=${LANES}$${base64(nonce)}$${base64(key)}`;
}

const FORMAT = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([^$]+)\$([^$]+)$/;

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  const [, memory, passes, lanes, nonce, key] = FORMAT.exec(hash) ?? [];
  if (!nonce || !key) throw new Error("Unknown password hash format");
  const expected = Buffer.from(key, "base64");
  const actual = await derive("argon2id", {
    message: normalize(password),
    nonce: Buffer.from(nonce, "base64"),
    memory: Number(memory),
    passes: Number(passes),
    parallelism: Number(lanes),
    tagLength: expected.length,
  });
  return timingSafeEqual(actual, expected);
}
