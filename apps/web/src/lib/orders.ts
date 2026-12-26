import type { OrderNeed, PurchaseOrder, Supplier, SupplierProduct } from "./api.ts";
import { editQuantity, parseQuantity } from "./quantities.ts";
import { callLink } from "./suppliers.ts";

export type Channel = NonNullable<PurchaseOrder["sentThrough"]>;
type OrderLine = PurchaseOrder["lines"][number];

export const CHANNELS: Readonly<Record<Channel, { label: string; done: string }>> = {
  website: { label: "Sur le site", done: "sur le site" },
  email: { label: "Par e-mail", done: "par e-mail" },
  phone: { label: "Par téléphone", done: "par téléphone" },
};

/** How many are still to come. */
export const missingFrom = ({ quantity, received }: Pick<OrderLine, "quantity" | "received">) =>
  Math.max(0, rounded(quantity - received));

/** The ways this supplier takes orders, the site first. All of them when nobody said. */
export function channelsOf(
  supplier: Pick<Supplier, "takesOrdersOnline" | "contacts"> | undefined,
): Channel[] {
  const taken = (means: "email" | "phone") =>
    supplier?.contacts.some((it) => it.takesOrdersBy.includes(means));
  const channels: Channel[] = [
    ...(supplier?.takesOrdersOnline ? (["website"] as const) : []),
    ...(taken("email") ? (["email"] as const) : []),
    ...(taken("phone") ? (["phone"] as const) : []),
  ];
  return channels.length > 0 ? channels : ["website", "email", "phone"];
}

/** A line being written. `text` is what was typed: empty means not ordered. */
export type Row = Pick<
  OrderLine,
  | "packagingId"
  | "packagingLabel"
  | "baseQuantity"
  | "productLabel"
  | "itemName"
  | "baseUnit"
  | "price"
  | "orderMultiple"
  | "minOrder"
  | "orderable"
> & { text: string };

export const toRow = (line: OrderLine): Row => ({ ...line, text: editQuantity(line.quantity) });

/** Everything a supplier lets people order, except what is already listed. */
export function otherRows(products: SupplierProduct[], listed: Row[]): Row[] {
  const known = new Set(listed.map((row) => row.packagingId));
  return products.flatMap((product) =>
    product.packagings
      .filter((it) => it.isOrdered && !known.has(it.id))
      .map((it) => ({
        packagingId: it.id,
        packagingLabel: it.label,
        baseQuantity: it.baseQuantity,
        productLabel: product.label,
        itemName: product.itemName,
        baseUnit: product.baseUnit,
        price: it.price,
        orderMultiple: it.orderMultiple,
        minOrder: it.minOrder,
        orderable: true,
        text: "",
      })),
  );
}

const rounded = (quantity: number) => Math.round(quantity * 1000) / 1000;

/** What − and + type: the next quantity that the supplier accepts. `null` when there is none. */
export function stepRow(row: Row, direction: 1 | -1): string | null {
  const { orderMultiple: multiple, minOrder } = row;
  const quantity = parseQuantity(row.text) ?? 0;
  if (Number.isNaN(quantity)) return null;
  const least = Math.ceil(rounded((minOrder ?? multiple) / multiple)) * multiple;
  const lots = rounded(quantity / multiple);
  const next = (direction > 0 ? Math.floor(lots) + 1 : Math.ceil(lots) - 1) * multiple;
  if (direction > 0) return editQuantity(rounded(Math.max(next, least)));
  if (quantity === 0) return null;
  return next < least ? "" : editQuantity(rounded(next));
}

/** Why the supplier may refuse a quantity. It is only a warning: they make exceptions. */
export function warnAbout({ text, orderMultiple, minOrder }: Row): string | undefined {
  const quantity = parseQuantity(text);
  if (!quantity) return undefined;
  if (minOrder && quantity < minOrder) return `Minimum ${editQuantity(minOrder)}`;
  if (!Number.isInteger(rounded(quantity / orderMultiple))) {
    return `Se commande par ${editQuantity(orderMultiple)}`;
  }
  return undefined;
}

/** In euros, to the cent, without what has no price or cannot be read. */
export function totalOfRows(rows: Row[]): number | null {
  const cents = rows.flatMap(({ text, price }) => {
    const quantity = parseQuantity(text);
    return quantity && price !== null ? Math.round(quantity * price * 100) : [];
  });
  return cents.length > 0 ? cents.reduce((sum, it) => sum + it) / 100 : null;
}

const weekday = new Intl.DateTimeFormat("fr-FR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});
/** `2027-01-05` reads « mardi 5 janvier ». */
export const formatDeliveryDay = (date: string) => weekday.format(new Date(date));

/** What to read on the phone or paste on the site: one line for each product. */
export const listLines = (lines: readonly OrderLine[]) =>
  lines
    .map(
      ({ quantity, packagingLabel, productLabel, reference }) =>
        `- ${editQuantity(quantity)} × ${packagingLabel} : ${productLabel}${
          reference ? ` (réf. ${reference})` : ""
        }`,
    )
    .join("\n");

/** The whole message, ready to send. It holds no price: those are between us. */
export function writeMessage(
  { lines, expectedOn, note }: Pick<PurchaseOrder, "lines" | "expectedOn" | "note">,
  { restaurant, sender }: { restaurant: string; sender: string },
): string {
  const day = expectedOn ? `, à livrer le ${formatDeliveryDay(expectedOn)}` : "";
  return [
    "Bonjour,",
    `Voici la commande de ${restaurant}${day} :`,
    listLines(lines),
    ...(note ? [note] : []),
    `Merci,\n${sender}`,
  ].join("\n\n");
}

/** Opens the mail app with everything filled in. */
export const mailLink = (email: string, subject: string, body: string) =>
  `mailto:${encodeURIComponent(email).replaceAll("%40", "@")}?subject=${encodeURIComponent(
    subject,
  )}&body=${encodeURIComponent(body.replaceAll("\n", "\r\n"))}`;

/** Opens the messages app with the order written. iPhones only read the text after `?&`. */
export const textLink = (phone: string, body: string) =>
  `${callLink(phone).replace("tel:", "sms:")}?&body=${encodeURIComponent(body)}`;

export interface SupplierNeeds {
  id: string;
  name: string;
  lines: OrderLine[];
}

/** What runs low, one order for each supplier, and apart what nobody sells. */
export function groupNeeds(needs: OrderNeed[]): {
  suppliers: SupplierNeeds[];
  unsold: OrderNeed[];
} {
  const suppliers = new Map<string, SupplierNeeds>();
  const unsold: OrderNeed[] = [];
  for (const need of needs) {
    const { supplierId: id, supplierName: name, line } = need;
    if (!id || !name || !line) {
      unsold.push(need);
      continue;
    }
    const group = suppliers.get(id) ?? { id, name, lines: [] };
    group.lines.push(line);
    suppliers.set(id, group);
  }
  const sorted = [...suppliers.values()].sort((a, b) => a.name.localeCompare(b.name, "fr"));
  return { suppliers: sorted, unsold };
}
