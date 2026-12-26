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
import { needsQuery, newProduction, productionQuery } from "./productions.schemas.ts";
import { ProductionsService } from "./productions.service.ts";

@Controller("v1")
export class ProductionsController {
  readonly #productions: ProductionsService;

  constructor(@Inject(ProductionsService) productions: ProductionsService) {
    this.#productions = productions;
  }

  @RequireOneOf("recipe.view", "stock_movement.create")
  @Get("recipes/:recipeId/needs")
  needs(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("recipeId", ParseUUIDPipe) id: string,
    @Query() query: unknown,
  ) {
    return this.#productions.needs(access, id, parseBody(needsQuery, query));
  }

  @RequireOneOf("stock_movement.create")
  @Post("productions")
  record(
    @CurrentAccess() access: AccessTokenClaims,
    @IdempotencyKey() key: string,
    @Body() body: unknown,
  ) {
    const creation = { key, target: "production", body: parseBody(newProduction, body) };
    return this.#productions.record(access, creation);
  }

  @RequireOneOf("stock_movement.view", "stock_movement.create")
  @Get("productions")
  list(@CurrentAccess() access: AccessTokenClaims, @Query() query: unknown) {
    return this.#productions.list(access, parseBody(productionQuery, query));
  }

  @RequireOneOf("stock_movement.view", "stock_movement.create")
  @Get("productions/:productionId")
  get(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("productionId", ParseUUIDPipe) id: string,
  ) {
    return this.#productions.get(access, id);
  }

  @RequireOneOf("stock_movement.create")
  @Post("productions/:productionId/cancel")
  @HttpCode(200)
  cancel(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("productionId", ParseUUIDPipe) id: string,
  ) {
    return this.#productions.cancel(access, id);
  }
}
