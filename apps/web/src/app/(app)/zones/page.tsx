"use client";

import { type FormEvent, useCallback, useState } from "react";
import { useKitchen } from "../../../components/kitchen.tsx";
import { Field, Notice, Select, ZONE_TYPES, ZoneName } from "../../../components/ui.tsx";
import { read, type StorageZone, type ZoneType } from "../../../lib/api.ts";
import { useAction, useIdempotencyKey, useLoad } from "../../../lib/hooks.ts";

export default function ZonesPage() {
  const { catalog, can } = useKitchen();
  const { busy, error: actionError, run } = useAction();
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<string>();
  const key = useIdempotencyKey();
  const {
    data: zones,
    error,
    reload,
  } = useLoad(
    useCallback(
      () => read(catalog.GET("/v1/storage-zones", { params: { query: { archived: true } } })),
      [catalog],
    ),
  );
  const editable = can("zone.manage");
  const active = zones?.filter((zone) => !zone.archived) ?? [];
  const archived = zones?.filter((zone) => zone.archived) ?? [];
  const top = active.filter((zone) => !zone.parentZoneId);

  const add = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async () => {
      await read(
        catalog.POST("/v1/storage-zones", {
          params: { header: { "Idempotency-Key": key.get() } },
          body: {
            name: String(form.get("name")).trim(),
            zoneType: String(form.get("zoneType")) as ZoneType,
            parentZoneId: String(form.get("parentZoneId") ?? "") || null,
          },
        }),
      );
      key.renew();
      setAdding(false);
      await reload();
    });
  };

  const rename = (zone: StorageZone) => (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name")).trim();
    void run(async () => {
      await read(
        catalog.PATCH("/v1/storage-zones/{zoneId}", {
          params: { path: { zoneId: zone.id } },
          body: { version: zone.version, name },
        }),
      );
      setRenaming(undefined);
      await reload();
    });
  };

  const toggleArchive = (zone: StorageZone) =>
    run(async () => {
      const request = { params: { path: { zoneId: zone.id } }, body: { version: zone.version } };
      await read(
        zone.archived
          ? catalog.POST("/v1/storage-zones/{zoneId}/restore", request)
          : catalog.POST("/v1/storage-zones/{zoneId}/archive", request),
      );
      await reload();
    });

  const line = (zone: StorageZone) => (
    <>
      {renaming === zone.id ? (
        <form method="post" onSubmit={rename(zone)}>
          <Field
            label="Nouveau nom"
            name="name"
            required
            maxLength={100}
            defaultValue={zone.name}
            autoFocus
          />
          <div className="actions">
            <button type="submit" className="button" disabled={busy}>
              Renommer
            </button>
            <button type="button" className="button quiet" onClick={() => setRenaming(undefined)}>
              Annuler
            </button>
          </div>
        </form>
      ) : (
        <>
          <div>
            <ZoneName type={zone.zoneType}>{zone.name}</ZoneName>
            <small>{ZONE_TYPES[zone.zoneType]}</small>
          </div>
          {editable && (
            <div className="line-actions">
              {!zone.archived && (
                <button
                  type="button"
                  className="link"
                  onClick={() => setRenaming(zone.id)}
                  aria-label={`Renommer ${zone.name}`}
                >
                  Renommer
                </button>
              )}
              <button
                type="button"
                className="link"
                disabled={busy}
                onClick={() => toggleArchive(zone)}
                aria-label={`${zone.archived ? "Restaurer" : "Archiver"} ${zone.name}`}
              >
                {zone.archived ? "Restaurer" : "Archiver"}
              </button>
            </div>
          )}
        </>
      )}
    </>
  );

  return (
    <>
      <title>Zones</title>
      <h1>Zones</h1>
      {editable && !adding && (
        <button type="button" className="button" onClick={() => setAdding(true)}>
          Ajouter une zone
        </button>
      )}
      {adding && (
        <form method="post" onSubmit={add}>
          <Field label="Nom de la zone" name="name" required maxLength={100} autoFocus />
          <div className="pair">
            <Select label="Température" name="zoneType" defaultValue="chilled">
              {Object.entries(ZONE_TYPES).map(([type, label]) => (
                <option key={type} value={type}>
                  {label}
                </option>
              ))}
            </Select>
            {top.length > 0 && (
              <Select label="À l’intérieur de" name="parentZoneId" defaultValue="">
                <option value="">Aucune zone</option>
                {top.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </Select>
            )}
          </div>
          <div className="actions">
            <button type="submit" className="button" disabled={busy}>
              Ajouter la zone
            </button>
            <button type="button" className="button quiet" onClick={() => setAdding(false)}>
              Annuler
            </button>
          </div>
        </form>
      )}
      {(error ?? actionError) && <Notice>{error ?? actionError}</Notice>}
      {!zones && !error && <p role="status">Chargement…</p>}
      {zones && active.length === 0 && (
        <p>Aucune zone pour l’instant. Commence par la chambre froide et la réserve.</p>
      )}
      <ul className="lines">
        {top.flatMap((zone) => [
          <li key={zone.id}>{line(zone)}</li>,
          ...active
            .filter((it) => it.parentZoneId === zone.id)
            .map((child) => (
              <li key={child.id} className="inner">
                {line(child)}
              </li>
            )),
        ])}
      </ul>
      {editable && archived.length > 0 && (
        <details>
          <summary>Zones archivées</summary>
          <ul className="lines">
            {archived.map((zone) => (
              <li key={zone.id}>{line(zone)}</li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
