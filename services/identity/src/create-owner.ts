// Creates the first account. There is no public sign-up.
// The password is read from standard input, to stay out of the shell history.
import { text } from "node:stream/consumers";
import { requireEnv } from "@app/shared";
import pg from "pg";
import { z } from "zod";
import { createOwner } from "./owner.ts";

const [email, displayName, establishment] = process.argv.slice(2);
if (!z.email().safeParse(email).success || !email || !displayName || !establishment) {
  console.error(
    "Usage: create-owner.js <email> <display name> <establishment>  (password on stdin)",
  );
  process.exit(2);
}
if (process.stdin.isTTY) console.error("Type the password, then Enter and Ctrl+D:");
const password = (await text(process.stdin)).replace(/\r?\n$/, "");

const pool = new pg.Pool({ connectionString: requireEnv(["DATABASE_URL"]).DATABASE_URL });
try {
  console.log(await createOwner(pool, { email, displayName, establishment, password }));
} finally {
  await pool.end();
}
