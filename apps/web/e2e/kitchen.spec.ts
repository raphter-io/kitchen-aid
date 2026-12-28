import { expect, type Page, test } from "@playwright/test";
import { createOwner, type Owner, phoneCode } from "./stack.ts";

async function signIn(page: Page, { email, password }: Owner) {
  await page.goto("/");
  await expect(page).toHaveURL(/connexion$/);
  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByLabel("Mot de passe").fill(password);
  await page.getByRole("button", { name: "Se connecter" }).click();
}

const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });

test("a chef secures the account, sets the kitchen up and finds an item", async ({
  page,
  browser,
  playwright,
  baseURL,
}) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (/content security policy|hydrat/i.test(message.text())) problems.push(message.text());
  });
  const owner = createOwner("Le Bistrot");
  const navigation = page.getByRole("navigation");

  await test.step("a wrong password is refused", async () => {
    await signIn(page, { ...owner, password: "not this one" });
    await expect(page.getByText("Adresse ou mot de passe incorrect")).toBeVisible();
  });

  const secret = await test.step("two-factor authentication comes first", async () => {
    await signIn(page, owner);
    await expect(heading(page, "Protège ton compte")).toBeVisible();
    await expect(navigation).toHaveCount(0);
    await page.goto("/articles");
    await expect(page).toHaveURL(/compte$/);
    await expect(heading(page, "Protège ton compte")).toBeVisible();

    await page.getByLabel("Confirme ton mot de passe").fill(owner.password);
    await page.getByRole("button", { name: "Continuer" }).click();
    await expect(page.getByRole("img", { name: "QR code à scanner" })).toBeVisible();
    const key = (await page.locator("code").innerText()).replaceAll(" ", "");
    await page.getByLabel("Code à 6 chiffres affiché").fill(phoneCode(key));
    await page.getByRole("button", { name: "Activer" }).click();
    await expect(page.getByText("Note ces codes de secours maintenant.")).toBeVisible();
    await page.getByRole("button", { name: "J’ai noté mes codes" }).click();
    await expect(page.getByText("Activée.")).toBeVisible();
    return key;
  });

  await test.step("zones", async () => {
    await navigation.getByRole("link", { name: "Cuisine" }).click();
    await page.getByRole("link", { name: "Ajoute ta première chambre froide" }).click();
    for (const [name, type, parent] of [
      ["Chambre froide", "Froid positif"],
      ["Étagère du haut", "Froid positif", "Chambre froide"],
      ["Réserve", "Sec"],
    ] as const) {
      await page.getByRole("button", { name: "Ajouter une zone" }).click();
      await page.getByLabel("Nom de la zone").fill(name);
      await page.getByLabel("Température").selectOption(type);
      if (parent) await page.getByLabel("À l’intérieur de").selectOption(parent);
      await page.getByRole("button", { name: "Ajouter la zone" }).click();
      await expect(page.getByRole("button", { name: `Renommer ${name}` })).toBeVisible();
    }
    await page.getByRole("button", { name: "Archiver Chambre froide" }).click();
    await expect(page.getByText("Il reste des articles ou des sous-zones ici")).toBeVisible();
  });

  await test.step("an item", async () => {
    await navigation.getByRole("link", { name: "Articles" }).click();
    await page.getByRole("link", { name: "Ajouter un article" }).click();
    await page.getByLabel("Nom", { exact: true }).fill("Beurre doux");
    await page.getByLabel("Autres noms").fill("motte, beurre de cuisine");
    await page.getByLabel("Étagère du haut").check();
    await page.getByLabel("Alerte sous (g)").fill("beaucoup");
    await page.getByRole("button", { name: "Ajouter l’article" }).click();
    await expect(page.getByText("Une quantité n’est pas lisible")).toBeVisible();
    await page.getByLabel("Alerte sous (g)").fill("2 500");
    await page.getByRole("button", { name: "Ajouter l’article" }).click();
    await expect(heading(page, "Beurre doux")).toBeVisible();
    await expect(page.getByText("2,5 kg")).toBeVisible();

    await page.getByRole("button", { name: "Ajouter un conditionnement" }).click();
    await page.getByLabel("Conditionnement", { exact: true }).fill("Plaquette");
    await page.getByLabel("Contient (g)").fill("250");
    await page.getByRole("button", { name: "Ajouter", exact: true }).click();
    await expect(page.getByText("Proposé à l’inventaire")).toBeVisible();

    await page.getByRole("button", { name: "Modifier" }).click();
    await page.getByLabel("Stock visé (g)").fill("5000");
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByText("5 kg", { exact: true })).toBeVisible();
  });

  await test.step("finding it, by another name or by zone", async () => {
    await navigation.getByRole("link", { name: "Cuisine" }).click();
    await page.getByRole("searchbox").fill("MOTTE");
    await page.getByRole("button", { name: "Chercher" }).click();
    await expect(page.getByRole("link", { name: /Beurre doux/ })).toBeVisible();
    await page.getByRole("searchbox").fill("homard");
    await expect(page.getByText("Aucun article ne correspond")).toBeVisible();
    await navigation.getByRole("link", { name: "Cuisine" }).click();
    await page.getByRole("link", { name: /Chambre froide/ }).click();
    await expect(page.getByRole("link", { name: /Beurre doux/ })).toBeVisible();
  });

  await test.step("counting a zone", async () => {
    await navigation.getByRole("link", { name: "Inventaire" }).click();
    await page.getByRole("link", { name: "Chambre froide" }).click();
    await expect(page.getByRole("button", { name: "Rien de compté" })).toBeDisabled();
    const quantity = page.getByLabel("Quantité de Beurre doux", { exact: true });
    await expect(page.getByLabel("Unité pour Beurre doux")).toContainText("Plaquette");
    await quantity.fill("trois");
    await page.getByRole("button", { name: "Enregistrer 1 article sur 1" }).click();
    await expect(page.getByText("Une quantité n’est pas lisible pour : Beurre doux")).toBeVisible();
    await quantity.fill("");
    await expect(page.getByRole("button", { name: "Moins de Beurre doux" })).toBeDisabled();
    for (let taps = 0; taps < 4; taps++) {
      await page.getByRole("button", { name: "Plus de Beurre doux" }).click();
    }
    await page.getByRole("button", { name: "Moins de Beurre doux" }).click();
    await expect(quantity).toHaveValue("3");
    await quantity.press("Enter");
    await page.getByRole("button", { name: "Ajouter une quantité de Beurre doux" }).click();
    await page.getByLabel("Quantité de Beurre doux (2)").fill("120");
    await expect(page.getByText("870 g")).toBeVisible();

    // The phone closes the page: nothing is lost.
    await page.reload();
    await expect(page.getByText("est toujours là")).toBeVisible();
    await expect(quantity).toHaveValue("3");

    // The network drops after the count was recorded, and the person tries again.
    await page.route(
      "**/api/catalog/v1/stock-counts",
      async (route) => {
        await route.fetch();
        await route.abort();
      },
      { times: 1 },
    );
    const submit = page.getByRole("button", { name: "Enregistrer 1 article sur 1" });
    await submit.click();
    await expect(page.getByText("Pas de réseau")).toBeVisible();
    await submit.click();
    await expect(heading(page, "Inventaire enregistré")).toBeVisible();
    await expect(page.getByText("870 g")).toBeVisible();

    await page.getByRole("link", { name: "Compter une autre zone" }).click();
    await expect(page.getByText("1 article", { exact: true })).toHaveCount(1);
  });

  await test.step("counting something found where it is not kept", async () => {
    await page.getByRole("link", { name: "Réserve" }).click();
    await page.getByLabel("Ajouter un article trouvé ici").fill("motte");
    await page.getByRole("button", { name: "Ajouter Beurre doux" }).click();
    await page.getByLabel("Quantité de Beurre doux").fill("0");
    await page.getByRole("button", { name: "Enregistrer 1 article sur 1" }).click();
    await expect(page.getByText("Pas compté dans : Étagère du haut")).toBeVisible();
    await navigation.getByRole("link", { name: "Inventaire" }).click();
    await page.getByRole("link", { name: /^Chambre froide 1 article/ }).click();
    await expect(heading(page, "Chambre froide")).toBeVisible();
    await expect(page.getByText("870 g")).toBeVisible();
    await navigation.getByRole("link", { name: "Cuisine" }).click();
    await page.getByRole("link", { name: /Chambre froide/ }).click();
  });

  await test.step("what is left, and what is lost", async () => {
    await expect(page.getByRole("link", { name: /Beurre doux.*870 g/ })).toBeVisible();
    await navigation.getByRole("link", { name: "Cuisine" }).click();
    const alert = page.getByRole("region", { name: "Bientôt à court" });
    await expect(alert.getByRole("link", { name: /Beurre doux 870 g/ })).toBeVisible();
    await expect(alert.getByRole("img", { name: "Frais" })).toBeVisible();
    await alert.getByRole("link", { name: /Beurre doux/ }).click();
    await expect(page.getByText("Sous l’alerte de 2,5 kg")).toBeVisible();

    const stock = page.getByRole("region", { name: "Stock" });
    await stock.getByRole("button", { name: "Perte" }).click();
    await expect(page.getByLabel("Perte")).toBeChecked();
    await page.getByLabel("Quantité").fill("1");
    await page.getByRole("button", { name: "Noter", exact: true }).click();
    await expect(page.getByText("Perte notée : 250 g.")).toBeVisible();
    await expect(stock.locator(".left")).toContainText("620 g");
    await stock.getByRole("button", { name: "Annuler" }).click();
    await expect(stock.locator(".left")).toContainText("870 g");

    // From the dashboard: what happened first, then to which item.
    await navigation.getByRole("link", { name: "Cuisine" }).click();
    await page.getByRole("link", { name: "Livraison" }).click();
    await expect(heading(page, "Qu’est-ce qui est livré ?")).toBeVisible();
    await page.getByRole("link", { name: /Beurre doux/ }).click();
    await expect(page.getByLabel("Livraison")).toBeChecked();
    await page.getByLabel("Quantité").fill("2");
    await page.getByLabel("Unité").selectOption("kg");
    await page.getByRole("button", { name: "Noter", exact: true }).click();
    await expect(stock.locator(".left")).toContainText("2,87 kg");
    await expect(page.getByText("Sous l’alerte")).toHaveCount(0);
    await navigation.getByRole("link", { name: "Cuisine" }).click();
    await expect(page.getByRole("link", { name: /Chambre froide/ })).toBeVisible();
    await expect(alert).toHaveCount(0);
    await page.getByRole("link", { name: /Chambre froide/ }).click();
  });

  await test.step("archiving and restoring", async () => {
    await page.getByRole("link", { name: /Beurre doux/ }).click();
    await page.getByRole("button", { name: "Archiver", exact: true }).click();
    await expect(page.getByText("Archivé :")).toBeVisible();
    await page.getByRole("button", { name: "Restaurer" }).click();
    await expect(page.getByRole("button", { name: "Modifier" })).toBeVisible();
  });

  await test.step("a supplier, called in one tap", async () => {
    await navigation.getByRole("link", { name: "Achats" }).click();
    await page.getByRole("link", { name: "Ajouter un fournisseur" }).click();
    await page.getByLabel("Nom", { exact: true }).fill("Grossiste du port");
    await page.getByLabel("Mardi").check();
    await page.getByLabel("Vendredi").check();
    await page.getByLabel("Site web").fill("example.com");
    await page.getByLabel("On commande sur ce site").check();
    const contact = page.getByRole("group", { name: "Contact 1" });
    await contact.getByLabel("Nom du contact").fill("Dominique");
    await contact.getByLabel("Par téléphone").check();
    await page.getByRole("button", { name: "Ajouter le fournisseur" }).click();
    await expect(page.getByText("écris le numéro de Dominique")).toBeVisible();
    await contact.getByLabel("Téléphone", { exact: true }).fill("01 23 45 67 89");
    await page.getByRole("button", { name: "Ajouter un contact" }).click();
    const second = page.getByRole("group", { name: "Contact 2" });
    await second.getByLabel("Nom du contact").fill("Accueil");
    await second.getByLabel("E-mail", { exact: true }).fill("accueil@example.com");
    await page.getByRole("button", { name: "Ajouter le fournisseur" }).click();

    await expect(heading(page, "Grossiste du port")).toBeVisible();
    await expect(page.getByText("Livre le mardi et le vendredi")).toBeVisible();
    const site = page.getByRole("link", { name: "Commander sur le site" });
    await expect(site).toHaveAttribute("href", "https://example.com/");
    await expect(page.getByRole("link", { name: "Écrire à Accueil" })).toHaveAttribute(
      "href",
      "mailto:accueil@example.com",
    );

    await page.getByRole("button", { name: "Modifier" }).click();
    await page.getByRole("button", { name: "Retirer Accueil" }).click();
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByRole("region", { name: "Dominique" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Accueil" })).toHaveCount(0);

    await page.getByRole("link", { name: "Retour" }).click();
    await expect(page.getByRole("link", { name: "Appeler Grossiste du port" })).toHaveAttribute(
      "href",
      "tel:0123456789",
    );
  });

  await test.step("what suppliers sell, and what went up", async () => {
    await page.getByRole("link", { name: /^Grossiste du port/ }).click();
    await page.getByRole("link", { name: "Ajouter un produit" }).click();
    await expect(heading(page, "Quel article vend-il ?")).toBeVisible();
    await page.getByRole("link", { name: /Beurre doux/ }).click();
    await expect(page.getByLabel("Vendu par le fournisseur")).toContainText("Grossiste du port");
    const first = page.getByRole("group", { name: "Conditionnement 1" });
    await first.getByLabel("Vendu par").fill("Plaquette");
    await first.getByLabel("Contient (g)").fill("250");
    await first.getByLabel("Prix HT (€)").fill("deux");
    await first.getByLabel("Se commande ainsi").uncheck();
    await page.getByRole("button", { name: "Ajouter une autre façon de le vendre" }).click();
    const second = page.getByRole("group", { name: "Conditionnement 2" });
    await second.getByLabel("Vendu par").fill("Carton de 20");
    await second.getByLabel("Contient (g)").fill("5000");
    await page.getByRole("button", { name: "Ajouter le produit" }).click();
    await expect(page.getByText("Le prix de « Plaquette » n’est pas lisible")).toBeVisible();
    await first.getByLabel("Prix HT (€)").fill("2");
    await page.getByRole("button", { name: "Ajouter le produit" }).click();
    await expect(page.getByText("8,00 €/kg")).toBeVisible();

    // A price of last week, then today's: it went up.
    const newPrice = async (price: string, daysAgo: number) => {
      await page.getByRole("button", { name: "Noter un nouveau prix" }).click();
      await page.getByLabel("Prix HT (€)").fill(price);
      const day = new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);
      await page.getByLabel("À partir du").fill(day);
      await page.getByRole("button", { name: "Noter", exact: true }).click();
      await expect(page.getByRole("button", { name: "Noter un nouveau prix" })).toBeVisible();
    };
    await newPrice("1,60", 7);
    await expect(page.locator(".big")).toContainText("+25 %");

    await page.getByRole("link", { name: "Retour" }).click();
    const rises = page.getByRole("region", { name: "A augmenté depuis 30 jours" });
    await expect(rises.getByRole("link", { name: /Beurre doux.*\+25 %/ })).toBeVisible();

    // The same item elsewhere, cheaper.
    await navigation.getByRole("link", { name: "Articles" }).click();
    await page.getByRole("link", { name: /Beurre doux/ }).click();
    await page.getByRole("link", { name: "Ajouter un fournisseur et son prix" }).click();
    await page.getByLabel("Nom chez le fournisseur").fill("Beurre en motte");
    await page.getByLabel("Vendu par", { exact: true }).fill("Motte");
    await page.getByLabel("Contient (g)").fill("10000");
    await page.getByLabel("Prix HT (€)").fill("70");
    await page.getByRole("button", { name: "Ajouter le produit" }).click();
    await page.getByRole("link", { name: "Beurre doux", exact: true }).click();
    const offers = page.getByRole("region", { name: "Prix" }).getByRole("listitem");
    await expect(offers.first()).toContainText("Beurre en motte");
    await expect(offers.first()).toContainText("Le moins cher");
    await expect(offers.first()).toContainText("7,00 €/kg");
    await expect(offers.last()).toContainText("8,00 €/kg");
  });

  await test.step("what the stock is worth, at the price paid", async () => {
    const stock = page.getByRole("region", { name: "Stock" });
    // Nothing was paid yet: the 2,87 kg are worth what the supplier asks.
    await expect(stock).toContainText("Vaut 20,09 € HT, à 7,00 €/kg");
    await stock.getByRole("button", { name: "Livraison" }).click();
    await page.getByLabel("Quantité").fill("1");
    await page.getByLabel("Unité").selectOption("kg");
    const paid = page.getByLabel("Prix payé pour le tout, HT (€)");
    await paid.fill("dix");
    await page.getByRole("button", { name: "Noter", exact: true }).click();
    await expect(page.getByText("Le prix payé n’est pas lisible")).toBeVisible();
    await page.getByLabel("Perte").check();
    await expect(paid).toHaveCount(0);
    await page.getByLabel("Livraison").check();
    await paid.fill("10");
    await page.getByRole("button", { name: "Noter", exact: true }).click();
    await expect(stock).toContainText("Vaut 38,70 € HT, à 10,00 €/kg");
    await navigation.getByRole("link", { name: "Inventaire" }).click();
    await expect(page.getByRole("region", { name: "Valeur du stock" })).toContainText("38,70 €");
  });

  await test.step("from what runs low to an order that is ready to send", async () => {
    await navigation.getByRole("link", { name: "Articles" }).click();
    await page.getByRole("link", { name: /Beurre doux/ }).click();
    await page.getByRole("button", { name: "Sortie" }).click();
    await page.getByLabel("Quantité").fill("3");
    await page.getByLabel("Unité").selectOption("kg");
    await page.getByRole("button", { name: "Noter", exact: true }).click();
    await expect(page.getByText("Sous l’alerte")).toBeVisible();
    await navigation.getByRole("link", { name: "Cuisine" }).click();
    await page.getByRole("link", { name: "Préparer les commandes" }).click();

    const needed = page.getByRole("region", { name: "Grossiste du port" });
    await expect(needed.getByRole("listitem")).toContainText("1 × Motte");
    await needed.getByRole("button", { name: "Préparer la commande" }).click();
    await expect(heading(page, "Grossiste du port")).toBeVisible();
    await expect(page.getByText("Pas encore envoyée")).toBeVisible();
    await page.getByRole("button", { name: "Plus de Beurre doux" }).click();
    await expect(page.getByText("140,00 €").first()).toBeVisible();
    await page.getByText("Ajouter un autre produit").click();
    await page.getByRole("button", { name: "Ajouter Beurre doux, Carton de 20" }).click();
    await page.getByLabel("Livraison souhaitée le").fill("2027-01-05");
    await page.getByLabel("Un mot pour le fournisseur").fill("Avant 9 h");
    await expect(page.getByText("Enregistre tes changements")).toBeVisible();
    await page.getByRole("button", { name: "Enregistrer" }).click();

    const sending = page.getByRole("region", { name: "Passer la commande" });
    await expect(sending).toContainText("à livrer le mardi 5 janvier");
    await expect(sending).toContainText("2 × Motte : Beurre en motte");
    await expect(sending).toContainText("1 × Carton de 20");
    await expect(sending.getByRole("link", { name: "Ouvrir le site" })).toBeVisible();
    await sending.getByLabel("Par téléphone").check();
    await expect(sending.getByRole("link", { name: "Écrire un SMS à Dominique" })).toHaveAttribute(
      "href",
      /^sms:0123456789\?&body=Bonjour.*Beurre%20en%20motte/,
    );
    await expect(sending.getByRole("link", { name: "Appeler Dominique" })).toHaveAttribute(
      "href",
      "tel:0123456789",
    );
    await sending.getByRole("button", { name: "C’est commandé" }).click();
    await expect(page.getByText(/Commandée .* par Camille, par téléphone/)).toBeVisible();

    // On its way: it is no longer needed.
    await page.getByRole("link", { name: "Retour" }).click();
    await expect(page.getByText("Rien ne manque")).toBeVisible();
  });

  await test.step("only what arrived enters the stock, at the price of the invoice", async () => {
    await navigation.getByRole("link", { name: "Cuisine" }).click();
    const expected = page.getByRole("region", { name: "Livraisons attendues" });
    await expected.getByRole("link", { name: /Grossiste du port.*mardi 5 janvier/ }).click();
    const delivery = page.getByRole("region", { name: "Vérifier la livraison" });
    const [tub, box] = [
      delivery.getByRole("listitem").first(),
      delivery.getByRole("listitem").last(),
    ];
    await tub.getByRole("button", { name: "Moins de Beurre doux" }).click();
    await expect(tub).toContainText("Prévu : 2");
    await tub.getByText("Le prix a changé").click();
    await tub.getByLabel(/Prix HT sur la facture/).fill("80");
    await box.getByLabel(/Quantité arrivée/).fill("0");
    await delivery.getByLabel("Arrivera plus tard").check();
    await delivery.getByRole("button", { name: "Mettre en stock" }).click();

    // The rest is still on its way.
    await expect(delivery.getByRole("listitem")).toHaveCount(2);
    await expect(page.getByText("1 arrivé", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Annuler la commande" })).toHaveCount(0);
    await box.getByLabel(/Quantité arrivée/).fill("0");
    await tub.getByLabel(/Quantité arrivée/).fill("0");
    await delivery.getByRole("button", { name: "Mettre en stock" }).click();
    await expect(page.getByText(/^Reçue /)).toBeVisible();
    await expect(page.getByText("Pas arrivé")).toBeVisible();

    await navigation.getByRole("link", { name: "Articles" }).click();
    await page.getByRole("link", { name: /Beurre doux/ }).click();
    await expect(page.getByRole("region", { name: "Stock" })).toContainText(
      "Vaut 86,96 € HT, à 8,00 €/kg",
    );
  });

  await test.step("an order can be called off", async () => {
    await navigation.getByRole("link", { name: "Achats" }).click();
    await expect(heading(page, "Fournisseurs")).toBeVisible();
    await page.getByRole("link", { name: /^Grossiste du port/ }).click();
    await page.getByRole("link", { name: "Préparer une commande" }).click();
    await expect(page.getByText("Choisis ce que tu commandes")).toBeVisible();
    await page.getByRole("button", { name: "Ajouter Beurre doux, Motte" }).click();
    await page.getByRole("button", { name: "Préparer la commande" }).click();
    await page.getByRole("button", { name: "Annuler la commande" }).click();
    await page.getByRole("button", { name: "Oui, annuler" }).click();
    await expect(page.getByText("Annulée.")).toBeVisible();
  });

  await test.step("a recipe, with an ingredient that was not an item yet", async () => {
    await navigation.getByRole("link", { name: "Recettes" }).click();
    await page.getByRole("link", { name: "Écrire une recette" }).click();
    await page.getByLabel("Nom du plat").fill("Beurre d’escargot");
    await page.getByLabel("Pour combien").fill("20");
    await expect(page.getByLabel("Catégorie").locator("option:checked")).toHaveText(
      "Préparations maison",
    );
    const save = page.getByRole("button", { name: "Enregistrer" });
    await save.click();
    await expect(page.getByText("Ajoute au moins un ingrédient")).toBeVisible();
    const search = page.getByLabel("Ajouter un ingrédient");
    await search.fill("motte");
    await page.getByRole("button", { name: "Ajouter Beurre doux" }).click();
    await page.getByRole("button", { name: "Plus de Beurre doux" }).click();
    await search.fill("Ail");
    await page.getByRole("button", { name: "Au poids" }).click();
    await save.click();
    await expect(page.getByText("Écris combien il faut de « Ail »")).toBeVisible();
    await page.getByLabel("Quantité de Ail").fill("80");
    await page.getByText("Perte à l’épluchage").last().click();
    await page.getByLabel("Perte de Ail").fill("20");
    await expect(page.getByText("100 g à sortir du stock")).toBeVisible();
    await page.getByLabel("Préparation").fill("Pommade, puis ail haché.");
    await save.click();

    await expect(heading(page, "Beurre d’escargot")).toBeVisible();
    await expect(page.getByText("Pour 20 portions")).toBeVisible();
    await expect(page.getByText("1 × Plaquette (250 g)")).toBeVisible();
    await expect(page.getByText("100 g à sortir, 20 % de perte")).toBeVisible();

    await page.getByRole("button", { name: "Modifier" }).click();
    await expect(page.getByLabel("Quantité de Beurre doux")).toHaveValue("1");
    await page.getByLabel("Quantité de Beurre doux").fill("2");
    await save.click();
    await expect(page.getByText("2 × Plaquette (500 g)")).toBeVisible();
    await page.getByText(/^Changée .* par Camille/).click();
    await expect(page.getByRole("region", { name: "Version 1" })).toContainText("1 × Plaquette");

    await page.getByRole("link", { name: "Voir l’article" }).click();
    await expect(
      page.getByRole("link", { name: "Voir la recette pour 20 portions" }),
    ).toBeVisible();
    await navigation.getByRole("link", { name: "Articles" }).click();
    await page.getByRole("link", { name: /Beurre doux/ }).click();
    const uses = page.getByRole("region", { name: "Utilisé dans" });
    await uses.getByRole("link", { name: "Beurre d’escargot" }).click();
    await expect(heading(page, "Beurre d’escargot")).toBeVisible();
  });

  await test.step("making the recipe takes its ingredients out of the stock", async () => {
    const left = page.getByRole("region", { name: "Stock" }).locator(".left");
    const openButter = async () => {
      await navigation.getByRole("link", { name: "Articles" }).click();
      await page.getByRole("link", { name: /Beurre doux/ }).click();
    };
    await openButter();
    await expect(left).toContainText("10,87 kg");

    await navigation.getByRole("link", { name: "Cuisine" }).click();
    await page.getByRole("link", { name: "Je fais une recette" }).click();
    await expect(heading(page, "Que fais-tu ?")).toBeVisible();
    await page.getByRole("link", { name: /Beurre d’escargot/ }).click();
    await expect(heading(page, "Je fais : Beurre d’escargot")).toBeVisible();
    const made = page.getByLabel("Quantité de Beurre d’escargot");
    await expect(made).toHaveValue("20");
    await made.fill("");
    await page.getByRole("button", { name: "C’est fait" }).click();
    await expect(page.getByText("Écris combien tu en fais")).toBeVisible();
    await made.fill("40");
    const butter = page.getByRole("listitem").filter({ hasText: "Beurre doux" });
    await expect(butter).toContainText("1 kg");
    await expect(butter).toContainText("Il en reste 10,9 kg");
    await butter.getByRole("button", { name: "Corriger" }).click();
    await page.getByLabel("Quantité de Beurre doux").fill("20");
    await expect(butter).toContainText("Il manque 9,13 kg");
    await expect(page.getByText("Il manque un ingrédient.")).toBeVisible();
    await page.getByLabel("Quantité de Beurre doux").fill("1,2");
    await page.getByRole("button", { name: "C’est fait" }).click();

    const times = page.getByRole("region", { name: "Dernières fois" });
    await expect(times).toContainText("C’est noté, le stock est à jour.");
    await expect(times).toContainText("Beurre doux 1,2 kg, Ail 200 g");
    await page.getByRole("link", { name: "Voir l’article" }).click();
    await expect(left).toContainText("40 portions");
    await openButter();
    await expect(left).toContainText("9,67 kg");

    // It was a mistake: everything goes back.
    await page.getByRole("link", { name: "Beurre d’escargot" }).click();
    await times.getByText("40 portions").click();
    await times.getByRole("button", { name: "Annuler" }).click();
    await times.getByRole("button", { name: "Oui, tout remettre en stock" }).click();
    await expect(times).toContainText("(annulé)");
    await openButter();
    await expect(left).toContainText("10,87 kg");
  });

  await test.step("what a dish costs, and what it leaves", async () => {
    await page.getByRole("link", { name: "Beurre d’escargot" }).click();
    const cost = page.getByRole("region", { name: "Coût" });
    await expect(cost).toContainText("il manque le prix de Ail");
    await cost.getByRole("link", { name: "Ail" }).click();
    await page.getByRole("button", { name: "Livraison" }).click();
    await page.getByLabel("Quantité").fill("100");
    await page.getByLabel("Prix payé pour le tout, HT (€)").fill("1");
    await page.getByRole("button", { name: "Noter", exact: true }).click();
    await page.getByRole("link", { name: "Beurre d’escargot" }).click();
    // 500 g of butter at 8 €/kg and 100 g of garlic, for 20.
    await expect(cost).toContainText("0,25 €/portion");
    await page.getByRole("button", { name: "Modifier" }).click();
    await page.getByLabel("Prix de vente TTC (€)").fill("5,50");
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(cost).toContainText("Il te reste 4,75 € HT. Les ingrédients font 5 % du prix HT.");
    await cost.getByText("Le détail").click();
    await expect(cost.getByRole("listitem").first()).toContainText("500 g à 8,00 €/kg4,00 €");
  });

  await test.step("an agent counts with its own access, until it is withdrawn", async () => {
    await page.getByRole("link", { name: "Compte de Camille" }).click();
    await page.getByRole("link", { name: "Gérer les accès des agents" }).click();
    await page.getByRole("button", { name: "Donner un accès" }).click();
    await page.getByLabel("Nom de l’agent").fill("Lucy");
    await page.getByLabel("Préparer les commandes, sans les envoyer").check();
    await page.getByRole("button", { name: "Créer l’accès" }).click();
    const token = await page.locator("code").innerText();
    await page.getByRole("button", { name: "J’ai rangé la clé" }).click();
    await expect(page.getByText(token)).toHaveCount(0);
    await expect(page.getByText("Pas encore venu")).toBeVisible();

    // From here, only what the guide says, without the chef's session.
    const agent = await playwright.request.newContext({ baseURL: baseURL ?? "" });
    expect(await (await agent.get("/agent-guide.md")).text()).toContain("/v1/agent/access-tokens");
    const enter = () =>
      agent.post("/api/identity/v1/agent/access-tokens", {
        headers: { authorization: `Bearer ${token}` },
      });
    const { accessToken } = await (await enter()).json();
    const authorization = `Bearer ${accessToken}`;
    const found = await agent.get("/api/catalog/v1/items?search=motte", {
      headers: { authorization },
    });
    const [butter] = (await found.json()).items;
    const count = await agent.post("/api/catalog/v1/stock-counts", {
      headers: { authorization, "idempotency-key": crypto.randomUUID() },
      data: {
        zoneId: butter.zoneIds[0],
        lines: [{ itemId: butter.id, quantity: 4, packagingId: butter.packagings[0].id }],
      },
    });
    expect(count.status()).toBe(201);

    await navigation.getByRole("link", { name: "Inventaire" }).click();
    await page.getByRole("link", { name: /un agent/ }).click();
    await expect(page.getByText(/par un agent/)).toBeVisible();
    await expect(page.getByText("1 kg", { exact: true })).toBeVisible();

    // « J'ai fait 20 beurres d'escargot » : the agent finds the recipe and records it.
    const headers = () => ({ authorization, "idempotency-key": crypto.randomUUID() });
    const { recipes } = await (
      await agent.get("/api/catalog/v1/recipes?search=escargot", { headers: { authorization } })
    ).json();
    const production = await agent.post("/api/catalog/v1/productions", {
      headers: headers(),
      data: { recipeId: recipes[0].id, quantity: 20 },
    });
    expect(production.status()).toBe(201);
    expect((await production.json()).used).toHaveLength(2);
    await navigation.getByRole("link", { name: "Recettes" }).click();
    await page.getByRole("link", { name: /Beurre d’escargot/ }).click();
    const latest = page.getByRole("region", { name: "Dernières fois" }).getByRole("listitem");
    await expect(latest.first()).toContainText("par Lucy");

    // It prepares the order, and cannot send it. The chef approves.
    const { needs } = await (
      await agent.get("/api/catalog/v1/order-needs", { headers: { authorization } })
    ).json();
    const [{ supplierId, line }] = needs;
    const orders = "/api/catalog/v1/purchase-orders";
    const lines = [{ packagingId: line.packagingId, quantity: line.quantity }];
    const prepared = await agent.post(orders, { headers: headers(), data: { supplierId, lines } });
    expect(prepared.status()).toBe(201);
    const { id: orderId, version } = await prepared.json();
    const sending = await agent.post(`${orders}/${orderId}/send`, {
      headers: headers(),
      data: { version, through: "phone" },
    });
    expect(sending.status()).toBe(403);
    await navigation.getByRole("link", { name: "Achats" }).click();
    await page.getByRole("link", { name: "Voir les commandes" }).click();
    await page.getByRole("link", { name: /Préparée/ }).click();
    await expect(page.getByText(/par Lucy\. Pas encore envoyée/)).toBeVisible();
    await page.getByRole("button", { name: "C’est commandé" }).click();
    await expect(page.getByText(/Commandée .* par Camille/)).toBeVisible();

    // The journal tells who did what.
    await navigation.getByRole("link", { name: "Cuisine" }).click();
    await page.getByRole("link", { name: "Voir le journal" }).click();
    const today = page.getByRole("region", { name: "Aujourd’hui" }).getByRole("listitem");
    await expect(today.filter({ hasText: "Commande passée" }).first()).toContainText("Camille");
    await page.getByRole("radio", { name: /Lucy/ }).check();
    await expect(today.filter({ hasText: "Commande préparée" }).first()).toContainText("Lucy");
    await expect(today.filter({ hasText: "Commande passée" })).toHaveCount(0);

    await page.getByRole("link", { name: "Compte de Camille" }).click();
    await page.getByRole("link", { name: "Gérer les accès des agents" }).click();
    await expect(page.getByText(/Dernier passage/)).toBeVisible();
    await page.getByRole("button", { name: "Retirer l’accès de Lucy" }).click();
    await page.getByRole("button", { name: "Oui, retirer" }).click();
    await expect(page.getByText("Aucun agent n’a accès")).toBeVisible();
    expect((await enter()).status()).toBe(401);
    await agent.dispose();
  });

  await test.step("a manager is invited, and does not administer the app", async () => {
    await page.getByRole("link", { name: "Compte de Camille" }).click();
    await page.getByRole("link", { name: "Inviter quelqu’un" }).click();
    await page.getByRole("button", { name: "Inviter quelqu’un" }).click();
    const email = `manager-${crypto.randomUUID()}@example.com`;
    await page.getByLabel("Son adresse e-mail").fill(email);
    await expect(page.getByLabel("Son rôle")).toContainText("Chef");
    await expect(page.getByLabel("Son rôle").locator("option:checked")).toHaveText("Responsable");
    await page.getByRole("button", { name: "Créer l’invitation" }).click();
    const link = await page.locator("code").innerText();
    await page.getByRole("button", { name: "J’ai envoyé le lien" }).click();
    await expect(page.getByText(email)).toBeVisible();

    // On the manager's own phone.
    const context = await browser.newContext({ baseURL: baseURL ?? "" });
    const phone = await context.newPage();
    await phone.goto(link);
    await expect(phone.getByText("Le Bistrot t’invite")).toBeVisible();
    await phone.getByLabel("Ton prénom").fill("Sacha");
    await phone.getByLabel("Choisis un mot de passe").fill(`e2e ${crypto.randomUUID()}`);
    await phone.getByRole("button", { name: "Créer mon compte" }).click();
    await expect(heading(phone, "Cuisine")).toBeVisible();
    await phone.goto("/articles");
    await expect(phone.getByRole("link", { name: "Ajouter un article" })).toBeVisible();
    await phone.goto("/compte");
    await expect(heading(phone, "Sacha")).toBeVisible();
    await expect(phone.getByRole("link", { name: /agents|Inviter/ })).toHaveCount(0);
    await phone.goto("/equipe");
    await expect(phone.getByText("Seules les personnes qui gèrent l’équipe")).toBeVisible();

    // The link has served.
    await phone.goto("about:blank");
    await phone.goto(link);
    await expect(phone.getByText("Ce lien a déjà servi")).toBeVisible();
    await context.close();
    await page.reload();
    await expect(page.getByRole("button", { name: "Inviter quelqu’un" })).toBeVisible();
    await expect(page.getByText(email)).toHaveCount(0);
  });

  await test.step("signing in again takes the phone", async () => {
    await page.getByRole("link", { name: "Compte de Camille" }).click();
    await page.getByRole("button", { name: "Se déconnecter" }).click();
    await expect(page).toHaveURL(/connexion$/);
    await signIn(page, owner);
    await page.getByLabel("Code à 6 chiffres").fill(phoneCode(secret, 1));
    await page.getByRole("button", { name: "Se connecter" }).click();
    await expect(heading(page, "Cuisine")).toBeVisible();
  });

  await test.step("a session that ended leads back to the sign-in", async () => {
    const cookies = await page.context().cookies();
    await page.context().clearCookies();
    await page.goto("/articles");
    await expect(page).toHaveURL(/connexion$/);
    await page.context().addCookies(cookies);
  });

  await test.step("without the rights, the actions are not shown", async () => {
    // The server's own refusals are covered by the catalog's tests.
    await page.route("**/api/catalog/v1/access", async (route) => {
      const response = await route.fetch();
      const access = await response.json();
      await route.fulfill({ response, json: { ...access, permissions: ["stock.view"] } });
    });
    await page.goto("/articles");
    await page.getByRole("link", { name: /Beurre doux/ }).click();
    await expect(heading(page, "Beurre doux")).toBeVisible();
    await expect(page.getByRole("button", { name: /Modifier|Archiver|Ajouter/ })).toHaveCount(0);
    await navigation.getByRole("link", { name: "Zones" }).click();
    await expect(page.getByText("Réserve")).toBeVisible();
    await expect(page.getByRole("button")).toHaveCount(0);
  });

  expect(problems).toEqual([]);
});
