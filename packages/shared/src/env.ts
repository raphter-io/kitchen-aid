/**
 * Lit les variables d'environnement obligatoires, ou échoue au démarrage en
 * nommant toutes celles qui manquent. Les valeurs ne sont jamais affichées.
 */
export function requireEnv<const Name extends string>(
  names: readonly Name[],
  env: Readonly<Record<string, string | undefined>> = process.env,
): Record<Name, string> {
  const missing = names.filter((name) => !env[name]?.trim());
  if (missing.length > 0) {
    throw new Error(`Variables d'environnement manquantes : ${missing.join(", ")}`);
  }
  return Object.fromEntries(names.map((name) => [name, env[name]])) as Record<Name, string>;
}
