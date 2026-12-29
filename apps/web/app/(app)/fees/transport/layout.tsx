import type { ReactNode } from "react";
import { LineTabs } from "@/components/line-tabs";

/** The bus: a tab of the menu's Daycare, clubs, bus (ADR 0321). Each page checks who is asking on its own. */
export default function BusLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <LineTabs line="care" />
      {children}
    </>
  );
}
