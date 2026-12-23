import { z } from "zod";

// Building blocks of the request schemas.

export const name = z.string().trim().min(1).max(100);
export const version = z.int().min(1);
export const versionOnly = z.strictObject({ version });

/** At most 3 decimals, which is what the database keeps. */
export const quantity = z.number().min(0).max(1_000_000_000).multipleOf(0.001);

/** A query parameter: the text `true` or `false`. */
export const flag = z
  .enum(["true", "false"])
  .default("false")
  .transform((value) => value === "true");
