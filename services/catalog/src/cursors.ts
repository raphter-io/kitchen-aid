import { ApiError } from "@app/shared";

// Lists sorted by name are read page by page. The cursor is the last row already read.

export const nameCursor = (name: string, id: string) =>
  Buffer.from(JSON.stringify([name, id])).toString("base64url");

export function readNameCursor(cursor: string | undefined): [string, string] | [null, null] {
  if (!cursor) return [null, null];
  try {
    const [name, id] = JSON.parse(Buffer.from(cursor, "base64url").toString());
    if (typeof name === "string" && /^[0-9a-f-]{36}$/.test(id)) return [name, id];
  } catch {}
  throw new ApiError(400, "invalid_request", "Invalid: cursor");
}
