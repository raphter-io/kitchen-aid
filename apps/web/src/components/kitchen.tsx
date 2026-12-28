"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  ApiFailure,
  type CatalogApi,
  createCatalogApi,
  identityApi,
  type Me,
  read,
} from "../lib/api.ts";
import { explain } from "../lib/messages.ts";
import { Icon, type IconName } from "./icon.tsx";
import { Notice } from "./ui.tsx";

interface Kitchen {
  me: Me;
  establishment: Me["establishments"][number] | undefined;
  choose: (establishmentId: string) => void;
  /** Hides what a person may not do. The API checks again, whatever is shown. */
  can: (permission: string) => boolean;
  canRead: boolean;
  mustSecure: boolean;
  catalog: CatalogApi;
  refresh: () => Promise<void>;
}

const Context = createContext<Kitchen | undefined>(undefined);

export function useKitchen(): Kitchen {
  const kitchen = useContext(Context);
  if (!kitchen) throw new Error("useKitchen used outside KitchenProvider");
  return kitchen;
}

const CHOICE = "establishment";

/** Where « Retour » leads. The other places are in the navigation. */
function parentOf(pathname: string): string | undefined {
  if (pathname === "/agents" || pathname === "/equipe") return "/compte";
  if (pathname === "/zones" || pathname === "/journal") return "/";
  if (/^\/recettes\/.+\/faire$/.test(pathname)) return pathname.replace(/\/faire$/, "");
  if (pathname.startsWith("/produits/") || pathname === "/commandes") return "/fournisseurs";
  return ["/articles", "/recettes", "/inventaires", "/fournisseurs", "/commandes"].find((place) =>
    pathname.startsWith(`${place}/`),
  );
}

export function KitchenProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [me, setMe] = useState<Me>();
  const [chosen, setChosen] = useState<string>();
  const [permissions, setPermissions] = useState<string[]>();
  const [mustSecure, setMustSecure] = useState(false);
  const [error, setError] = useState<string>();

  const establishment = me?.establishments.find((it) => it.id === chosen) ?? me?.establishments[0];
  const establishmentId = establishment?.id;
  const catalog = useMemo(() => createCatalogApi(establishmentId ?? ""), [establishmentId]);

  const refresh = useCallback(async () => {
    try {
      setMe(await read(identityApi.GET("/v1/me")));
      setError(undefined);
    } catch (failure) {
      setError(explain(failure));
    }
  }, []);

  useEffect(() => {
    setChosen(localStorage.getItem(CHOICE) ?? undefined);
    void refresh();
  }, [refresh]);

  // Also when `me` changes: turning two-factor authentication on opens the establishment.
  useEffect(() => {
    if (!me) return;
    if (!establishmentId) {
      setPermissions([]);
      return;
    }
    let current = true;
    read(catalog.GET("/v1/access")).then(
      (access) => {
        if (!current) return;
        setPermissions(access.permissions);
        setMustSecure(false);
        setError(undefined);
      },
      (failure) => {
        if (!current) return;
        if (failure instanceof ApiFailure && failure.code === "two_factor_setup_required") {
          setPermissions([]);
          setMustSecure(true);
        } else setError(explain(failure));
      },
    );
    return () => {
      current = false;
    };
  }, [me, establishmentId, catalog]);

  useEffect(() => {
    if (mustSecure && pathname !== "/compte") router.replace("/compte");
  }, [mustSecure, pathname, router]);

  if (!me || !permissions || (mustSecure && pathname !== "/compte")) {
    return (
      <main className="page">
        {error ? (
          <>
            <Notice>{error}</Notice>
            <button type="button" className="button" onClick={() => location.reload()}>
              Réessayer
            </button>
          </>
        ) : (
          <p role="status">Chargement…</p>
        )}
      </main>
    );
  }

  const can = (permission: string) => permissions.includes(permission);
  const canRead = can("stock.view") || can("stock_count.submit");
  const back = parentOf(pathname);
  const kitchen: Kitchen = {
    me,
    establishment,
    choose: (id) => {
      localStorage.setItem(CHOICE, id);
      setPermissions(undefined);
      setChosen(id);
    },
    can,
    canRead,
    mustSecure,
    catalog,
    refresh,
  };

  return (
    <Context value={kitchen}>
      <header className="bar">
        {back && (
          <Link href={back} aria-label="Retour">
            <Icon name="back" />
          </Link>
        )}
        <span>{establishment?.name ?? "Cuisine"}</span>
        <Link href="/compte" className="person" aria-label={`Compte de ${me.displayName}`}>
          {me.displayName.slice(0, 1).toUpperCase()}
        </Link>
      </header>
      {/* Another establishment starts every screen afresh. */}
      <main className="page" key={establishmentId}>
        {children}
      </main>
      {/* Until the account is secured, every other place leads back here. */}
      {!mustSecure && <Navigation canRead={canRead} can={can} />}
    </Context>
  );
}

/** Five places at most fit on a phone. The account is also behind the initial at the top. */
function Navigation({ canRead, can }: Pick<Kitchen, "canRead" | "can">) {
  const pathname = usePathname();
  const places: { href: string; label: string; icon: IconName }[] = canRead
    ? [
        { href: "/", label: "Cuisine", icon: "kitchen" },
        { href: "/articles", label: "Articles", icon: "items" },
        ...(can("stock_count.submit")
          ? [{ href: "/inventaires", label: "Inventaire", icon: "count" } as const]
          : []),
        // Zones are set up once: the dashboard leads there too.
        can("recipe.view")
          ? { href: "/recettes", label: "Recettes", icon: "recipes" }
          : { href: "/zones", label: "Zones", icon: "zones" },
        can("supplier.view")
          ? { href: "/fournisseurs", label: "Achats", icon: "purchases" }
          : { href: "/compte", label: "Compte", icon: "account" },
      ]
    : [
        { href: "/", label: "Cuisine", icon: "kitchen" },
        { href: "/compte", label: "Compte", icon: "account" },
      ];
  return (
    <nav className="tabs" aria-label="Navigation principale">
      {places.map(({ href, label, icon }) => {
        const here =
          href === "/"
            ? pathname === "/"
            : pathname.startsWith(href) ||
              (href === "/fournisseurs" && /^\/(produits|commandes)/.test(pathname));
        return (
          <Link key={href} href={href} aria-current={here ? "page" : undefined}>
            <Icon name={icon} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
