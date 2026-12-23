import type { AccessTokenClaims } from "@app/contracts";
import { parseBody } from "@app/shared";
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
import { CurrentAccess, RequireOneOf } from "../access/token.guard.ts";
import { IdempotencyKey } from "../writes.ts";
import { pageQuery } from "./history.ts";
import { StockService, stockQuery } from "./stock.service.ts";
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
  readonly #stock: StockService;

  constructor(
    @Inject(StockCountsService) counts: StockCountsService,
    @Inject(StockMovementsService) movements: StockMovementsService,
    @Inject(StockService) stock: StockService,
  ) {
    this.#counts = counts;
    this.#movements = movements;
    this.#stock = stock;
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
  @Get("stock")
  overview(@CurrentAccess() access: AccessTokenClaims, @Query() query: unknown) {
    return this.#stock.overview(access, parseBody(stockQuery, query));
  }

  @RequireOneOf("stock.view")
  @Get("items/:itemId/stock")
  ofItem(@CurrentAccess() access: AccessTokenClaims, @Param("itemId", ParseUUIDPipe) id: string) {
    return this.#stock.ofItem(access, id);
  }
}
