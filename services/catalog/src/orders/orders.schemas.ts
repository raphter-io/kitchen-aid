import { z } from "zod";
import { quantity, version } from "../fields.ts";
import { pageQuery } from "../stock/history.ts";
import { moment } from "../stock/quantities.ts";
import { price } from "../suppliers/products.schemas.ts";

const order = z.strictObject({
  expectedOn: z.iso.date().nullish(),
  note: z.string().trim().min(1).max(1000).nullish(),
  lines: z
    .array(z.strictObject({ packagingId: z.uuid(), quantity: quantity.positive() }))
    .min(1)
    .max(200)
    .refine((all) => new Set(all.map((it) => it.packagingId)).size === all.length, {
      error: "The same packaging is there twice",
    }),
});

export const newOrder = order.extend({ supplierId: z.uuid() });
export const changedOrder = order.partial().extend({ version });
export const sentOrder = z.strictObject({
  version,
  through: z.enum(["website", "email", "phone"]),
});
export const newDelivery = z.strictObject({
  version,
  deliveredAt: moment.optional(),
  /** Nothing more is expected: what is missing will not come. */
  complete: z.boolean(),
  lines: z
    .array(
      z.strictObject({
        packagingId: z.uuid(),
        quantity,
        /** Of one packaging, before VAT, when it is not the one that was ordered. */
        price: price.optional(),
        zoneId: z.uuid().nullish(),
      }),
    )
    .min(1)
    .max(200)
    .refine((all) => new Set(all.map((it) => it.packagingId)).size === all.length, {
      error: "The same packaging is there twice",
    }),
});
export const orderQuery = pageQuery.extend({
  status: z.enum(["draft", "sent", "received", "cancelled"]).optional(),
  supplierId: z.uuid().optional(),
});
export const needQuery = z.strictObject({ supplierId: z.uuid().optional() });

export type NewOrder = z.infer<typeof newOrder>;
export type ChangedOrder = z.infer<typeof changedOrder>;
export type SentOrder = z.infer<typeof sentOrder>;
export type NewDelivery = z.infer<typeof newDelivery>;
export type OrderQuery = z.infer<typeof orderQuery>;

export interface OrderLine {
  packagingId: string;
  quantity: number;
  /** Empty when unknown, or when the reader does not see prices. */
  total: number | null;
  orderable: boolean;
  /** How many arrived. */
  received: number;
  [field: string]: unknown;
}

export interface Order {
  id: string;
  supplierId: string;
  status: "draft" | "sent" | "received" | "cancelled";
  createdAt: Date;
  version: number;
  lines: OrderLine[];
  /** In euros before VAT, without the lines that have no price. */
  total: number | null;
  [field: string]: unknown;
}
