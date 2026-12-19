// Entity homes (ADR 0186, #1257): every name of a child, family, class, staff member, assessment, receipt or ticket links to the one page
// where that thing lives. One registry says where, and which right (ADR 0174) opens it; components/entity-link.tsx draws the name with it.

export type EntityKind = "child" | "family" | "class" | "staff" | "assessment" | "receipt" | "ticket";

type Home = { right: string; href: (id: string) => string };

const e = encodeURIComponent;

/** Per kind, the homes in order of preference: the first whose right the viewer holds is the link. */
export const ENTITY_HOMES: Record<EntityKind, readonly Home[]> = {
  child: [{ right: "children", href: (id) => `/growth/${e(id)}` }],
  family: [
    // the family page is the family's one home (ADR 0266, Nimish 19 Dec 2026: "clicking on a parent ... just goes on to this fee part");
    // its fees are a tab of it. Whoever holds only fees still lands on the family's fees.
    { right: "families", href: (id) => `/setup/families/${e(id)}` },
    { right: "fees", href: (id) => `/fees/${e(id)}` },
  ],
  class: [{ right: "children", href: (id) => `/children/${e(id)}` }],
  staff: [{ right: "setup", href: (id) => `/setup/staff?open=person:${e(id)}` }],
  assessment: [{ right: "assessments", href: (id) => `/children/assessments/${e(id)}` }],
  receipt: [{ right: "receipts", href: (id) => `/fees/receipts?r=${e(id)}` }],
  ticket: [{ right: "tickets", href: (id) => `/children/parents?t=${e(id)}` }],
};

/** The address of a thing's home for a viewer holding `rights`; null when there is no id or no right opens it. */
export function homeOf(kind: EntityKind, id: string | null | undefined, rights: readonly string[]): string | null {
  if (!id) return null;
  const home = ENTITY_HOMES[kind].find((h) => rights.includes(h.right));
  return home ? home.href(id) : null;
}
