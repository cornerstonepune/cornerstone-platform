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
export type SectionKey = "today" | "register" | "tickets" | "timetable" | "children" | "assessments" | "curriculum" | "fees" | "care" | "receipts" | "families" | "notices" | "leave" | "money" | "stock" | "setup";
export type GroupKey = "today" | "teaching" | "office" | "staff";
/** The rail's groups, in order. The last reads "Me" for anyone but the coordinator (`groupLabel`). */
export const GROUPS: readonly { key: GroupKey; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "teaching", label: "Teaching" },
  { key: "office", label: "Office" },
  { key: "staff", label: "Staff" },
];
export const groupLabel = (key: GroupKey, coordinator: boolean) => (key === "staff" && !coordinator ? "Me" : (GROUPS.find((g) => g.key === key)?.label ?? key));
/** One menu line is one section holding its one page, in one group (ADR 0171). The other pages of a section are reached from inside it (Setup lists
 *  its own; the Timetable's views are its own buttons). Setup is not a line of a group: it is School setup in the rail's foot. */
export type Section = { key: SectionKey; label: string; icon: IconName; group?: GroupKey; coordinator?: boolean; pages: readonly MenuPage[] };

export const SECTIONS: readonly Section[] = [
  {
    key: "today",
    label: "My day",
    icon: "today",
    group: "today",
    pages: [{ href: "/my-day", label: "My day", match: ["/my-day", "/period", "/notes", "/staff"] }],
  },
  {
    key: "tickets",
    label: "Parent tickets",
    icon: "tickets",
    group: "today",
    pages: [{ label: "Parent tickets", href: "/children/parents", match: ["/children/parents"], guide: false }],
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
      { href: "/children/assessments", label: "Assessments", match: ["/children/assessments", "/make", "/worksheets/CS", "/setup/question-bank", "/library", "/worksheets/taxonomy"] },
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
      { href: "/setup/curriculum", label: "Curriculum", match: ["/setup/curriculum", "/setup/skills", "/setup/skill-sets", "/setup/activities", "/setup/objectives", "/skill-sets", "/worksheets"] },
      // the Curriculum Studio (ADR 0211) is a page of Curriculum, opened by its right: every educator and coordinator (Nimish, 2026-12-10)
      { label: "Studio", href: "/setup/curriculum/studio", match: ["/setup/curriculum/studio"], guide: false },
    ],
  },
  {
    key: "fees",
    label: "Fees",
    icon: "money",
    group: "office",
    // /fees/care is its own line (Daycare and clubs); payment upload and the bank tally are buttons on Fees
    pages: [{ label: "Fees", href: "/fees", match: ["/fees", "/fees/upload", "/fees/bank"], guide: false }],
  },
  {
    key: "care",
    label: "Daycare and clubs",
    icon: "service-daycare",
    group: "office",
    pages: [{ label: "Daycare and clubs", href: "/fees/care", match: ["/fees/care"], guide: false }],
  },
  {
    key: "receipts",
    label: "Receipts",
    icon: "receipts",
    group: "office",
    pages: [{ label: "Receipts", href: "/fees/receipts", match: ["/fees/receipts"], guide: false }],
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
    pages: [{ label: "Notices", href: "/notices", match: ["/notices"], guide: false }],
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

/** Setup's own page and its four, in the person's menu (CP-66). Written label first: they are not pages of the menu, so the Guide test
 *  (packages/engine/tests/test_guide.py, which reads `{ href, label`) does not ask for a guide page each. */
export const SETUP_LINKS: readonly { href: string; label: string }[] = [
  { label: "Setup", href: "/setup" },
  { label: "Staff", href: "/setup/staff" },
  { label: "Classes", href: "/setup/classes" },
  { label: "Timetable rules", href: "/timetable/rules" },
  { label: "Build the timetable", href: "/timetable/build" },
  { label: "How it works", href: "/setup/how-it-works" },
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

/** The lines of the rail a person sees, in order, each with its group: a line shows when the person holds its right (the section's key is the right's
 *  code, config `access.rights`). Setup is not here (the rail's foot, which needs the right `setup`). */
export function sectionsFor({ rights = [], keepsStore = false, teaches = false, office = false }: Job = {}): (Section & { group: GroupKey })[] {
  return SECTIONS.filter((s): s is Section & { group: GroupKey } => {
    if (!s.group || !rights.includes(s.key)) return false;
    if (s.group === "today" || s.group === "teaching") return teaches;
    if (s.group === "office") return office;
    return s.key !== "stock" || keepsStore;
  });
}

/** The cookie that keeps the left rail widened (components/frame/rail.tsx writes it, components/app-frame.tsx reads it). */
export const RAIL_COOKIE = "cs_rail";
