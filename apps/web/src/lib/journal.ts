import type { JournalEntry } from "./api.ts";
import { formatPrice } from "./prices.ts";
import { formatQuantity, formatUnit } from "./quantities.ts";

type Action = JournalEntry["action"];
type Subject = JournalEntry["subject"]["type"];
type Change = JournalEntry["changes"][number];
type Value = Change["to"];

const masculine = (noun: string) => ({
  added: `${noun} ajouté`,
  changed: `${noun} modifié`,
  archived: `${noun} archivé`,
  restored: `${noun} restauré`,
});
const feminine = (noun: string) => ({
  added: `${noun} ajoutée`,
  changed: `${noun} modifiée`,
  archived: `${noun} archivée`,
  restored: `${noun} restaurée`,
});

const TITLES: Readonly<Record<Subject, Partial<Record<Action, string>>>> = {
  item: masculine("Article"),
  category: feminine("Catégorie"),
  zone: feminine("Zone"),
  supplier: masculine("Fournisseur"),
  product: masculine("Produit"),
  price: { added: "Prix noté", changed: "Prix changé" },
  order: {
    added: "Commande préparée",
    changed: "Commande modifiée",
    sent: "Commande passée",
    received: "Commande livrée",
    cancelled: "Commande annulée",
  },
  recipe: feminine("Recette"),
  production: { added: "Plat préparé", cancelled: "Plat préparé, annulé" },
  count: { added: "Inventaire" },
  receipt: { added: "Livraison", cancelled: "Livraison annulée" },
  issue: { added: "Sortie", cancelled: "Sortie annulée" },
  waste: { added: "Perte", cancelled: "Perte annulée" },
  transfer: { added: "Déplacement", cancelled: "Déplacement annulé" },
};

/** « Article modifié : Beurre doux ». */
export function titleOf({ action, subject }: JournalEntry): string {
  const title = TITLES[subject.type][action] ?? "Modification";
  const name = subject.type === "count" ? (subject.name ?? "toute la cuisine") : subject.name;
  return name ? `${title} : ${name}` : title;
}

const PAGES: Partial<Record<Subject, string>> = {
  item: "/articles",
  supplier: "/fournisseurs",
  product: "/produits",
  price: "/produits",
  order: "/commandes",
  recipe: "/recettes",
  count: "/inventaires",
};

/** Where to see it as it is now. */
export function pageOf({ subject }: JournalEntry): string | undefined {
  const page = PAGES[subject.type];
  return page && subject.id ? `${page}/${subject.id}` : undefined;
}

const FIELDS: Readonly<Record<string, string>> = {
  name: "Nom",
  kind: "Origine",
  baseUnit: "Unité",
  category: "Catégorie",
  zones: "Zones",
  aliases: "Autres noms",
  minStock: "Alerte sous",
  parLevel: "Objectif",
  packagings: "Conditionnements",
  countedIn: "Compté en",
  vatRate: "TVA",
  shelfLifeDays: "Jours de conservation",
  density: "Densité",
  pieceWeight: "Poids d’une pièce",
  zoneType: "Température",
  parentZone: "À l’intérieur de",
  position: "Place dans la liste",
  website: "Site",
  takesOrdersOnline: "Commande sur le site",
  deliveryDays: "Jours de livraison",
  note: "Note",
  label: "Nom chez le fournisseur",
  brand: "Marque",
  reference: "Référence",
  ean: "Code-barres",
  isPreferred: "Choisi en premier",
  orderedIn: "Se commande en",
  orderMultiples: "Se commande par",
  minOrders: "Minimum",
  invoicedIn: "Facturé en",
  price: "Prix",
  validFrom: "À partir du",
  expectedOn: "Livraison prévue",
  products: "Produits",
  sentThrough: "Passée par",
  complete: "Tout est arrivé",
  yieldQuantity: "Donne",
  ingredients: "Ingrédients",
  isStocked: "Entre en stock",
  sellingPrice: "Prix de vente",
};

const WORDS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  kind: { purchased: "acheté", produced: "fait maison" },
  zoneType: { chilled: "froid positif", frozen: "froid négatif", dry: "sec" },
  sentThrough: { website: "le site", email: "e-mail", phone: "téléphone" },
  deliveryDays: {
    "1": "lundi",
    "2": "mardi",
    "3": "mercredi",
    "4": "jeudi",
    "5": "vendredi",
    "6": "samedi",
    "7": "dimanche",
  },
};

const number = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 4 });
const date = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "UTC" });

function say(field: string, unit: string | null, value: Value): string {
  if (value === null || value === "") return "rien";
  if (typeof value === "boolean") return value ? "oui" : "non";
  if (Array.isArray(value)) {
    return value.length ? value.map((it) => say(field, unit, it)).join(", ") : "rien";
  }
  if (typeof value === "number") {
    if (unit === "EUR") return formatPrice(value);
    return unit ? formatQuantity(value, unit) : number.format(value);
  }
  if (field === "baseUnit") return formatUnit(value);
  if (field === "vatRate") return `${value.replace(/^\w+-/, "").replace(".", ",")} %`;
  if (field === "validFrom" || field === "expectedOn") return date.format(new Date(value));
  return WORDS[field]?.[value] ?? value;
}

function describeChange({ field, from, to, unit }: Change, isNew: boolean): string[] {
  // Not kept for the first, too long for the second.
  if (field === "contacts") return [isNew ? "Avec des contacts" : "Contacts modifiés"];
  if (field === "method") return [isNew ? "Avec la méthode" : "Méthode modifiée"];
  const label = FIELDS[field] ?? field;
  if (isNew || field === "validFrom" || field === "complete" || field === "sentThrough") {
    return [`${label} : ${say(field, unit, to)}`];
  }
  if (Array.isArray(from) && Array.isArray(to)) {
    const added = to.filter((it) => !from.includes(it));
    const removed = from.filter((it) => !to.includes(it));
    if (!added.length && !removed.length) return [`${label} : ordre changé`];
    return [
      ...(removed.length ? [`${label}, enlevé : ${say(field, unit, removed)}`] : []),
      ...(added.length ? [`${label}, ajouté : ${say(field, unit, added)}`] : []),
    ];
  }
  return [`${label} : ${say(field, unit, from)} → ${say(field, unit, to)}`];
}

function describeLine(line: JournalEntry["lines"][number], isCount: boolean): string {
  const { itemName, baseUnit, quantity, previous, zone, fromZone } = line;
  const amount = formatQuantity(Math.abs(quantity), baseUnit);
  if (isCount) {
    const before =
      previous === null || previous === quantity
        ? ""
        : ` au lieu de ${previous < 0 ? "-" : ""}${formatQuantity(Math.abs(previous), baseUnit)}`;
    return `${itemName} : ${amount}${before}`;
  }
  if (fromZone) return `${itemName} : ${amount}, de ${fromZone} vers ${zone}`;
  return `${itemName} : ${quantity < 0 ? "-" : "+"}${amount}`;
}

/** What the entry holds, one fact at a time. */
export function detailsOf({ action, subject, changes, lines }: JournalEntry): string[] {
  const isNew = action === "added";
  // The name of something new is already in the title. Undoing a dish puts everything back.
  const told = changes.filter((it) => !(isNew && it.field === "name"));
  const undone = subject.type === "production" && action === "cancelled";
  return [
    ...told.flatMap((it) => describeChange(it, isNew)),
    ...(undone ? [] : lines.map((line) => describeLine(line, subject.type === "count"))),
  ];
}

const dayName = new Intl.DateTimeFormat("fr-FR", {
  weekday: "long",
  day: "numeric",
  month: "long",
});

/** « Aujourd’hui », « Hier », then the date. In the time of the phone. */
export function dayOf(iso: string, now = new Date()): string {
  const moment = new Date(iso);
  const daysAgo = (days: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - days).toDateString();
  if (moment.toDateString() === daysAgo(0)) return "Aujourd’hui";
  if (moment.toDateString() === daysAgo(1)) return "Hier";
  const text = dayName.format(moment);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The entries of each day, in the order they came. */
export function groupByDay(entries: JournalEntry[], now?: Date) {
  const days: { day: string; entries: JournalEntry[] }[] = [];
  for (const entry of entries) {
    const day = dayOf(entry.recordedAt, now);
    const last = days.at(-1);
    if (last?.day === day) last.entries.push(entry);
    else days.push({ day, entries: [entry] });
  }
  return days;
}
