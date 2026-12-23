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
  Post,
  Query,
} from "@nestjs/common";
import pg from "pg";
import { CurrentAccess, RequireOneOf } from "../access/token.guard.ts";
import { IdempotencyKey } from "../writes.ts";
import { pageQuery } from "./history.ts";
import { newStockCount, StockCountsService } from "./stock-counts.service.ts";
import {
  movementQuery,
  newMovements,
  newTransfer,
  StockMovementsService,
} from "./stock-movements.service.ts";

@Controller("v1")
export class StockController {
  readonly #counts: StockCountsService;
  readonly #movements: StockMovementsService;
  readonly #pool: pg.Pool;

  constructor(
    @Inject(StockCountsService) counts: StockCountsService,
    @Inject(StockMovementsService) movements: StockMovementsService,
    @Inject(pg.Pool) pool: pg.Pool,
  ) {
    this.#counts = counts;
    this.#movements = movements;
    this.#pool = pool;
  }

  @RequireOneOf("stock_count.submit")
  @Post("stock-counts")
  submit(
    @CurrentAccess() access: AccessTokenClaims,
    @IdempotencyKey() key: string,
    @Body() body: unknown,
  ) {
    const creation = { key, target: "stock count", body: parseBody(newStockCount, body) };
    return this.#counts.submit(access, creation);
  }

  @RequireOneOf("stock.view")
  @Get("stock-counts")
  list(@CurrentAccess() access: AccessTokenClaims, @Query() query: unknown) {
    return this.#counts.list(access, parseBody(pageQuery, query));
  }

  @RequireOneOf("stock.view")
  @Get("stock-counts/:countId")
  get(@CurrentAccess() access: AccessTokenClaims, @Param("countId", ParseUUIDPipe) id: string) {
    return this.#counts.get(access, id);
  }

  @RequireOneOf("stock_movement.create")
  @Post("stock-movements")
  record(
    @CurrentAccess() access: AccessTokenClaims,
    @IdempotencyKey() key: string,
    @Body() body: unknown,
  ) {
    const creation = { key, target: "stock movements", body: parseBody(newMovements, body) };
    return this.#movements.record(access, creation);
  }

  @RequireOneOf("stock_movement.create")
  @Post("stock-transfers")
  transfer(
    @CurrentAccess() access: AccessTokenClaims,
    @IdempotencyKey() key: string,
    @Body() body: unknown,
  ) {
    const creation = { key, target: "stock transfer", body: parseBody(newTransfer, body) };
    return this.#movements.transfer(access, creation);
  }

  @RequireOneOf("stock_movement.create")
  @Post("stock-movements/:movementId/cancel")
  @HttpCode(200)
  cancel(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("movementId", ParseUUIDPipe) id: string,
  ) {
    return this.#movements.cancel(access, id);
  }

  @RequireOneOf("stock_movement.view")
  @Get("stock-movements")
  movements(@CurrentAccess() access: AccessTokenClaims, @Query() query: unknown) {
    return this.#movements.list(access, parseBody(movementQuery, query));
  }

  @RequireOneOf("stock.view")
  @Get("items/:itemId/stock")
  async ofItem(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("itemId", ParseUUIDPipe) id: string,
  ) {
    const { rows } = await withScope(this.#pool, { establishmentId: access.establishment }, (db) =>
      db.query(
        `SELECT i.id AS "itemId", i.base_unit_code AS "baseUnit",
             coalesce(sum(s.quantity), 0)::float AS quantity,
             max(s.counted_at) AS "lastCountedAt",
             coalesce(json_agg(json_build_object('zoneId', s.zone_id,
               'quantity', s.quantity::float, 'countedAt', s.counted_at) ORDER BY s.zone_id)
               FILTER (WHERE s.item_id IS NOT NULL), '[]') AS places
           FROM items i LEFT JOIN stock_at(now(), ARRAY[$1::uuid]) s ON s.item_id = i.id
           WHERE i.id = $1 GROUP BY i.id`,
        [id],
      ),
    );
    if (!rows[0]) throw new ApiError(404, "not_found", "Nothing here has this id");
    return rows[0];
  }
}
