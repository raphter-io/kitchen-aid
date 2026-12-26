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
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { CurrentAccess, RequireOneOf } from "../access/token.guard.ts";
import { versionOnly } from "../fields.ts";
import { IdempotencyKey } from "../writes.ts";
import {
  changedProduct,
  newPrice,
  newProduct,
  priceQuery,
  productQuery,
} from "./products.schemas.ts";
import { SupplierProductsService } from "./products.service.ts";

@Controller("v1/supplier-products")
export class SupplierProductsController {
  readonly #products: SupplierProductsService;

  constructor(@Inject(SupplierProductsService) products: SupplierProductsService) {
    this.#products = products;
  }

  @RequireOneOf("supplier.view")
  @Get()
  list(@CurrentAccess() access: AccessTokenClaims, @Query() query: unknown) {
    return this.#products.list(access, parseBody(productQuery, query));
  }

  @RequireOneOf("supplier.view")
  @Get(":productId")
  get(@CurrentAccess() access: AccessTokenClaims, @Param("productId", ParseUUIDPipe) id: string) {
    return this.#products.get(access, id);
  }

  @RequireOneOf("supplier.manage")
  @Post()
  add(
    @CurrentAccess() access: AccessTokenClaims,
    @IdempotencyKey() key: string,
    @Body() body: unknown,
  ) {
    const creation = { key, target: "supplier product", body: parseBody(newProduct, body) };
    return this.#products.add(access, creation);
  }

  @RequireOneOf("supplier.manage")
  @Patch(":productId")
  update(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("productId", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.#products.update(access, id, parseBody(changedProduct, body));
  }

  @RequireOneOf("supplier.manage")
  @Post(":productId/archive")
  @HttpCode(200)
  archive(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("productId", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.#products.archive(access, id, parseBody(versionOnly, body).version);
  }

  @RequireOneOf("supplier.manage")
  @Post(":productId/restore")
  @HttpCode(200)
  restore(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("productId", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.#products.restore(access, id, parseBody(versionOnly, body).version);
  }

  @RequireOneOf("supplier.view")
  @Get(":productId/prices")
  prices(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("productId", ParseUUIDPipe) id: string,
    @Query() query: unknown,
  ) {
    return this.#products.prices(access, id, parseBody(priceQuery, query));
  }

  @RequireOneOf("supplier.manage")
  @Post(":productId/prices")
  addPrice(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("productId", ParseUUIDPipe) id: string,
    @IdempotencyKey() key: string,
    @Body() body: unknown,
  ) {
    const creation = { key, target: `price of ${id}`, body: parseBody(newPrice, body) };
    return this.#products.addPrice(access, id, creation);
  }
}
