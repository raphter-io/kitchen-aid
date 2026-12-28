import type { AccessTokenClaims } from "@app/contracts";
import { ApiError, parseBody, withScope } from "@app/shared";
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import pg from "pg";
import { z } from "zod";
import { CurrentAccess, RequireOneOf } from "../access/token.guard.ts";
import { flag, name, version, versionOnly } from "../fields.ts";
import { compare, record } from "../journal/record.ts";
import {
  change,
  checkVersion,
  create,
  IdempotencyKey,
  refuseArchived,
  updateRow,
} from "../writes.ts";

const position = z.int().min(0).max(1000);
const newCategory = z.strictObject({ name, position: position.optional() });
const changedCategory = newCategory.partial().extend({ version });
const query = z.strictObject({ archived: flag });

interface Category {
  id: string;
  name: string;
  position: number;
  archived: boolean;
  version: number;
}

const SELECT = `SELECT id, name, position, archived_at IS NOT NULL AS archived, version
  FROM categories`;

@Controller("v1/categories")
export class CategoriesController {
  readonly #pool: pg.Pool;

  constructor(@Inject(pg.Pool) pool: pg.Pool) {
    this.#pool = pool;
  }

  @RequireOneOf("stock.view", "stock_count.submit")
  @Get()
  async list(@CurrentAccess() access: AccessTokenClaims, @Query() params: unknown) {
    const { archived } = parseBody(query, params);
    const { rows } = await withScope(this.#pool, { establishmentId: access.establishment }, (db) =>
      db.query<Category>(
        `${SELECT} WHERE archived_at IS NULL OR $1
           ORDER BY position, name COLLATE "fr-x-icu", id`,
        [archived],
      ),
    );
    return rows;
  }

  @RequireOneOf("zone.manage")
  @Post()
  add(
    @CurrentAccess() access: AccessTokenClaims,
    @IdempotencyKey() key: string,
    @Body() request: unknown,
  ) {
    const body = parseBody(newCategory, request);
    return create(this.#pool, access, { key, target: "category", body }, async (db) => {
      // Last by default.
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO categories (establishment_id, name, position)
         VALUES ($1, $2, coalesce($3, (SELECT coalesce(max(position), 0) + 1 FROM categories)))
         RETURNING id`,
        [access.establishment, body.name, body.position],
      );
      return tell(db, access, rows[0]?.id ?? "", "added");
    });
  }

  @RequireOneOf("zone.manage")
  @Patch(":categoryId")
  update(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("categoryId", ParseUUIDPipe) id: string,
    @Body() request: unknown,
  ) {
    const { version, ...columns } = parseBody(changedCategory, request);
    return change(this.#pool, access, async (db) => {
      const category = checkVersion(await find(db, id), version);
      refuseArchived(category);
      await updateRow(db, "categories", id, columns);
      return tell(db, access, id, "changed", category);
    });
  }

  @RequireOneOf("zone.manage")
  @Post(":categoryId/archive")
  @HttpCode(200)
  archive(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("categoryId", ParseUUIDPipe) id: string,
    @Body() request: unknown,
  ) {
    const { version } = parseBody(versionOnly, request);
    return change(this.#pool, access, async (db) => {
      refuseArchived(checkVersion(await find(db, id), version));
      const { rowCount } = await db.query(
        "SELECT FROM items WHERE category_id = $1 AND archived_at IS NULL LIMIT 1",
        [id],
      );
      if (rowCount) throw new ApiError(409, "in_use", "Items still have this category");
      await updateRow(db, "categories", id, { archived_at: new Date() });
      return tell(db, access, id, "archived");
    });
  }

  @RequireOneOf("zone.manage")
  @Post(":categoryId/restore")
  @HttpCode(200)
  restore(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("categoryId", ParseUUIDPipe) id: string,
    @Body() request: unknown,
  ) {
    const { version } = parseBody(versionOnly, request);
    return change(this.#pool, access, async (db) => {
      const category = checkVersion(await find(db, id), version);
      if (!category.archived) return category;
      await updateRow(db, "categories", id, { archived_at: null });
      return tell(db, access, id, "restored");
    });
  }
}

const find = async (db: pg.PoolClient, id: string) =>
  (await db.query<Category>(`${SELECT} WHERE id = $1`, [id])).rows[0];

const describe = ({ name, position }: Category) => ({ name, position });

/** Records the change for the journal. Returns the category as it now stands. */
async function tell(
  db: pg.PoolClient,
  access: AccessTokenClaims,
  id: string,
  action: "added" | "changed" | "archived" | "restored",
  before?: Category,
): Promise<Category> {
  const category = await find(db, id);
  if (!category) throw new Error("The category just written is missing");
  const edited = action === "added" || action === "changed";
  const changes = edited ? compare(before && describe(before), describe(category)) : [];
  const subject = { type: "category" as const, id, name: category.name };
  await record(db, access, { action, subject, changes });
  return category;
}
