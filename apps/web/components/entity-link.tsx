/** @jsxImportSource react */
"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { createContext, Fragment, useContext, type ReactNode } from "react";
import Link from "@/components/link";
import { stageOf } from "@/components/grade-chip";
import { homeOf, type EntityKind } from "@/lib/entities";
import { initialsOf } from "@/lib/initials";

// EntityLink (ADR 0186, #1257): a name drawn as a link to its one home (lib/entities.ts) when the viewer's rights open it, plain text when
// not. `data-entity` is on both. No look of its own: a link takes the kit's link look. AppFrame hands the rights; outside it nothing links.

const Rights = createContext<readonly string[] | null>(null);

export function EntityRights({ rights, children }: { rights: readonly string[]; children?: ReactNode }) {
  return <Rights.Provider value={rights}>{children}</Rights.Provider>;
}

/** `inside`: the name sits in a card that is itself a link or button: tagged, never a second link. */
export function EntityLink({ kind, id, inside, attrs, children }: { kind: EntityKind; id: string | null | undefined; inside?: boolean; /** more attributes for the link or span (a row a test or the panel finds by `data-open-key`) */ attrs?: Record<string, string>; children?: ReactNode }) {
  const rights = useContext(Rights);
  const href = rights && !inside ? homeOf(kind, id, rights) : null;
  // a page does not link to itself: outside Next the hooks give null, and nothing is "here"
  const path = usePathname();
  const search = useSearchParams();
  const [to, query] = (href ?? "").split("?");
  const here = !!href && path === to && [...new URLSearchParams(query)].every(([k, v]) => search?.get(k) === v);
  // a person's initials and a class's stage travel on the link; a table draws them (blocks.css): a face before a name, a class as its chip
  const said = typeof children === "string" ? children : Array.isArray(children) && children.every((c) => typeof c === "string") ? children.join("") : "";
  const marks = kind === "child" || kind === "staff" ? { "data-i": initialsOf(said) || undefined } : kind === "class" ? { "data-stage": stageOf(gradeSaid(said)) } : {};
  return href && !here ? (
    <Link href={href} data-entity={kind} {...marks} {...attrs}>
      {children}
    </Link>
  ) : (
    <span data-entity={kind} {...marks} {...attrs}>{children}</span>
  );
}

/** The grade a class's name starts with ("Grade 2 Gurukul", "G2 Gurukul", "Nursery Neev", "K1 A") as its code, or none. */
const gradeSaid = (name: string): string | undefined => {
  const m = /^(?:Grade\s+(\d+)|G(\d+)|(K[12])|(PG|Playgroup)|(N|Nursery))\b/i.exec(name.trim());
  if (!m) return undefined;
  return m[1] || m[2] ? `G${m[1] ?? m[2]}` : m[3] ? m[3].toUpperCase() : m[4] ? "PG" : "N";
};

/** A sentence a page wrote that holds one name: each place `name` stands in it is drawn as that entity's EntityLink. */
export function EntityText({ text, name, kind, id, inside }: { text: string; name: string; kind: EntityKind; id: string | null | undefined; inside?: boolean }) {
  // whole words only: a name inside a longer word or name ("Rose" in "K2 Rose") is not a mention (a lookbehind keeps the match from starting mid-word)
  const parts = name ? text.split(new RegExp(`(?<![\\p{L}\\p{N}])(${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})(?![\\p{L}\\p{N}])`, "u")) : [text];
  return (
    <>
      {parts.map((p, i) => (
        <Fragment key={i}>{i % 2 ? <EntityLink kind={kind} id={id} inside={inside}>{name}</EntityLink> : p}</Fragment>
      ))}
    </>
  );
}
