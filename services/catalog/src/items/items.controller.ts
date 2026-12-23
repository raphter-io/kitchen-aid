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
  changedItem,
  changedPackaging,
  itemQuery,
  newItem,
  newPackaging,
} from "./items.schemas.ts";
import { ItemsService } from "./items.service.ts";

@Controller("v1/items")
export class ItemsController {
  readonly #items: ItemsService;

  constructor(@Inject(ItemsService) items: ItemsService) {
    this.#items = items;
  }

  @RequireOneOf("stock.view", "stock_count.submit")
  @Get()
  list(@CurrentAccess() access: AccessTokenClaims, @Query() query: unknown) {
    return this.#items.list(access, parseBody(itemQuery, query));
  }

  @RequireOneOf("stock.view", "stock_count.submit")
  @Get(":itemId")
  get(@CurrentAccess() access: AccessTokenClaims, @Param("itemId", ParseUUIDPipe) id: string) {
    return this.#items.get(access, id);
  }

  @RequireOneOf("item.create")
  @Post()
  add(
    @CurrentAccess() access: AccessTokenClaims,
    @IdempotencyKey() key: string,
    @Body() body: unknown,
  ) {
    return this.#items.add(access, { key, target: "item", body: parseBody(newItem, body) });
  }

  @RequireOneOf("item.update")
  @Patch(":itemId")
  update(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("itemId", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.#items.update(access, id, parseBody(changedItem, body));
  }

  @RequireOneOf("item.archive")
  @Post(":itemId/archive")
  @HttpCode(200)
  archive(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("itemId", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.#items.archive(access, id, parseBody(versionOnly, body).version);
  }

  @RequireOneOf("item.archive")
  @Post(":itemId/restore")
  @HttpCode(200)
  restore(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("itemId", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.#items.restore(access, id, parseBody(versionOnly, body).version);
  }

  @RequireOneOf("item.update")
  @Post(":itemId/packagings")
  addPackaging(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("itemId", ParseUUIDPipe) id: string,
    @IdempotencyKey() key: string,
    @Body() body: unknown,
  ) {
    const creation = { key, target: `packaging of ${id}`, body: parseBody(newPackaging, body) };
    return this.#items.addPackaging(access, id, creation);
  }

  @RequireOneOf("item.update")
  @Patch(":itemId/packagings/:packagingId")
  updatePackaging(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("itemId", ParseUUIDPipe) id: string,
    @Param("packagingId", ParseUUIDPipe) packagingId: string,
    @Body() body: unknown,
  ) {
    return this.#items.updatePackaging(access, id, packagingId, parseBody(changedPackaging, body));
  }

  @RequireOneOf("item.update")
  @Post(":itemId/packagings/:packagingId/archive")
  @HttpCode(200)
  archivePackaging(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("itemId", ParseUUIDPipe) id: string,
    @Param("packagingId", ParseUUIDPipe) packagingId: string,
    @Body() body: unknown,
  ) {
    const { version } = parseBody(versionOnly, body);
    return this.#items.archivePackaging(access, id, packagingId, version);
  }
}
