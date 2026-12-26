import { expect, test } from "vitest";
import {
  channelsOf,
  mailLink,
  missingFrom,
  otherRows,
  type Row,
  stepRow,
  textLink,
  totalOfRows,
  warnAbout,
  writeMessage,
} from "./orders.ts";

const row = (extra: Partial<Row> = {}): Row => ({
  packagingId: "box",
  packagingLabel: "Carton de 6",
  baseQuantity: 4.5,
  productLabel: "Sauce soja 75 cl",
  itemName: "Sauce soja",
  baseUnit: "l",
  price: 18,
  orderMultiple: 1,
  minOrder: null,
  orderable: true,
  text: "",
  ...extra,
});

test.each([
  ["", 1, {}, "1"],
  ["3", 1, {}, "4"],
  ["3", -1, {}, "2"],
  ["1", -1, {}, ""],
  ["", -1, {}, null],
  ["deux", 1, {}, null],
  ["", 1, { orderMultiple: 4 }, "4"],
  ["5", 1, { orderMultiple: 4 }, "8"],
  ["5", -1, { orderMultiple: 4 }, "4"],
  ["", 1, { minOrder: 10 }, "10"],
  ["10", -1, { minOrder: 10 }, ""],
  ["", 1, { minOrder: 10, orderMultiple: 4 }, "12"],
  ["0,5", 1, { orderMultiple: 0.1 }, "0,6"],
] as const)("from « %s », a step of %d with %o types « %s »", (text, direction, rules, next) => {
  expect(stepRow(row({ ...rules, text }), direction)).toBe(next);
});

test("what is still to come never goes below zero", () => {
  expect(missingFrom({ quantity: 3, received: 1 })).toBe(2);
  expect(missingFrom({ quantity: 0.3, received: 0.1 })).toBe(0.2);
  expect(missingFrom({ quantity: 3, received: 4 })).toBe(0);
});

test("a quantity the supplier may refuse is pointed out, not blocked", () => {
  expect(warnAbout(row({ text: "3" }))).toBeUndefined();
  expect(warnAbout(row({ text: "", minOrder: 10 }))).toBeUndefined();
  expect(warnAbout(row({ text: "3", minOrder: 10 }))).toBe("Minimum 10");
  expect(warnAbout(row({ text: "6", orderMultiple: 4 }))).toBe("Se commande par 4");
  expect(warnAbout(row({ text: "0,3", orderMultiple: 0.1 }))).toBeUndefined();
});

test("the total leaves out what has no price", () => {
  expect(totalOfRows([row({ text: "3" }), row({ text: "2", price: null })])).toBe(54);
  expect(totalOfRows([row({ text: "2", price: null }), row()])).toBeNull();
});

test("what can be added is what the supplier lets people order, once", () => {
  const packaging = { orderMultiple: 1, minOrder: null, price: 3, baseQuantity: 1 };
  const products = [
    {
      label: "Sauce soja 75 cl",
      itemName: "Sauce soja",
      baseUnit: "l",
      packagings: [
        { ...packaging, id: "bottle", label: "Bouteille", isOrdered: false },
        { ...packaging, id: "box", label: "Carton de 6", isOrdered: true },
        { ...packaging, id: "pallet", label: "Palette", isOrdered: true },
      ],
    },
  ] as unknown as Parameters<typeof otherRows>[0];
  expect(otherRows(products, [row()]).map((it) => it.packagingId)).toEqual(["pallet"]);
});

test("a supplier is ordered from the way they take orders", () => {
  const contact = { takesOrdersBy: ["phone"] };
  const supplier = { takesOrdersOnline: true, contacts: [contact] } as Parameters<
    typeof channelsOf
  >[0];
  expect(channelsOf(supplier)).toEqual(["website", "phone"]);
  expect(channelsOf({ takesOrdersOnline: false, contacts: [] })).toHaveLength(3);
  expect(channelsOf(undefined)).toHaveLength(3);
});

const line = { ...row(), quantity: 3, reference: "SJ-75" };
const order = {
  expectedOn: "2027-01-05",
  note: "Avant 9 h.",
  lines: [line],
} as unknown as Parameters<typeof writeMessage>[0];

test("the message says what, for whom and when, without any price", () => {
  expect(writeMessage(order, { restaurant: "Le Bistrot", sender: "Camille" })).toBe(
    `Bonjour,

Voici la commande de Le Bistrot, à livrer le mardi 5 janvier :

- 3 × Carton de 6 : Sauce soja 75 cl (réf. SJ-75)

Avant 9 h.

Merci,
Camille`,
  );
});

test("the mail is filled in, whatever it holds", () => {
  const link = new URL(mailLink("camille@example.com", "Commande & co", "Un\nDeux"));
  expect(link.pathname).toBe("camille@example.com");
  expect(link.searchParams.get("subject")).toBe("Commande & co");
  expect(link.searchParams.get("body")).toBe("Un\r\nDeux");
});

test("opens a text message with the order in it", () => {
  const link = textLink("+33 (0)6 12 34 56 78", "Un & deux\nTrois");
  expect(link).toBe("sms:+33612345678?&body=Un%20%26%20deux%0ATrois");
});
