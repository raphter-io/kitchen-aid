"use client";

import { Fragment, useCallback, useState } from "react";
import { type PurchaseOrder, read } from "../lib/api.ts";
import { useAction, useLoad } from "../lib/hooks.ts";
import {
  CHANNELS,
  type Channel,
  channelsOf,
  mailLink,
  textLink,
  writeMessage,
} from "../lib/orders.ts";
import { callLink } from "../lib/suppliers.ts";
import { Icon } from "./icon.tsx";
import { useKitchen } from "./kitchen.tsx";
import { Notice } from "./ui.tsx";

interface Props {
  order: PurchaseOrder;
  onSent: (order: PurchaseOrder) => void;
}

/** Everything needed to order the way this supplier takes orders. The person does the sending. */
export function OrderSending({ order, onSent }: Props) {
  const { catalog, can, establishment, me } = useKitchen();
  const { busy, error, setError, run } = useAction();
  const [chosen, setChosen] = useState<Channel>();
  const [copied, setCopied] = useState(false);
  const { supplierId } = order;
  const seesSupplier = can("supplier.view");
  const { data, error: loadError } = useLoad(
    useCallback(
      async () => ({
        supplier: seesSupplier
          ? await read(
              catalog.GET("/v1/suppliers/{supplierId}", { params: { path: { supplierId } } }),
            )
          : undefined,
      }),
      [catalog, seesSupplier, supplierId],
    ),
  );
  if (loadError) return <Notice>{loadError}</Notice>;
  if (!data) return <p role="status">Chargement…</p>;

  const { supplier } = data;
  const channels = channelsOf(supplier);
  const channel = chosen ?? channels[0] ?? "phone";
  const restaurant = establishment?.name ?? "";
  const message = writeMessage(order, { restaurant, sender: me.displayName });
  /** Those who take orders this way, otherwise anyone who can be reached. */
  const reached = (means: "email" | "phone") => {
    const all = supplier?.contacts.filter((it) => it[means]) ?? [];
    const taking = all.filter((it) => it.takesOrdersBy.includes(means));
    return taking.length > 0 ? taking : all;
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
    } catch {
      setError("La copie n’a pas marché. Appuie longuement sur le message pour le copier.");
    }
  };
  const confirm = () =>
    run(async () => {
      const sent = await read(
        catalog.POST("/v1/purchase-orders/{orderId}/send", {
          params: { path: { orderId: order.id } },
          body: { version: order.version, through: channel },
        }),
      );
      onSent(sent);
      scrollTo(0, 0);
    });

  return (
    <section aria-labelledby="sending">
      <h2 id="sending">Passer la commande</h2>
      {channels.length > 1 && (
        <fieldset className="choices">
          <legend className="unseen">Comment commander</legend>
          {channels.map((it) => (
            <label key={it}>
              <input
                type="radio"
                name="channel"
                checked={it === channel}
                onChange={() => setChosen(it)}
              />
              {CHANNELS[it].label}
            </label>
          ))}
        </fieldset>
      )}
      <p className="message">{message}</p>
      <button type="button" className="button quiet" onClick={copy}>
        {copied ? "Copié" : "Copier le message"}
      </button>
      {channel === "website" && supplier?.websiteUrl && (
        <a href={supplier.websiteUrl} target="_blank" rel="noreferrer" className="button quiet">
          Ouvrir le site
        </a>
      )}
      {channel === "email" &&
        reached("email").map(({ id, name, email }) => (
          <a
            key={id}
            href={mailLink(email ?? "", `Commande ${restaurant}`, message)}
            className="button quiet"
          >
            <Icon name="mail" />
            Écrire à {name}
          </a>
        ))}
      {channel === "phone" &&
        reached("phone").map(({ id, name, phone }) => (
          <Fragment key={id}>
            <a href={textLink(phone ?? "", message)} className="button quiet">
              <Icon name="mail" />
              Écrire un SMS à {name}
            </a>
            <a href={callLink(phone ?? "")} className="button quiet">
              <Icon name="phone" />
              Appeler {name}
            </a>
          </Fragment>
        ))}
      {error && <Notice>{error}</Notice>}
      <p className="hint">
        L’appli n’envoie rien toute seule. Une fois la commande passée, dis-le ici.
      </p>
      <button type="button" className="button" disabled={busy} onClick={confirm}>
        C’est commandé
      </button>
    </section>
  );
}
