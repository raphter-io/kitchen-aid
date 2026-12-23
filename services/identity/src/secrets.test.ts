import { expect, test } from "vitest";
import { SecretBox, signingKey } from "./secrets.ts";

const box = new SecretBox("a secret of at least 32 characters");
const value = Buffer.from("totp secret");

test("gives back what it encrypted", () => {
  const sealed = box.seal(value, "chef");
  expect(sealed.includes(value)).toBe(false);
  expect(box.open(sealed, "chef")).toEqual(value);
});

test("refuses a value copied to another account, altered, or made with another key", () => {
  const sealed = box.seal(value, "chef");
  expect(() => box.open(sealed, "intruder")).toThrow();
  expect(() =>
    new SecretBox("another secret of 32 characters or more").open(sealed, "chef"),
  ).toThrow();
  sealed.writeUInt8(sealed.readUInt8(sealed.length - 1) ^ 1, sealed.length - 1);
  expect(() => box.open(sealed, "chef")).toThrow();
});

test("the same secret always gives the same signing key", () => {
  const secret = "a secret of at least 32 characters";
  expect(signingKey(secret).equals(signingKey(secret))).toBe(true);
});

test("refuses a short secret", () => {
  expect(() => new SecretBox("short")).toThrow("at least 32");
  expect(() => signingKey("short")).toThrow("at least 32");
});
