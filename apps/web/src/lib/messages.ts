import { ApiFailure } from "./api.ts";

const MESSAGES: Readonly<Record<string, string>> = {
  network: "Pas de réseau. Vérifie la connexion, puis réessaie.",
  unavailable: "Le service ne répond pas. Réessaie dans un instant.",
  invalid_credentials:
    "Adresse ou mot de passe incorrect. Après 5 erreurs, le compte se bloque quelques minutes.",
  invalid_code: "Ce code n’est pas valable ou a déjà servi. Attends le suivant et réessaie.",
  not_signed_in: "Ta session est terminée. Reconnecte-toi.",
  forbidden: "Ton rôle ne permet pas cette action.",
  name_taken: "Ce nom est déjà pris, ou sert déjà d’autre nom à un article.",
  version_conflict:
    "Quelqu’un a modifié cette fiche entre-temps. Recharge la page pour voir sa version.",
  archived: "Cette fiche est archivée. Restaure-la avant de la modifier.",
  in_use: "Il reste des articles ou des sous-zones ici. Déplace-les d’abord.",
  permission_not_grantable: "Tu ne peux donner que des droits que tu as toi-même.",
  invalid_invitation:
    "Ce lien a déjà servi, a expiré ou a été annulé. Demande une nouvelle invitation au chef.",
  account_exists: "Cette adresse a déjà un compte. Recharge la page pour rejoindre la cuisine.",
  other_account: "Cette invitation est pour une autre adresse. Connecte-toi avec le bon compte.",
  already_member: "Tu travailles déjà dans cette cuisine. Ouvre l’appli.",
  not_found: "Cette fiche n’existe pas ou plus.",
  invalid_parent_zone: "Une sous-zone se range dans une zone principale.",
  unknown_category: "Cette catégorie a été archivée. Choisis-en une autre.",
  unknown_zone: "Une des zones a été archivée. Recharge la page.",
  idempotency_key_reused: "Cet ajout est déjà enregistré. Recharge la page pour le voir.",
  unknown_item: "Un des articles a été archivé. Recharge la page : ta saisie est gardée.",
  unknown_packaging:
    "Un des conditionnements a été archivé. Recharge la page : ta saisie est gardée.",
  quantity_too_small: "Cette quantité est trop petite pour l’unité de l’article.",
  already_cancelled: "C’est déjà annulé. Recharge la page.",
  quantity_too_large: "Une des quantités est beaucoup trop grande. Vérifie-la.",
  in_the_future: "L’heure du téléphone est en avance. Règle-la, puis réessaie.",
  website_required: "Pour commander sur le site, écris son adresse.",
  reference_taken: "Ce fournisseur a déjà un produit avec cette référence.",
  unknown_supplier: "Ce fournisseur a été archivé. Choisis-en un autre.",
  unknown_contact: "Un des contacts a été retiré entre-temps. Recharge la page.",
  not_a_draft: "Cette commande est déjà passée ou annulée. Recharge la page.",
  not_sent: "Cette commande n’est pas passée, ou a été annulée. Recharge la page.",
  already_received: "Une partie est déjà arrivée. Note plutôt ce qui ne viendra pas.",
  line_missing: "Dis combien est arrivé de chaque produit, même zéro.",
  not_orderable: "Un des produits ne se commande plus. Enlève-le, puis réessaie.",
  recipe_exists: "Cet article a déjà une recette. Ouvre-la pour la modifier.",
  recipe_loop: "Cette recette finirait par s’utiliser elle-même. Enlève l’ingrédient en trop.",
  not_produced: "Cet article est acheté. Dis d’abord qu’il est fait maison, dans sa fiche.",
  has_recipe: "Cet article a une recette. Archive-la avant de dire qu’il est acheté.",
  ingredient_archived:
    "Un ingrédient a été archivé entre-temps. Recharge la page pour voir la recette à jour.",
  nothing_to_record: "Rien n’est sorti et le plat n’entre pas en stock : il n’y a rien à noter.",
  part_of_production: "Ce mouvement vient d’une recette. Annule-la en entier, depuis la recette.",
  unit_not_convertible: "Une des unités ne convient pas à l’article. Choisis-en une autre.",
  invalid_request: "Une valeur n’est pas acceptée. Vérifie les champs.",
};

const TOO_MANY = "Trop d’essais d’un coup. Attends une minute.";

/** What to tell the person, in French. */
export function explain(error: unknown): string {
  if (!(error instanceof ApiFailure)) throw error;
  if (error.status === 429) return TOO_MANY;
  return MESSAGES[error.code] ?? MESSAGES.unavailable ?? "";
}
