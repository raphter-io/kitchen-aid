import { expect, test } from "vitest";
import { base32, matchTotp, newRecoveryCode, stepAt, totpCode } from "./totp.ts";

const secret = Buffer.from("12345678901234567890");

// Last 6 digits of the SHA-1 examples in RFC 6238, appendix B.
test.each([
  [59, "287082"],
  [1111111109, "081804"],
  [1111111111, "050471"],
  [1234567890, "005924"],
  [2000000000, "279037"],
  [20000000000, "353130"],
])("follows the standard at %i seconds", (seconds, code) => {
  expect(totpCode(secret, stepAt(new Date(seconds * 1000)))).toBe(code);
});

test("writes a secret the way authenticator apps read it", () => {
  expect(base32(secret)).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
});

test("accepts the code of the previous and next period, no further", () => {
  const now = new Date("2026-12-23T12:00:00Z");
  const step = stepAt(now);
  const accepted = [-2, -1, 0, 1, 2].map((gap) =>
    matchTotp(secret, totpCode(secret, step + gap), now),
  );
  expect(accepted).toEqual([undefined, step - 1, step, step + 1, undefined]);
});

test("recovery codes are random and readable", () => {
  expect(newRecoveryCode()).toMatch(/^([A-Z2-7]{4}-){3}[A-Z2-7]{4}$/);
  expect(newRecoveryCode()).not.toBe(newRecoveryCode());
});
