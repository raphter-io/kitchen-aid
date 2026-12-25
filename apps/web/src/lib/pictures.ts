import type { Category, StorageZone, ZoneType } from "./api.ts";

/** The files of `public/pictures`. */
export type PictureName =
  | "chilled"
  | "frozen"
  | "dry"
  | "count"
  | "receipt"
  | "issue"
  | "waste"
  | "vegetables"
  | "meat"
  | "fish"
  | "dairy"
  | "grocery"
  | "bread"
  | "drink"
  | "homemade"
  | "cleaning"
  | "poultry"
  | "bacon"
  | "shrimp"
  | "shellfish"
  | "butter"
  | "milk"
  | "egg"
  | "flour"
  | "rice"
  | "pasta"
  | "potato"
  | "tomato"
  | "onion"
  | "garlic"
  | "lemon"
  | "apple"
  | "mushroom"
  | "olive"
  | "salt"
  | "honey"
  | "chocolate"
  | "wine"
  | "icecream"
  | "other";

type Words = readonly (readonly [RegExp, PictureName])[];

/** In the name of an item. The first match wins: « pomme de terre » comes before « pomme ». */
const ITEM_WORDS: Words = [
  [
    /\bjavel\b|savon|lessive|eponge|detergent|degraissant|desinfectant|liquide vaisselle/,
    "cleaning",
  ],
  [/poulet|volaille|dinde|canard|pintade|aiguillette|\bcoq\b/, "poultry"],
  [/lardon|bacon|jambon|poitrine fumee/, "bacon"],
  [/\bboeuf\b|\bveau\b|agneau|\bporc\b|steak|entrecote/, "meat"],
  [/crevette|gambas|langoustine|homard/, "shrimp"],
  [/huitre|\bmoules?\b|saint-jacques|palourde/, "shellfish"],
  [/poisson|saumon|cabillaud|\bthon\b|truite|sardine|\blieu\b|merlu/, "fish"],
  [/vinaigre/, "grocery"],
  [/fromage|comte|parmesan|mozzarella|emmental|gruyere|chevre|roquefort/, "dairy"],
  [/chocolat|cacao/, "chocolate"],
  [/(?<!sucre )\bglaces?\b|sorbet/, "icecream"],
  [/beurre/, "butter"],
  [/\boeufs?\b/, "egg"],
  [/\blait\b|\bcremes?\b/, "milk"],
  [/farine/, "flour"],
  [/\briz\b/, "rice"],
  [/\bpates\b|spaghetti|penne|tagliatelle|linguine|macaroni|lasagne/, "pasta"],
  [/pommes? de terre|patate/, "potato"],
  [/tomate/, "tomato"],
  [
    /carotte|petits pois|haricots? verts?|epinard|poireau|courgette|brocoli|salade|laitue/,
    "vegetables",
  ],
  [/oignon|echalote/, "onion"],
  [/\bail\b/, "garlic"],
  [/citron/, "lemon"],
  [/\bpommes?\b/, "apple"],
  [/champignon|\bcepes?\b|girolle/, "mushroom"],
  [/\bolives?\b/, "olive"],
  [/\bsel\b/, "salt"],
  [/\bmiel\b/, "honey"],
  [/\bvins?\b/, "wine"],
  [/\bpains?\b|baguette|brioche/, "bread"],
];

/** Each restaurant names its own categories, so words decide here too: « fruits de mer » first. */
const CATEGORY_WORDS: Words = [
  [/poisson|\bmer\b|maree|crustace|coquillage/, "fish"],
  [/fruit|legume|primeur|salade|herbe/, "vegetables"],
  [/viande|volaille|charcuterie|boucherie/, "meat"],
  [/cremerie|creme|lait|fromage|beurre|oeuf/, "dairy"],
  [/surgele|glace/, "frozen"],
  [/\bpains?\b|patisserie|boulangerie|viennoiserie/, "bread"],
  [/boisson|\bvins?\b|alcool|\bcave\b/, "drink"],
  [/maison|preparation/, "homemade"],
  [/entretien|hygiene|nettoyage|menage/, "cleaning"],
  [/emballage/, "dry"],
  [/epice|conserve|\bsecs?\b/, "grocery"],
];

function find(words: Words, name: string): PictureName | undefined {
  const plain = name.toLowerCase().replaceAll("œ", "oe").normalize("NFD").replace(/\p{M}/gu, "");
  return words.find(([word]) => word.test(plain))?.[1];
}

export const pictureOfCategory = (name: string): PictureName =>
  find(CATEGORY_WORDS, name) ?? "other";

/** What the API gives of an item, in a list or with its stock. */
export interface Pictured {
  name: string;
  categoryId: string | null;
  zoneIds: readonly string[];
}

export interface Surroundings {
  zones: readonly StorageZone[] | undefined;
  categories: readonly Category[] | undefined;
}

/** The product itself if its name says enough, or else its category. */
export function pictureOfItem({ name, categoryId }: Pictured, { categories }: Surroundings) {
  const category = categories?.find((it) => it.id === categoryId);
  return find(ITEM_WORDS, name) ?? (category ? pictureOfCategory(category.name) : "other");
}

export type Storage = ZoneType | "cleaning";

/**
 * How an item is stored, seen at a glance. It comes from the zones where it is kept: the
 * coldest one wins, since butter with a spare box elsewhere is still fresh food.
 * `undefined` when nothing says so.
 */
export function storageOf(
  item: Pictured,
  { zones, categories }: Surroundings,
): Storage | undefined {
  const category = categories?.find((it) => it.id === item.categoryId);
  const kind = category && pictureOfCategory(category.name);
  if (kind === "cleaning" || find(ITEM_WORDS, item.name) === "cleaning") return "cleaning";
  const types = zones?.filter((zone) => item.zoneIds.includes(zone.id)).map((it) => it.zoneType);
  const coldest = (["frozen", "chilled", "dry"] as const).find((type) => types?.includes(type));
  return coldest ?? (kind === "frozen" ? "frozen" : undefined);
}
