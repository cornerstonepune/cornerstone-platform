// The site's menu: a left rail grouped by job (ADR 0171, Nimish 8 Dec 2026; it replaced the top bar of CP-66). Each line is a section holding one page,
// and each line belongs to one group: Today, Teaching, Office, Staff (Me for anyone but the coordinator). Each existing route belongs to one line by
// its `match`, the longest matching prefix winning. Pure, so a test can read it. Nothing here names a subject (docs/ux-rules.md rule 6).
//
// A line is listed once its page is on main (ADR 0171, item 4; tests/u171-rail.spec.ts fails a line whose route has no page.tsx). Attendance
// (/attendance, which took the Register's place in Teaching, ADR 0190), Receipts (/fees/receipts) and Leave (/staff/leave) are added by the PR that
// adds their page (see `sectionsFor`).
//
// ADR 0293 (23 Dec 2026, Nimish: nobody should need training to find their way): everything about money is one line, Money, everything about the people
// who work here is one line, Staff, and the everyday things a person starts are one button at the top of every page, New (`NEW`).
//
// ADR 0321 (29 Dec 2026, Nimish): the menu follows how a school is thought of: Today, People, School day, Learning, Money. The daycare, clubs and bus of a
// day are a line of the school day; what is set a few times a year (staff, classes, rules) is School setup's (`SETUP`), staff included.
import type { IconName } from "./icons";

/** `guide: false`: the page has no page of the Guide yet (packages/engine/tests/test_guide.py reads the entries written
 *  `{ href, label, ...`). `coordinator`: only the coordinator's menu lists it. `needs`: the right (or every right of a list) this page of the line needs, where the line's pages do
 *  not share one (Money, Staff): the line lists, and opens, only the pages the person holds. `also`: more paths that light its tab. `tab: false`: a page of
 *  the line that is not one of its tabs. `within`: the pages inside the tab, drawn as a second row while one of them is open (ADR 0322): the first is the tab's own. */
export type MenuPage = { href: string; label: string; match: readonly string[]; guide?: false; coordinator?: boolean; needs?: string | readonly string[]; also?: readonly string[]; tab?: false; within?: readonly Within[] };
/** `name`: what search calls it, where its label needs the tab beside it to be understood. */
export type Within = { href: string; label: string; needs?: string; name?: string };
export type SectionKey = "today" | "work" | "chat" | "register" | "tickets" | "timetable" | "children" | "assessments" | "curriculum" | "fees" | "care" | "families" | "staff" | "notices" | "leave" | "money" | "stock" | "setup";
export type GroupKey = "today" | "teaching" | "office" | "staff";
/** The rail's groups, in order. The last reads "Me" for anyone but the coordinator (`groupLabel`). */
export const GROUPS: readonly { key: GroupKey; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "teaching", label: "Teaching" },
  { key: "office", label: "Office" },
  { key: "staff", label: "Staff" },
];
export const groupLabel = (key: GroupKey, coordinator: boolean) => (key === "staff" && !coordinator ? "Me" : (GROUPS.find((g) => g.key === key)?.label ?? key));
/** The rail's headings (ADR 0321, Nimish 29 Dec 2026): each line sits under the place a person looks for it, whatever right opens it. Messages is one line
 *  holding Parent questions, Notices and Staff chat as its tabs. The group (`GroupKey`) still says who sees a line; the place only says where it sits.
 *  The Staff group's lines (Leave, Claims, Stock) are not on the rail: they are the person's own, in the person's menu (`mineFor`). */
export type PlaceKey = "today" | "people" | "day" | "learning" | "money";
export const RAIL_GROUPS: readonly { key: PlaceKey; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "people", label: "People" },
  { key: "day", label: "School day" },
  { key: "learning", label: "Learning" },
  { key: "money", label: "Money" },
];
/** One menu line is one section holding its one page, in one group (ADR 0171). The other pages of a section are reached from inside it (Setup lists
 *  its own; the Timetable's views are its own buttons). Setup is not a line of a group: it is School setup in the rail's foot, and Staff is a part of it. */
/** `line`: the name of a line that holds more than its first section's page. `tabOf`: the section is a tab of another line (ADR 0216): it keeps its own key, right and pages, but the rail shows it inside that line. */
export type Section = { key: SectionKey; label: string; icon: IconName; group?: GroupKey; place?: PlaceKey; line?: { label: string; icon: IconName }; coordinator?: boolean; opens?: readonly string[]; tabOf?: SectionKey; pages: readonly MenuPage[] };

export const SECTIONS: readonly Section[] = [
  {
    key: "today",
    place: "today",
    label: "My day",
    icon: "today",
    group: "today",
    pages: [{ href: "/my-day", label: "My day", match: ["/my-day", "/period", "/notes", "/staff", "/work/ask"] }],
  },
  {
    key: "tickets",
    place: "today",
    // the head of Messages (ADR 0266): Parent questions, Staff chat and Notices are one line; their tab row is ADR 0265
    line: { label: "Messages", icon: "tickets" },
    label: "Parent questions",
    icon: "tickets",
    group: "today",
    pages: [
      { label: "Parent questions", href: "/children/parents", match: ["/children/parents"], guide: false },
      // the numbers behind the queue (ADR 0233): a second tab of Parents beside Tickets
      { label: "How we're doing", href: "/children/parents/dashboard", match: ["/children/parents/dashboard"], guide: false },
    ],
  },
  {
    key: "notices",
    tabOf: "tickets", // a tab of Messages (ADR 0266)
    label: "Notices",
    icon: "notices",
    group: "office",
    pages: [
      // one place to tell families something: Home page, email and WhatsApp (ADR 0243, merged into Notices by ADR 0257)
      { label: "Notices", href: "/notices", match: ["/notices", "/messages"], guide: false },
    ],
  },
  {
    // Staff chat (ADR 0260's chat, a tab of Messages by ADR 0266): opened by the right `work`, so it shows only while Work's pilot is open
    key: "chat",
    tabOf: "tickets", // a tab of Messages (ADR 0266)
    label: "Staff chat",
    icon: "chat",
    group: "today",
    opens: ["work"],
    pages: [{ label: "Staff chat", href: "/work/chat", match: ["/work/chat"], guide: false }],
  },
  {
    key: "children",
    place: "people",
    label: "Children",
    icon: "child",
    group: "teaching",
    pages: [{ label: "Children", href: "/children", match: ["/children", "/growth", "/across", "/new/note"], guide: false }],
  },
  {
    key: "families",
    place: "people",
    label: "Families",
    icon: "parent",
    group: "office",
    pages: [{ label: "Families", href: "/setup/families", match: ["/setup/families"], guide: false }],
  },
  {
    key: "register", // the right's code (config access.rights), kept so no one loses the line
    place: "day",
    label: "Attendance",
    icon: "register",
    group: "teaching",
    pages: [
      { label: "Attendance", href: "/attendance", match: ["/attendance", "/children/register"], guide: false },
      // who of the staff is away and who covers (ADR 0321): for whoever keeps the staff records; everyone else's own leave is in their menu
      { label: "Staff leave and cover", href: "/staff/leave", match: [], guide: false, needs: ["leave", "families"] },
    ],
  },
  {
    key: "timetable",
    place: "day",
    label: "Timetable",
    icon: "week",
    group: "teaching",
    pages: [{ label: "Timetable", href: "/timetable", match: ["/timetable"], guide: false }],
  },
  {
    // who stays after school, who is in which club, who rides which bus (ADR 0321): a part of the school day, run every day; what is owed for them is Money's
    key: "care",
    place: "day",
    label: "Daycare, clubs, bus",
    icon: "transport",
    group: "office",
    opens: ["fees"],
    pages: [
      { label: "Daycare and clubs", href: "/fees/care", match: ["/fees/care"], guide: false, needs: "care" },
      { label: "Transport", href: "/fees/transport", match: ["/fees/transport"], guide: false, needs: "fees" },
    ],
  },
  {
    // Work (ADR 0260): events and playbooks, named Events on the menu (ADR 0266); its chat is Staff chat under Messages; On me is My day's first tab. Its right `work` counts only while the pilot switch is open.
    key: "work",
    place: "day",
    label: "Events",
    icon: "checklist",
    group: "today",
    pages: [
      { label: "Events", href: "/work", match: ["/work"], guide: false },
      { label: "Playbooks", href: "/work/playbooks", match: ["/work/playbooks"], guide: false },
      { label: "Duties", href: "/work/duties", match: ["/work/duties"], guide: false },
    ],
  },
  {
    key: "curriculum",
    place: "learning",
    label: "Curriculum",
    icon: "activity",
    group: "teaching",
    pages: [
      { href: "/setup/curriculum", label: "Curriculum", match: ["/setup/curriculum", "/setup/skills", "/setup/skill-sets", "/setup/activities", "/setup/objectives", "/skill-sets", "/worksheets", "/library", "/setup/question-bank"] },
    ],
  },
  {
    key: "assessments",
    place: "learning",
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
    // Money (ADR 0322): what came in, what went out, what is left, the bank that proves it, and the papers for the government and the accountant. One row of
    // tabs, each opening its own second row (components/line-tabs.tsx), every page shown to whoever holds its right. It opens on Money in: fees are the everyday work.
    key: "fees",
    place: "money",
    label: "Fees",
    line: { label: "Money", icon: "money" },
    icon: "money",
    group: "office",
    // a person who holds only `receipts` or `finance` still gets this line, opening on the first page they hold
    opens: ["receipts", "finance"],
    pages: [
      {
        label: "Money in", href: "/fees", match: ["/fees", "/setup/finance/books"], guide: false, needs: "fees",
        within: [{ label: "Fees", href: "/fees" }, { label: "By grade", href: "/fees?view=grades", name: "Fees by grade" }, { label: "Fee register", href: "/setup/finance/books", needs: "finance" }],
      },
      {
        // the claims waiting for a founder's yes, and paying them, are here; a person's own claims stay in their menu (`money`)
        label: "Money out", href: "/setup/finance/out", match: ["/setup/finance/out", "/setup/finance/pay", "/setup/finance/bills", "/money/approve", "/money/pay"], guide: false, needs: "finance",
        within: [
          { label: "What it went on", href: "/setup/finance/out" },
          { label: "Salaries and pay", href: "/setup/finance/pay" },
          { label: "Bills and rent", href: "/setup/finance/bills" },
          { label: "Claims to approve", href: "/money/approve" },
          { label: "Claims to pay", href: "/money/pay" },
        ],
      },
      {
        label: "Profit and loss", href: "/setup/finance/profit", match: ["/setup/finance/profit"], guide: false, needs: "finance",
        within: [
          { label: "Over time", href: "/setup/finance/profit" },
          { label: "By business", href: "/setup/finance/profit?view=business", name: "Profit by business" },
          { label: "Balance sheet", href: "/setup/finance/profit?view=sheet" },
        ],
      },
      { label: "Bank", href: "/fees/bank", match: ["/fees/bank"], guide: false, needs: "fees" },
      {
        label: "Reports", href: "/setup/finance/gst", match: ["/setup/finance/gst", "/setup/finance/tally"], guide: false, needs: "finance",
        within: [{ label: "GST invoices", href: "/setup/finance/gst" }, { label: "Tally files", href: "/setup/finance/tally" }],
      },
      // receipts are opened from their family's fees; the page is a tab for nobody, and the way in for a person who holds only them
      { label: "Receipts", href: "/fees/receipts", match: ["/fees/receipts"], guide: false, needs: "receipts", tab: false },
    ],
  },
  {
    // Staff: the people who work here, a part of School setup (ADR 0321), never a line of the rail. A person's own 1:1s are in their menu.
    key: "staff",
    tabOf: "setup",
    label: "Staff",
    icon: "educator",
    group: "office",
    opens: ["families"], // whoever keeps the school's records of people (ADR 0194)
    pages: [
      { label: "People", href: "/setup/staff", match: ["/setup/staff"], guide: false, needs: "families" },
      { label: "1:1s", href: "/staff/one-to-one", match: ["/staff/one-to-one"], guide: false, needs: "leave" },
      { label: "Roles and access", href: "/setup/roles", match: ["/setup/roles"], guide: false, needs: "roles" },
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
      { href: "/setup", label: "Setup", match: ["/setup", "/setup/classes", "/setup/finance", "/timetable/rules", "/setup/how-it-works"] },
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

/** One line of the rail: a section, with the sections that are its tabs folded in (`also`: their keys, which light this line). */
export type RailLine = Section & { group: GroupKey; place: PlaceKey; also: readonly SectionKey[] };

const heldPages = (pages: readonly MenuPage[], rights: readonly string[]) => pages.filter((p) => [p.needs ?? []].flat().every((r) => rights.includes(r)));

/** The tabs of a line whose pages have rights of their own (Money; Daycare, clubs, bus; School setup's Staff), as the person holds them (components/line-tabs.tsx). */
export const tabsOf = (key: SectionKey, rights: readonly string[]): MenuPage[] =>
  heldPages(SECTIONS.find((s) => s.key === key)?.pages ?? [], rights).filter((p) => p.tab !== false);

/** New (ADR 0293): the everyday things a person starts, one button at the top of every page, two clicks from anywhere. Each opens the one place that does
 *  it, with its form open; nothing here is a second way of doing it. Listed by the right it needs, the most used first. */
export type NewThing = { key: string; label: string; icon: IconName; href: string; needs: readonly string[] };
export const NEW: readonly NewThing[] = [
  { key: "note", label: "Note about a child", icon: "note", href: "/new/note", needs: ["children"] },
  { key: "job", label: "Job for someone", icon: "checklist", href: "/my-day?show=onme&new=job", needs: ["today", "work"] },
  { key: "chat", label: "Message to staff", icon: "chat", href: "/work/chat?new=chat", needs: ["work"] },
  { key: "notice", label: "Notice to parents", icon: "notices", href: "/notices", needs: ["notices"] },
  { key: "payment", label: "Payment from a parent", icon: "money", href: "/fees?drawer=new", needs: ["fees"] },
  { key: "assessment", label: "Assessment", icon: "assessment", href: "/children/assessments?new=assessment", needs: ["assessments"] },
  { key: "sheets", label: "Answer sheets to upload", icon: "upload", href: "/children/assessments/upload", needs: ["assessments"] },
  { key: "event", label: "Event", icon: "event", href: "/work?new=event", needs: ["events"] },
  { key: "claim", label: "Expense claim", icon: "claims", href: "/money/new", needs: ["money"] },
  { key: "leave", label: "Leave", icon: "leave", href: "/staff/leave", needs: ["leave"] },
];
/** What the person may start: every right a thing needs held, and its page one they reach (`sectionsFor`: a payment is the office's). */
export function newFor(job: Job = {}): NewThing[] {
  const reach = new Set(sectionsFor(job).flatMap((s) => heldPages(s.pages, job.rights ?? []).map((p) => p.href)));
  return NEW.filter((n) => n.needs.every((r) => (job.rights ?? []).includes(r)) && reach.has(locate(n.href)?.page.href ?? ""));
}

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
    const all = parts.flatMap((p) => p.pages);
    const pages = heldPages(all, job.rights ?? []);
    if (!pages.length) continue;
    // a person who holds one page of a line that says more than it (the office's daycare desk, of Money) reads that page's own name
    const one = pages.length < all.length && pages.length === 1;
    lines.push({
      ...s,
      ...(one ? { label: pages[0].label } : s.line),
      group: parts[0].group,
      place: s.place ?? "today",
      // the sections whose pages light this line: its folded ones, and a person's own page that is also one of its tabs (Leave, of Attendance)
      also: [...new Set([...parts.map((p) => p.key), ...pages.flatMap((p) => locate(p.href)?.section.key ?? [])])].filter((k) => k !== s.key),
      pages,
    });
  }
  return lines;
}

/** The phone's tab bar shows four lines and More (components/frame/rail.tsx): these lead it, in this order, for whoever holds them (ADR 0266: an
 *  educator's bar is My day, Children, Assessments, Parent questions); every other line follows in the rail's order, under More. */
export const BAR_FIRST: readonly SectionKey[] = ["today", "children", "assessments", "tickets"];
export const barOrder = <T extends { key: SectionKey }>(lines: readonly T[]): T[] => {
  const rank = (k: SectionKey) => (BAR_FIRST.includes(k) ? BAR_FIRST.indexOf(k) : BAR_FIRST.length);
  return [...lines].map((l, i) => [l, i] as const).sort((a, b) => rank(a[0].key) - rank(b[0].key) || a[1] - b[1]).map(([l]) => l);
};

/** The person's own pages (ADR 0216): Leave, Claims and, for a keeper of a store, Stock. In the person's menu, never on the rail. */
export const mineFor = (job: Job = {}) => sectionsFor(job).filter((s) => s.group === "staff");

/** School setup (ADR 0321): what is set a few times a year, in the rail's foot, for whoever holds the school's records, its roles or its set-up. The pages of its
 *  parts are the ones its own page lists (app/(app)/setup/page.tsx); an address under it lights it when no line of the rail does. */
export const holdsSetup = (rights: readonly string[]) => ["setup", "families", "roles"].some((r) => rights.includes(r));
export const inSetup = (address: string) => ["setup", "staff"].includes(sectionOf(address)?.key ?? "") && !address.startsWith("/setup/documents");

/** The cookie that keeps the left rail folded or widened (components/frame/rail.tsx writes it, components/app-frame.tsx reads it). Its name is new with
 *  ADR 0321: a choice made on the strip of icons does not fold the open menu that replaced it. */
export const RAIL_COOKIE = "cs_menu";
