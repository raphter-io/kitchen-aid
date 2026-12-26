"use client";

import { type FormEvent, useState } from "react";
import type { ChangeSupplier, Supplier } from "../lib/api.ts";
import { useAction } from "../lib/hooks.ts";
import { DAYS, readWebsite } from "../lib/suppliers.ts";
import { Field, Notice } from "./ui.tsx";

export type SupplierFields = Omit<ChangeSupplier, "version"> & { name: string };
type Contact = NonNullable<ChangeSupplier["contacts"]>[number];

interface Props {
  /** The supplier to change, or nothing to add one. */
  supplier?: Supplier;
  save: (fields: SupplierFields) => Promise<void>;
  cancel: () => void;
}

/** A contact on the form, new or not. `key` tells its fields from those of the others. */
interface Entry {
  key: string;
  contact?: Supplier["contacts"][number];
}

const newEntry = (): Entry => ({ key: crypto.randomUUID() });

export function SupplierForm({ supplier, save, cancel }: Props) {
  const { busy, error, setError, run } = useAction();
  const [entries, setEntries] = useState<Entry[]>(() =>
    supplier ? supplier.contacts.map((contact) => ({ key: contact.id, contact })) : [newEntry()],
  );

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim() || null;

    const websiteUrl = readWebsite(text("website") ?? "");
    const takesOrdersOnline = form.has("online");
    if (websiteUrl === undefined) {
      setError("L’adresse du site n’est pas lisible. Écris-la comme dans le navigateur.");
      return;
    }
    if (takesOrdersOnline && !websiteUrl) {
      setError("Pour commander sur le site, écris son adresse.");
      return;
    }

    const contacts: Contact[] = [];
    for (const { key, contact } of entries) {
      const name = text(`${key}-name`);
      const phone = text(`${key}-phone`);
      const email = text(`${key}-email`);
      const role = text(`${key}-role`);
      const note = text(`${key}-note`);
      const takesOrdersBy = form.getAll(`${key}-orders`) as Contact["takesOrdersBy"] & {};
      // Left as it came: nobody to add.
      if (!contact && !name && !phone && !email && !role && !note) continue;
      if (!name) {
        setError("Donne un nom à chaque contact, par exemple « Accueil ».");
        return;
      }
      if (takesOrdersBy.includes("phone") && !phone) {
        setError(`Pour commander par téléphone, écris le numéro de ${name}.`);
        return;
      }
      if (takesOrdersBy.includes("email") && !email) {
        setError(`Pour commander par e-mail, écris l’adresse de ${name}.`);
        return;
      }
      const fields = { name, role, phone, email, takesOrdersBy, note };
      contacts.push(contact ? { ...fields, id: contact.id } : fields);
    }

    void run(() =>
      save({
        name: text("name") ?? "",
        websiteUrl,
        takesOrdersOnline,
        deliveryDays: form.getAll("days").map(Number),
        note: text("note"),
        contacts,
      }),
    );
  };

  return (
    <form method="post" onSubmit={submit}>
      <Field label="Nom" name="name" required maxLength={100} defaultValue={supplier?.name} />
      <fieldset className="choices">
        <legend>Livre le</legend>
        {DAYS.map((day, index) => (
          <label key={day}>
            <input
              type="checkbox"
              name="days"
              value={index + 1}
              defaultChecked={supplier?.deliveryDays.includes(index + 1)}
            />
            {day}
          </label>
        ))}
      </fieldset>
      <Field
        label="Site web"
        name="website"
        inputMode="url"
        autoCapitalize="none"
        autoComplete="off"
        maxLength={490}
        placeholder="exemple.fr"
        defaultValue={supplier?.websiteUrl ?? ""}
      />
      <div className="choices">
        <label>
          <input type="checkbox" name="online" defaultChecked={supplier?.takesOrdersOnline} />
          On commande sur ce site
        </label>
      </div>
      <Field
        label="À savoir"
        hint="Par exemple : commander avant 11 h, minimum 150 €."
        name="note"
        maxLength={1000}
        defaultValue={supplier?.note ?? ""}
      />

      <h2>Contacts</h2>
      {entries.map(({ key, contact }, index) => (
        <fieldset key={key} className="card">
          <legend className="unseen">{contact?.name ?? `Contact ${index + 1}`}</legend>
          <Field
            label="Nom du contact"
            name={`${key}-name`}
            autoComplete="off"
            maxLength={100}
            defaultValue={contact?.name}
          />
          <Field
            label="Fonction"
            name={`${key}-role`}
            autoComplete="off"
            maxLength={100}
            placeholder="Commercial, secrétariat…"
            defaultValue={contact?.role ?? ""}
          />
          <Field
            label="Téléphone"
            name={`${key}-phone`}
            type="tel"
            autoComplete="off"
            maxLength={30}
            pattern="\+?\d[\d \(\)\.\-]*\d"
            title="Des chiffres, avec des espaces si tu veux"
            defaultValue={contact?.phone ?? ""}
          />
          <Field
            label="E-mail"
            name={`${key}-email`}
            type="email"
            autoComplete="off"
            maxLength={254}
            defaultValue={contact?.email ?? ""}
          />
          <fieldset className="choices">
            <legend>Prend les commandes</legend>
            <label>
              <input
                type="checkbox"
                name={`${key}-orders`}
                value="phone"
                defaultChecked={contact?.takesOrdersBy.includes("phone")}
              />
              Par téléphone
            </label>
            <label>
              <input
                type="checkbox"
                name={`${key}-orders`}
                value="email"
                defaultChecked={contact?.takesOrdersBy.includes("email")}
              />
              Par e-mail
            </label>
          </fieldset>
          <Field
            label="Note"
            name={`${key}-note`}
            autoComplete="off"
            maxLength={1000}
            defaultValue={contact?.note ?? ""}
          />
          <button
            type="button"
            className="link danger"
            aria-label={`Retirer ${contact?.name ?? `le contact ${index + 1}`}`}
            onClick={() => setEntries(entries.filter((it) => it.key !== key))}
          >
            Retirer ce contact
          </button>
        </fieldset>
      ))}
      {entries.length < 20 && (
        <button
          type="button"
          className="button quiet"
          onClick={() => setEntries([...entries, newEntry()])}
        >
          Ajouter un contact
        </button>
      )}
      {error && <Notice>{error}</Notice>}
      <div className="actions">
        <button type="submit" className="button" disabled={busy}>
          {supplier ? "Enregistrer" : "Ajouter le fournisseur"}
        </button>
        <button type="button" className="button quiet" onClick={cancel}>
          Annuler
        </button>
      </div>
    </form>
  );
}
