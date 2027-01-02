// Which right opens an address (ADR 0198): the one map from a page or action of the console to the right of Roles and access that it needs.
// It is the menu's own map (lib/menu.ts `locate`: an address belongs to the line of its longest matching prefix, and a line's key is its right's
// code, config `access.rights`), so a switch turned off on Roles and access closes the line AND every page and action behind it, not only the
// line's first page. The few addresses the menu puts elsewhere, or that every member of staff opens, are named here. Pure, so a test reads it:
// tests/u198-every-page-checks-its-right.spec.ts fails a page or a server action that does not check the right this gives it.
import { locate, SECTIONS } from "./menu";

/** Open to every signed-in member of staff, whatever their roles: the Setup page (its cards follow the person's rights; u73 test 13), How it
 *  works, the Guide, Report a problem, the page a refusal lands on, and the Catalogue (the list of things bought that Claims and Stock both
 *  pick from; who may change an item's category is the engine's `materials.category_role`). */
export const OPEN_TO_STAFF: readonly string[] = ["/setup", "/setup/how-it-works", "/guide", "/feedback", "/refused", "/setup/catalogue",
  // leaving "See as parent" only takes the person's own view cookie away
  "/setup/families/stop-viewing",
  // the school's documents (ADR 0235): every member of staff opens the ones they may; adding and changing them checks `documents`
  "/setup/documents", "/setup/documents/file"];

/** Addresses whose right is not their menu line's, longest prefix first wins as in `locate`. */
const OWN: readonly (readonly [string, string])[] = [
  ["/setup/roles", "roles"], // its own right, beside School setup
  ["/setup/finance", "finance"], // the founders' finance setup (ADR 0281); the database's doors also refuse anyone who is not an owner
  ["/setup/health", "roles"], // live health (17 Dec 2026): uptime, speed and the database's costliest work, for the owners
  ["/feedback/shot", "setup"], // a screenshot sent with a note may show anything on a screen (ADR 0242): School setup opens it
  ["/timetable/rules", "timetable"], // listed on Setup, read by every educator (u73 test 13); its save checks `timetable`
  // the school's records of people (ADR 0194: the console is the one list of children, families and staff): whoever keeps Families keeps the
  // staff list and the classes too, as the whole-school staff reach let them before. Moving a child stays School setup's (`mayUse`).
  ["/setup/staff", "families"],
  ["/setup/classes", "families"],
  ["/educator/materials", "timetable"], // the materials of the week's lessons, reached from the Timetable
  // the question bank sits under Curriculum in the menu (ADR 0249) but is still opened by whoever makes assessments: educators pick from it
  ["/library", "assessments"],
  ["/setup/question-bank", "assessments"],
  ["/topic-actions", "curriculum"], // "taught / not yet" said of a topic, from My day or Curriculum
  ["/voice", "today"], // a voice note, recorded from My day
  // Fees' own tabs with rights of their own (10 Dec 2026: they are tabs of the Fees line, no longer lines of the menu)
  ["/fees/care", "care"],
  ["/fees/transport", "fees"], // the bus (ADR 0272): who rides it and its fee are the fee desk's
  ["/setup/care", "care"], // the prices of daycare and the bus (ADR 0338), kept by whoever keeps daycare; the routes also by whoever keeps fees
  ["/fees/receipts", "receipts"],
  // approving and paying claims are the Money line's Claims (ADR 0293), opened as every claims page is; who may approve or pay is the engine's rule
  ["/money/approve", "money"],
  ["/money/pay", "money"],
  // a person's 1:1s (ADR 0277): every member of staff opens their own (Leave's right, which every role holds); the database's doors decide
  // whose 1:1s they see and who holds one
  ["/staff/one-to-one", "leave"],
  ["/work/ask", "work"], // the assistant stands with My day, where its box is (page check 82); who may open it has not changed
  ["/work/chat", "work"], // Staff chat, a tab of Messages on the menu (ADR 0266), still opened by Work's right
];

const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

/** The right an address needs: a code of config `access.rights`; null when every member of staff opens it; undefined when nothing says (a page
 *  that the guard test refuses until it is mapped). */
export function rightOf(address: string): string | null | undefined {
  const [path] = address.split("#")[0].split("?");
  if (OPEN_TO_STAFF.includes(path)) return null;
  const own = OWN.filter(([p]) => under(path, p)).sort((a, b) => b[0].length - a[0].length)[0];
  if (own) return own[1];
  return locate(path)?.section.key;
}

/** Where a person lands (sign-in, `/`): My day when they hold it, else the first line of the rail they hold (the Office lands on Attendance), else the
 *  Guide. ADR 0198: nobody signs in to "Not yours to open". */
export function homeFor(rights: readonly string[]): string {
  if (rights.includes("today")) return "/my-day";
  // Attendance before the rest (the office's first job of the day), then the rail's order (ADR 0266 put Children before Attendance on the rail)
  const line = SECTIONS.find((s) => s.key === "register" && rights.includes(s.key)) ?? SECTIONS.find((s) => s.group && rights.includes(s.key));
  return line?.pages[0].href ?? "/guide";
}
