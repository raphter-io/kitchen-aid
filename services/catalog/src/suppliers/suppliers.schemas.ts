import { z } from "zod";
import { name, version } from "../fields.ts";

const distinct = (values: unknown[]) => new Set(values).size === values.length;
const note = z.string().trim().max(1000).nullish();

const contactFields = z.strictObject({
  name,
  role: z.string().trim().max(100).nullish(),
  phone: z
    .string()
    .trim()
    .max(30)
    .regex(/^\+?\d[\d ().-]*\d$/)
    .nullish(),
  email: z.email().max(254).nullish(),
  takesOrdersBy: z
    .array(z.enum(["email", "phone"]))
    .refine(distinct)
    .optional(),
  note,
});

type ContactFields = z.infer<typeof contactFields>;
/** Someone cannot take orders by a means they do not have. */
const reachable = (contact: ContactFields) =>
  (contact.takesOrdersBy ?? []).every((means) => contact[means]);

const newContact = contactFields.refine(reachable, { path: ["takesOrdersBy"] });
const keptContact = contactFields
  .extend({ id: z.uuid().optional() })
  .refine(reachable, { path: ["takesOrdersBy"] });

const supplier = z.strictObject({
  name,
  // Shown as a link: nothing but a web address may get in.
  websiteUrl: z
    .url({ protocol: /^https?$/ })
    .max(500)
    .nullish(),
  takesOrdersOnline: z.boolean().optional(),
  deliveryDays: z.array(z.int().min(1).max(7)).refine(distinct).optional(),
  note,
});

export const newSupplier = supplier.extend({ contacts: z.array(newContact).max(20).optional() });
export const changedSupplier = supplier
  .partial()
  .extend({ version, contacts: z.array(keptContact).max(20).optional() });

export type NewSupplier = z.infer<typeof newSupplier>;
export type ChangedSupplier = z.infer<typeof changedSupplier>;
export type Contact = z.infer<typeof keptContact>;

export interface Supplier {
  id: string;
  name: string;
  contacts: { id: string }[];
  archived: boolean;
  version: number;
  [field: string]: unknown;
}
