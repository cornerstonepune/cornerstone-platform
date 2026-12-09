/** @jsxImportSource react */
"use client";

import { createContext, useContext, type ReactNode } from "react";
import Link from "@/components/link";
import { homeOf, type EntityKind } from "@/lib/entities";

// EntityLink (ADR 0186, #1257): a name drawn as a link to its one home (lib/entities.ts) when the viewer's rights open it, plain text when
// not. `data-entity` is on both. No look of its own: a link takes the kit's link look. AppFrame hands the rights; outside it nothing links.

const Rights = createContext<readonly string[] | null>(null);

export function EntityRights({ rights, children }: { rights: readonly string[]; children?: ReactNode }) {
  return <Rights.Provider value={rights}>{children}</Rights.Provider>;
}

export function EntityLink({ kind, id, children }: { kind: EntityKind; id: string | null | undefined; children?: ReactNode }) {
  const rights = useContext(Rights);
  const href = rights ? homeOf(kind, id, rights) : null;
  return href ? (
    <Link href={href} data-entity={kind}>
      {children}
    </Link>
  ) : (
    <span data-entity={kind}>{children}</span>
  );
}
