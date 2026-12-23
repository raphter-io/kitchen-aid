import "@fontsource-variable/sofia-sans";
import "@fontsource-variable/sofia-sans-semi-condensed";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Cuisine",
  robots: { index: false },
  icons: { icon: "/icons/192.png", apple: "/icons/192.png" },
};

export const viewport: Viewport = { themeColor: "#0f4a3c" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  await connection(); // rendered for each request, since the nonce of its scripts changes
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
