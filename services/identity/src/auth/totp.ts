import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// What authenticator apps support everywhere (RFC 6238).
const PERIOD_SECONDS = 30;
const DIGITS = 6;

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32(bytes: Buffer): string {
  const bits = [...bytes].map((byte) => byte.toString(2).padStart(8, "0")).join("");
  return (bits.match(/.{1,5}/g) ?? [])
    .map((chunk) => ALPHABET[Number.parseInt(chunk.padEnd(5, "0"), 2)])
    .join("");
}

export const stepAt = (date: Date) => Math.floor(date.getTime() / 1000 / PERIOD_SECONDS);

export function totpCode(secret: Buffer, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", secret).update(counter).digest();
  const offset = mac.readUInt8(mac.length - 1) & 0xf;
  const number = mac.readUInt32BE(offset) & 0x7fffffff;
  return String(number % 10 ** DIGITS).padStart(DIGITS, "0");
}

/** Finds the period a code belongs to. One period either side makes up for clock drift. */
export function matchTotp(secret: Buffer, code: string, now = new Date()): number | undefined {
  if (!/^\d{6}$/.test(code)) return undefined;
  const current = stepAt(now);
  return [current, current - 1, current + 1].find((step) =>
    timingSafeEqual(Buffer.from(totpCode(secret, step)), Buffer.from(code)),
  );
}

/** 80 random bits, in groups that are easy to copy by hand. */
export const newRecoveryCode = () => (base32(randomBytes(10)).match(/.{4}/g) ?? []).join("-");

export const normalizeCode = (code: string) => code.replaceAll(/[\s-]/g, "").toUpperCase();

/** What an authenticator app shows for a secret typed by hand. For tests and checks. */
export function authenticatorCode(secret: string, shift = 0): string {
  const bits = [...secret].map((c) => ALPHABET.indexOf(c).toString(2).padStart(5, "0")).join("");
  const bytes = (bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2));
  return totpCode(Buffer.from(bytes), stepAt(new Date()) + shift);
}
