import { type AccessTokenClaims, storageZoneSaved } from "@app/contracts";
import { ApiError, appendEvent, parseBody, withScope } from "@app/shared";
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
import {
  change,
  checkVersion,
  create,
  IdempotencyKey,
  refuseArchived,
  updateRow,
} from "../writes.ts";

const newZone = z.strictObject({
  name,
  zoneType: z.enum(["chilled", "frozen", "dry"]),
  parentZoneId: z.uuid().nullish(),
});
const changedZone = newZone.partial().extend({ version });
const query = z.strictObject({ archived: flag });

interface StorageZone {
  id: string;
  name: string;
  zoneType: string;
  parentZoneId: string | null;
  archived: boolean;
  version: number;
}

const SELECT = `SELECT id, name, zone_type AS "zoneType", parent_zone_id AS "parentZoneId",
  archived_at IS NOT NULL AS archived, version FROM storage_zones`;

@Controller("v1/storage-zones")
export class StorageZonesController {
  readonly #pool: pg.Pool;

  constructor(@Inject(pg.Pool) pool: pg.Pool) {
    this.#pool = pool;
  }

  @RequireOneOf("stock.view", "stock_count.submit")
  @Get()
  async list(@CurrentAccess() access: AccessTokenClaims, @Query() params: unknown) {
    const { archived } = parseBody(query, params);
    const { rows } = await withScope(this.#pool, { establishmentId: access.establishment }, (db) =>
      db.query<StorageZone>(
        `${SELECT} WHERE archived_at IS NULL OR $1 ORDER BY name COLLATE "fr-x-icu", id`,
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
    const body = parseBody(newZone, request);
    return create(this.#pool, access, { key, target: "storage zone", body }, async (db) => {
      await checkParent(db, undefined, body.parentZoneId);
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO storage_zones (establishment_id, name, zone_type, parent_zone_id)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [access.establishment, body.name, body.zoneType, body.parentZoneId],
      );
      return announce(db, access, rows[0]?.id ?? "");
    });
  }

  @RequireOneOf("zone.manage")
  @Patch(":zoneId")
  update(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("zoneId", ParseUUIDPipe) id: string,
    @Body() request: unknown,
  ) {
    const body = parseBody(changedZone, request);
    return change(this.#pool, access, async (db) => {
      refuseArchived(checkVersion(await find(db, id), body.version));
      await checkParent(db, id, body.parentZoneId);
      await updateRow(db, "storage_zones", id, {
        name: body.name,
        zone_type: body.zoneType,
        parent_zone_id: body.parentZoneId,
      });
      return announce(db, access, id);
    });
  }

  @RequireOneOf("zone.manage")
  @Post(":zoneId/archive")
  @HttpCode(200)
  archive(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("zoneId", ParseUUIDPipe) id: string,
    @Body() request: unknown,
  ) {
    const { version } = parseBody(versionOnly, request);
    return change(this.#pool, access, async (db) => {
      refuseArchived(checkVersion(await find(db, id), version));
      const { rowCount } = await db.query(
        `SELECT FROM item_storage_zones z JOIN items i ON i.id = z.item_id
           WHERE z.zone_id = $1 AND i.archived_at IS NULL
         UNION ALL SELECT FROM storage_zones WHERE parent_zone_id = $1 AND archived_at IS NULL
         LIMIT 1`,
        [id],
      );
      if (rowCount) throw new ApiError(409, "in_use", "Items or sub-zones are still in this zone");
      await updateRow(db, "storage_zones", id, { archived_at: new Date() });
      return announce(db, access, id);
    });
  }

  @RequireOneOf("zone.manage")
  @Post(":zoneId/restore")
  @HttpCode(200)
  restore(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("zoneId", ParseUUIDPipe) id: string,
    @Body() request: unknown,
  ) {
    const { version } = parseBody(versionOnly, request);
    return change(this.#pool, access, async (db) => {
      const zone = checkVersion(await find(db, id), version);
      await checkParent(db, id, zone.parentZoneId);
      await updateRow(db, "storage_zones", id, { archived_at: null });
      return announce(db, access, id);
    });
  }
}

const find = async (db: pg.PoolClient, id: string) =>
  (await db.query<StorageZone>(`${SELECT} WHERE id = $1`, [id])).rows[0];

/** Zones have two levels at most: a zone, and the sub-zones in it. */
async function checkParent(
  db: pg.PoolClient,
  id: string | undefined,
  parentId: string | null | undefined,
): Promise<void> {
  if (!parentId) return;
  const parent = await find(db, parentId);
  const { rowCount: children } = await db.query(
    "SELECT FROM storage_zones WHERE parent_zone_id = $1 LIMIT 1",
    [id],
  );
  if (!parent || parent.archived || parent.parentZoneId || parentId === id || children) {
    throw new ApiError(400, "invalid_parent_zone", "A sub-zone goes in an active top-level zone");
  }
}

async function announce(
  db: pg.PoolClient,
  access: AccessTokenClaims,
  id: string,
): Promise<StorageZone> {
  const zone = await find(db, id);
  if (!zone) throw new Error("The storage zone just written is missing");
  await appendEvent(db, {
    type: storageZoneSaved.shape.type.value,
    data: {
      establishmentId: access.establishment,
      zoneId: id,
      name: zone.name,
      archived: zone.archived,
      version: zone.version,
      actor: { type: access.actor, id: access.sub },
    },
  });
  return zone;
}
