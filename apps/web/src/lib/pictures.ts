import type { Category } from "./api.ts";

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
  | "other";

/**
 * Each restaurant names its own categories: the words in the name decide. The first match
 * wins, so « fruits de mer » comes before « fruits ».
 */
const WORDS: readonly (readonly [RegExp, PictureName])[] = [
  [/poisson|\bmer\b|maree|crustace|coquillage/, "fish"],
  [/fruit|legume|primeur|salade|herbe/, "vegetables"],
  [/viande|volaille|charcuterie|boucherie/, "meat"],
  [/cremerie|creme|lait|fromage|beurre|oeuf/, "dairy"],
  [/surgele|glace/, "frozen"],
  [/\bpains?\b|patisserie|boulangerie|viennoiserie/, "bread"],
  [/boisson|\bvins?\b|alcool|\bcave\b/, "drink"],
  [/maison|preparation/, "homemade"],
  [/entretien|emballage|hygiene|nettoyage/, "cleaning"],
  [/epice|conserve|\bsecs?\b/, "grocery"],
];

export function pictureOfCategory(name: string): PictureName {
  const plain = name.toLowerCase().replaceAll("œ", "oe").normalize("NFD").replace(/\p{M}/gu, "");
  return WORDS.find(([words]) => words.test(plain))?.[1] ?? "other";
}

/** The picture of an item is the one of its category. */
export function pictureOfItem(
  { categoryId }: { categoryId: string | null },
  categories: readonly Category[] | undefined,
): PictureName {
  const category = categories?.find((it) => it.id === categoryId);
  return category ? pictureOfCategory(category.name) : "other";
}
