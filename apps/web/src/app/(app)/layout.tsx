import type { ReactNode } from "react";
import { KitchenProvider } from "../../components/kitchen.tsx";

export default function AppLayout({ children }: { children: ReactNode }) {
  return <KitchenProvider>{children}</KitchenProvider>;
}
