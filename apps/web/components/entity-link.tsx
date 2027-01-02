/** @jsxImportSource react */
"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { createContext, Fragment, useContext, type ReactNode } from "react";
import Link from "@/components/link";
import { GradeChip, stageOf } from "@/components/grade-chip";
import { homeOf, type EntityKind } from "@/lib/entities";
import { classSaid, gradeSaid } from "@/lib/grade-said";
import { initialsOf } from "@/lib/initials";

// EntityLink (ADR 0186, #1257): a name drawn as a link to its one home (lib/entities.ts) when the viewer's rights open it, plain text when
// not. `data-entity` is on both. No look of its own: a link takes the kit's link look. AppFrame hands the rights; outside it nothing links.

const Rights = createContext<readonly string[] | null>(null);
type GradeRow = { code: string; name: string };
const Grades = createContext<readonly GradeRow[]>([]);

export function EntityRights({ rights, grades = [], children }: { rights: readonly string[]; /** the school's grade rows: which stage a class's name belongs to */ grades?: readonly GradeRow[]; children?: ReactNode }) {
  return (
    <Rights.Provider value={rights}>
      <Grades.Provider value={grades}>{children}</Grades.Provider>
    </Rights.Provider>
  );
}

/** Classes or grades a table names in words, each in its stage's chip; words with no stage stay words. */
export function GradeWords({ words }: { words: string }) {
  const grades = useContext(Grades);
  const each = words.split(/\s*[,·]\s+/).filter(Boolean);
  const codes = each.map((x) => gradeSaid(x, grades));
  if (!each.length || !codes.every((c) => stageOf(c))) return <>{classSaid(words)}</>;
  return <span className="inline-flex flex-wrap gap-[var(--space-0)]">{each.map((x, i) => <GradeChip key={x} grade={codes[i]!} label={x} />)}</span>;
}

/** `inside`: the name sits in a card that is itself a link or button: tagged, never a second link. */
export function EntityLink({ kind, id, inside, part, attrs, children }: { kind: EntityKind; id: string | null | undefined; inside?: boolean; /** the part of its page to open, as the address says it ("year=2027-28") */ part?: string; /** more attributes for the link or span (a row a test or the panel finds by `data-open-key`) */ attrs?: Record<string, string>; children?: ReactNode }) {
  const rights = useContext(Rights);
  const grades = useContext(Grades);
  const home = rights && !inside ? homeOf(kind, id, rights) : null;
  const href = home && part ? `${home}${home.includes("?") ? "&" : "?"}${part}` : home;
  // a page does not link to itself: outside Next the hooks give null, and nothing is "here"
  const path = usePathname();
  const search = useSearchParams();
  const [to, query] = (href ?? "").split("?");
  const here = !!href && path === to && [...new URLSearchParams(query)].every(([k, v]) => search?.get(k) === v);
  // a person's initials and a class's stage travel on the link; a table draws them (blocks.css): a face before a name, a class as its chip
  const said = typeof children === "string" ? children : Array.isArray(children) && children.every((c) => typeof c === "string") ? children.join("") : "";
  const marks = kind === "child" || kind === "staff" ? { "data-i": initialsOf(said) || undefined } : kind === "class" ? { "data-stage": stageOf(gradeSaid(said, grades)) } : {};
  const shown = kind === "class" && said ? classSaid(said) : children;
  return href && !here ? (
    <Link href={href} data-entity={kind} {...marks} {...attrs}>
      {shown}
    </Link>
  ) : (
    <span data-entity={kind} {...marks} {...attrs}>{shown}</span>
  );
}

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
