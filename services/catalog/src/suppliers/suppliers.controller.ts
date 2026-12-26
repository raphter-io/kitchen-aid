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
import { z } from "zod";
import { CurrentAccess, RequireOneOf } from "../access/token.guard.ts";
import { flag, versionOnly } from "../fields.ts";
import { IdempotencyKey } from "../writes.ts";
import { changedSupplier, newSupplier } from "./suppliers.schemas.ts";
import { SuppliersService } from "./suppliers.service.ts";

const query = z.strictObject({ archived: flag });

@Controller("v1/suppliers")
export class SuppliersController {
  readonly #suppliers: SuppliersService;

  constructor(@Inject(SuppliersService) suppliers: SuppliersService) {
    this.#suppliers = suppliers;
  }

  @RequireOneOf("supplier.view")
  @Get()
  list(@CurrentAccess() access: AccessTokenClaims, @Query() params: unknown) {
    return this.#suppliers.list(access, parseBody(query, params).archived);
  }

  @RequireOneOf("supplier.view")
  @Get(":supplierId")
  get(@CurrentAccess() access: AccessTokenClaims, @Param("supplierId", ParseUUIDPipe) id: string) {
    return this.#suppliers.get(access, id);
  }

  @RequireOneOf("supplier.manage")
  @Post()
  add(
    @CurrentAccess() access: AccessTokenClaims,
    @IdempotencyKey() key: string,
    @Body() body: unknown,
  ) {
    const creation = { key, target: "supplier", body: parseBody(newSupplier, body) };
    return this.#suppliers.add(access, creation);
  }

  @RequireOneOf("supplier.manage")
  @Patch(":supplierId")
  update(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("supplierId", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.#suppliers.update(access, id, parseBody(changedSupplier, body));
  }

  @RequireOneOf("supplier.manage")
  @Post(":supplierId/archive")
  @HttpCode(200)
  archive(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("supplierId", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.#suppliers.archive(access, id, parseBody(versionOnly, body).version);
  }

  @RequireOneOf("supplier.manage")
  @Post(":supplierId/restore")
  @HttpCode(200)
  restore(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("supplierId", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.#suppliers.restore(access, id, parseBody(versionOnly, body).version);
  }
}
