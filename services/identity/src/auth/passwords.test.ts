import { expect, test } from "vitest";
import { hashPassword, verifyPassword } from "./passwords.ts";

test("accepts the right password and refuses another", async () => {
  const hash = await hashPassword("correct horse battery");

  expect(await verifyPassword(hash, "correct horse battery")).toBe(true);
  expect(await verifyPassword(hash, "correct horse batterz")).toBe(false);
});

test("never gives the same hash twice, nor contains the password", async () => {
  const [first, second] = await Promise.all([hashPassword("same"), hashPassword("same")]);

  expect(first).not.toBe(second);
  expect(first).not.toContain("same");
});

test("accepts an accent typed in one or two characters", async () => {
  const hash = await hashPassword("cr\u00e8me");

  expect(await verifyPassword(hash, "cre\u0300me")).toBe(true);
});

test("fails loudly on a damaged hash", async () => {
  await expect(verifyPassword("$argon2id$oops", "x")).rejects.toThrow("format");
});
