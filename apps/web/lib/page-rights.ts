// Which right opens an address (ADR 0196): the one map from a page or action of the console to the right of Roles and access that it needs.
// It is the menu's own map (lib/menu.ts `locate`: an address belongs to the line of its longest matching prefix, and a line's key is its right's
// code, config `access.rights`), so a switch turned off on Roles and access closes the line AND every page and action behind it, not only the
// line's first page. The few addresses the menu puts elsewhere, or that every member of staff opens, are named here. Pure, so a test reads it:
// tests/u196-every-page-checks-its-right.spec.ts fails a page or a server action that does not check the right this gives it.
import { locate, SECTIONS } from "./menu";

/** Open to every signed-in member of staff, whatever their roles: the Setup page (its cards follow the person's rights; u73 test 13), How it
 *  works, the Guide, Report a problem and the page a refusal lands on. */
export const OPEN_TO_STAFF: readonly string[] = ["/setup", "/setup/how-it-works", "/guide", "/feedback", "/refused"];

/** Addresses whose right is not their menu line's, longest prefix first wins as in `locate`. */
const OWN: readonly (readonly [string, string])[] = [
  ["/setup/roles", "roles"], // its own right, beside School setup
  ["/timetable/rules", "timetable"], // listed on Setup, read by every educator (u73 test 13); its save checks `timetable`
  ["/setup/catalogue", "stock"], // the catalogue of things bought: Stock's and Claims' list
  ["/educator/materials", "timetable"], // the materials of the week's lessons, reached from the Timetable
  ["/topic-actions", "curriculum"], // "taught / not yet" said of a topic, from My day or Curriculum
  ["/voice", "today"], // a voice note, recorded from My day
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
 *  Guide. ADR 0196: nobody signs in to "Not yours to open". */
export function homeFor(rights: readonly string[]): string {
  if (rights.includes("today")) return "/my-day";
  const line = SECTIONS.find((s) => s.group && rights.includes(s.key));
  return line?.pages[0].href ?? "/guide";
}
