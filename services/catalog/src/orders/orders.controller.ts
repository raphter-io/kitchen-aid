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
import { NeedsService } from "./needs.service.ts";
import {
  changedOrder,
  needQuery,
  newDelivery,
  newOrder,
  orderQuery,
  sentOrder,
} from "./orders.schemas.ts";
import { OrdersService } from "./orders.service.ts";

@Controller("v1")
export class OrdersController {
  readonly #orders: OrdersService;
  readonly #needs: NeedsService;

  constructor(
    @Inject(OrdersService) orders: OrdersService,
    @Inject(NeedsService) needs: NeedsService,
  ) {
    this.#orders = orders;
    this.#needs = needs;
  }

  @RequireOneOf("order.prepare")
  @Get("order-needs")
  needs(@CurrentAccess() access: AccessTokenClaims, @Query() query: unknown) {
    return this.#needs.list(access, parseBody(needQuery, query).supplierId);
  }

  @RequireOneOf("order.prepare", "order.send", "stock_movement.create")
  @Get("purchase-orders")
  list(@CurrentAccess() access: AccessTokenClaims, @Query() query: unknown) {
    return this.#orders.list(access, parseBody(orderQuery, query));
  }

  @RequireOneOf("order.prepare", "order.send", "stock_movement.create")
  @Get("purchase-orders/:orderId")
  get(@CurrentAccess() access: AccessTokenClaims, @Param("orderId", ParseUUIDPipe) id: string) {
    return this.#orders.get(access, id);
  }

  @RequireOneOf("order.prepare")
  @Post("purchase-orders")
  add(
    @CurrentAccess() access: AccessTokenClaims,
    @IdempotencyKey() key: string,
    @Body() body: unknown,
  ) {
    const creation = { key, target: "purchase order", body: parseBody(newOrder, body) };
    return this.#orders.add(access, creation);
  }

  @RequireOneOf("order.prepare")
  @Patch("purchase-orders/:orderId")
  update(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("orderId", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.#orders.update(access, id, parseBody(changedOrder, body));
  }

  @RequireOneOf("order.send")
  @Post("purchase-orders/:orderId/send")
  @HttpCode(200)
  send(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("orderId", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.#orders.send(access, id, parseBody(sentOrder, body));
  }

  @RequireOneOf("stock_movement.create")
  @Post("purchase-orders/:orderId/deliveries")
  receive(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("orderId", ParseUUIDPipe) id: string,
    @IdempotencyKey() key: string,
    @Body() body: unknown,
  ) {
    const creation = { key, target: `delivery of ${id}`, body: parseBody(newDelivery, body) };
    return this.#orders.receive(access, id, creation);
  }

  @RequireOneOf("order.prepare", "order.send")
  @Post("purchase-orders/:orderId/cancel")
  @HttpCode(200)
  cancel(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("orderId", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.#orders.cancel(access, id, parseBody(versionOnly, body).version);
  }
}
