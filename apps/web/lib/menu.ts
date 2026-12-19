// The site's menu: a left rail grouped by job (ADR 0171, Nimish 8 Dec 2026; it replaced the top bar of CP-66). Each line is a section holding one page,
// and each line belongs to one group: Today, Teaching, Office, Staff (Me for anyone but the coordinator). Each existing route belongs to one line by
// its `match`, the longest matching prefix winning. Pure, so a test can read it. Nothing here names a subject (docs/ux-rules.md rule 6).
//
// A line is listed once its page is on main (ADR 0171, item 4; tests/u171-rail.spec.ts fails a line whose route has no page.tsx). Attendance
// (/attendance, which took the Register's place in Teaching, ADR 0190), Receipts (/fees/receipts) and Leave (/staff/leave) are added by the PR that
// adds their page (see `sectionsFor`).
import type { IconName } from "./icons";

/** `guide: false`: the page has no page of the Guide yet (packages/engine/tests/test_guide.py reads the entries written
 *  `{ href, label, ...`). `coordinator`: only the coordinator's menu lists it. */
export type MenuPage = { href: string; label: string; match: readonly string[]; guide?: false; coordinator?: boolean };
export type SectionKey = "today" | "work" | "register" | "tickets" | "timetable" | "children" | "assessments" | "curriculum" | "fees" | "families" | "notices" | "leave" | "money" | "stock" | "setup";
export type GroupKey = "today" | "teaching" | "office" | "staff";
/** The rail's groups, in order. The last reads "Me" for anyone but the coordinator (`groupLabel`). */
export const GROUPS: readonly { key: GroupKey; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "teaching", label: "Teaching" },
  { key: "office", label: "Office" },
  { key: "staff", label: "Staff" },
];
export const groupLabel = (key: GroupKey, coordinator: boolean) => (key === "staff" && !coordinator ? "Me" : (GROUPS.find((g) => g.key === key)?.label ?? key));
/** The rail's own headings (ADR 0216, Nimish 11 Dec 2026: "the menu has become too long"): Teaching holds Today's lines too, Office the rest.
 *  The Staff group's lines (Leave, Claims, Stock) are not on the rail: they are the person's own, in the person's menu (`mineFor`). */
export const RAIL_GROUPS: readonly { key: "teaching" | "office"; label: string; holds: readonly GroupKey[] }[] = [
  { key: "teaching", label: "Teaching", holds: ["today", "teaching"] },
  { key: "office", label: "Office", holds: ["office"] },
];
export const railGroup = (g: GroupKey) => RAIL_GROUPS.find((r) => r.holds.includes(g))?.key;
/** One menu line is one section holding its one page, in one group (ADR 0171). The other pages of a section are reached from inside it (Setup lists
 *  its own; the Timetable's views are its own buttons). Setup is not a line of a group: it is School setup in the rail's foot. */
/** `tabOf`: the section is a tab of another line (ADR 0216): it keeps its own key, right and pages, but the rail shows it inside that line. */
export type Section = { key: SectionKey; label: string; icon: IconName; group?: GroupKey; coordinator?: boolean; opens?: readonly string[]; tabOf?: SectionKey; pages: readonly MenuPage[] };

export const SECTIONS: readonly Section[] = [
  {
    key: "today",
    label: "My day",
    icon: "today",
    group: "today",
    pages: [{ href: "/my-day", label: "My day", match: ["/my-day", "/period", "/notes", "/staff"] }],
  },
  {
    // Work (ADR 0260): events, playbooks and staff chat; On me is My day's first tab. Its right `work` counts only while the pilot switch is open.
    key: "work",
    label: "Work",
    icon: "checklist",
    group: "today",
    pages: [
      { label: "Events", href: "/work", match: ["/work"], guide: false },
      { label: "Playbooks", href: "/work/playbooks", match: ["/work/playbooks"], guide: false },
      { label: "Duties", href: "/work/duties", match: ["/work/duties"], guide: false },
      { label: "Chat", href: "/work/chat", match: ["/work/chat"], guide: false },
    ],
  },
  {
    key: "tickets",
    label: "Parent tickets",
    icon: "tickets",
    group: "today",
    tabOf: "families", // a tab of Parents (ADR 0216)
    pages: [
      { label: "Parent tickets", href: "/children/parents", match: ["/children/parents"], guide: false },
      // the numbers behind the queue (ADR 0233): a second tab of Parents beside Tickets
      { label: "How we're doing", href: "/children/parents/dashboard", match: ["/children/parents/dashboard"], guide: false },
    ],
  },
  {
    key: "register", // the right's code (config access.rights), kept so no one loses the line
    label: "Attendance",
    icon: "register",
    group: "teaching",
    pages: [{ label: "Attendance", href: "/attendance", match: ["/attendance", "/children/register"], guide: false }],
  },
  {
    key: "timetable",
    label: "Timetable",
    icon: "week",
    group: "teaching",
    pages: [{ label: "Timetable", href: "/timetable", match: ["/timetable"], guide: false }],
  },
  {
    key: "children",
    label: "Children",
    icon: "child",
    group: "teaching",
    pages: [{ label: "Children", href: "/children", match: ["/children", "/growth", "/across"], guide: false }],
  },
  {
    key: "assessments",
    label: "Assessments",
    icon: "assessment",
    group: "teaching",
    pages: [
      { href: "/children/assessments", label: "Assessments", match: ["/children/assessments", "/make", "/worksheets/CS", "/worksheets/taxonomy"] },
      // Upload papers (ADR 0184) is a page of Assessments, not a line of its own: the rail's lines are fixed by tests/u171-rail.spec.ts
      { label: "Upload papers", href: "/children/assessments/upload", match: ["/children/assessments/upload"], guide: false },
    ],
  },
  {
    key: "curriculum",
    label: "Curriculum",
    icon: "activity",
    group: "teaching",
    pages: [
      { href: "/setup/curriculum", label: "Curriculum", match: ["/setup/curriculum", "/setup/skills", "/setup/skill-sets", "/setup/activities", "/setup/objectives", "/skill-sets", "/worksheets", "/library", "/setup/question-bank"] },
    ],
  },
  {
    key: "fees",
    label: "Fees",
    icon: "money",
    group: "office",
    // Daycare and clubs, Receipts, Upload payments and Bank tally are Fees' own tabs (app/(app)/fees/layout.tsx), never lines of their own:
    // each place lives in one spot (Nimish, 10 Dec 2026). A person who holds only `care` or `receipts` still gets this line (`opens`).
    opens: ["care", "receipts"],
    pages: [{ label: "Fees", href: "/fees", match: ["/fees"], guide: false }],
  },
  {
    key: "families",
    label: "Families",
    icon: "parent",
    group: "office",
    pages: [{ label: "Families", href: "/setup/families", match: ["/setup/families"], guide: false }],
  },
  {
    key: "notices",
    label: "Notices",
    icon: "notices",
    group: "office",
    tabOf: "families", // a tab of Parents (ADR 0216)
    pages: [
      // one place to tell families something: Home page, email and WhatsApp (ADR 0243, merged into Notices by ADR 0257)
      { label: "Notices", href: "/notices", match: ["/notices", "/messages"], guide: false },
    ],
  },
  {
    key: "leave",
    label: "Leave",
    icon: "leave",
    group: "staff",
    pages: [{ label: "Leave", href: "/staff/leave", match: ["/staff/leave"], guide: false }],
  },
  {
    key: "money",
    label: "Claims",
    icon: "claims",
    group: "staff",
    pages: [{ href: "/money", label: "Claims", match: ["/money"] }],
  },
  {
    key: "stock",
    label: "Stock",
    icon: "stock",
    group: "staff",
    pages: [{ href: "/stock", label: "Stock", match: ["/stock"] }],
  },
  {
    key: "setup",
    label: "Setup",
    icon: "setup",
    pages: [
      { href: "/setup", label: "Setup", match: ["/setup", "/setup/staff", "/setup/classes", "/timetable/rules", "/setup/how-it-works"] },
      { href: "/setup/catalogue", label: "Catalogue", match: ["/setup/catalogue"] },
    ],
  },
];

const reach = (path: string, m: string) => (m === "/" ? (path === "/" ? 1 : -1) : path === m || path.startsWith(`${m}/`) || (m === "/worksheets/CS" && path.startsWith(m)) ? m.length : -1);

/** The section and page an address belongs to: the longest matching prefix, so /children/assessments is Assessments, not Children.
 *  The timetable is one line, whatever its view (Day, Week or Fortnight): Nimish, 16 Nov 2026. */
export function locate(address: string): { section: Section; page: MenuPage } | undefined {
  const [path] = address.split("#")[0].split("?");
  let best: { section: Section; page: MenuPage; at: number } | undefined;
  for (const section of SECTIONS)
    for (const page of section.pages) {
      const at = Math.max(-1, ...page.match.map((m) => reach(path, m)));
      if (at > (best?.at ?? -1)) best = { section, page, at };
    }
  return best;
}

/** The section a path belongs to when nothing says the walk began elsewhere; none for the pages outside the menu (help, feedback, password). */
export const sectionOf = (address: string): Section | undefined => locate(address)?.section;

/** What the menu reads of a person (ADR 0171, ADR 0174): `rights` = `public.my_rights()`, the lines their roles open; and what the page then needs of
 *  them, so no line is listed that its page would refuse: `teaches` = the coordinator, or a person with a class today (Today and Teaching lines);
 *  `office` = `public.my_reach('staff') = 'all'` (Office lines); `keepsStore` = the engine's `/stock/access` lists a campus for them (Stock).
 *  Read and never stored. */
export type Job = { rights?: readonly string[]; keepsStore?: boolean; teaches?: boolean; office?: boolean };

/** The sections a person holds, in order, each with its group: a section shows when the person holds its right (the section's key is the right's
 *  code, config `access.rights`). Setup is not here (the rail's foot, which needs the right `setup`). Unfolded: `railFor` and `mineFor` split it. */
export function sectionsFor({ rights = [], keepsStore = false, teaches = false, office = false }: Job = {}): (Section & { group: GroupKey })[] {
  return SECTIONS.filter((s): s is Section & { group: GroupKey } => {
    if (!s.group || ![s.key, ...(s.opens ?? [])].some((r) => rights.includes(r))) return false;
    if (s.group === "today" || s.group === "teaching") return teaches;
    if (s.group === "office") return office;
    return s.key !== "stock" || keepsStore;
  });
}

/** The name of the line that holds Families, Parent tickets and Notices as its tabs (ADR 0216). */
export const PARENTS = { label: "Parents", icon: "parent" as IconName };

/** One line of the rail: a section, with the sections that are its tabs folded in (`also`: their keys, which light this line). */
export type RailLine = Section & { group: GroupKey; also: readonly SectionKey[] };

/** The rail's lines a person sees, in order (ADR 0216: one line per place, never a tab of another page, never the person's own pages). A section
 *  that is a tab of another line (`tabOf`) is folded into it, its pages after the line's own; the line shows when the person holds any of them,
 *  opens the first page they hold, and sits in the group of that first page's section (an educator's Parents is their tickets, in Teaching). */
export function railFor(job: Job = {}): RailLine[] {
  const held = sectionsFor(job).filter((s) => s.group !== "staff");
  const lines: RailLine[] = [];
  for (const s of SECTIONS) {
    if (s.tabOf || !s.group || s.group === "staff") continue;
    const parts = held.filter((h) => h.key === s.key || h.tabOf === s.key).sort((a, b) => Number(b.key === s.key) - Number(a.key === s.key));
    if (!parts.length) continue;
    const folded = SECTIONS.some((t) => t.tabOf === s.key);
    lines.push({
      ...s,
      ...(folded ? PARENTS : {}),
      group: parts[0].group,
      also: parts.map((p) => p.key).filter((k) => k !== s.key),
      pages: parts.flatMap((p) => p.pages),
    });
  }
  return lines;
}

/** The person's own pages (ADR 0216): Leave, Claims and, for a keeper of a store, Stock. In the person's menu, never on the rail. */
export const mineFor = (job: Job = {}) => sectionsFor(job).filter((s) => s.group === "staff");

/** The cookie that keeps the left rail widened (components/frame/rail.tsx writes it, components/app-frame.tsx reads it). */
export const RAIL_COOKIE = "cs_rail";
