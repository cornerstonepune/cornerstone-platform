// What the signed-in person's roles let them open (ADR 0174): `public.my_rights()`, the union of every role they hold today. The menu and each
// page of it read this; the vocabulary of rights (code, label, menu group, sensitive) is the config row `access.rights`, never a list here.
import { redirect } from "next/navigation";
import { cache } from "react";
import { currentStaff } from "./auth";
import { sql, TENANT_SLUG } from "./db";
import { rightOf } from "./page-rights";

export type RightRow = { code: string; label: string; group: string; sensitive: boolean };

/** Every right a role can be given, in the order the page lists them. */
export const rightsVocabulary = cache(async (): Promise<RightRow[]> => {
  const [row] = await sql<{ value: RightRow[] }[]>`select value from config where key = 'access.rights' and tenant_id = (select id from tenant where slug = ${TENANT_SLUG})`;
  return row?.value ?? [];
});

/** The person's rights, asked once per request. Dev bypass (no database identity) holds every right. */
/** The rights of Work (ADR 0260), held only while the pilot switch opens Work to the person. */
const WORK_RIGHTS: readonly string[] = ["work", "events", "playbooks"];

export const myRights = cache(async (): Promise<string[]> => {
  if ((await currentStaff())?.devBypass) return (await rightsVocabulary()).map((r) => r.code);
  // Work's rights count only while Work is open to the person (ADR 0260: the pilot switch, config `work.on`), so the menu line, the pages and
  // their actions all close together. One round trip.
  const [row] = await sql<{ rights: string[]; work: boolean }[]>`select public.my_rights() as rights, public.work_open() as work`;
  const all = row?.rights ?? [];
  return row?.work ? all : all.filter((r) => !WORK_RIGHTS.includes(r));
});

/** Whether the person holds `code`: the one check at the top of each page of the menu. */
export async function requireRight(code: string): Promise<boolean> {
  return (await myRights()).includes(code);
}

/** Whether the person's rights open an address: a link to a page that would refuse them is not drawn. */
export async function mayOpen(href: string): Promise<boolean> {
  const right = rightOf(href);
  return right === null || (right !== undefined && (await myRights()).includes(right));
}

/** The check at the top of a server action of a gated section: hiding the button or the page is not the check. Refuses (throws) without the right. */
export async function mustHold(code: string): Promise<void> {
  if (!(await requireRight(code))) throw new Error("Not yours to do.");
}

/** The check at the top of a page (ADR 0198): the right its address needs (lib/page-rights.ts `rightOf`), or the page "Not yours to open"
 *  with nothing of it rendered. For a page that shows its own refusal in place, `requireRight` does the same. */
export async function needRight(code: string): Promise<void> {
  if (!(await requireRight(code))) redirect(`/refused?right=${encodeURIComponent(code)}`);
}

/** Whether the assistant (ADR 0264) is open to the person: Work is open to them and the pilot switch `work.ask` names one of their roles
 *  (`public.ask_open()`, the database's one rule). Asked once per request. */
export const askOpen = cache(async (): Promise<boolean> => {
  if ((await currentStaff())?.devBypass) return true;
  const [row] = await sql<{ open: boolean }[]>`select public.ask_open() as open`;
  return row?.open === true;
});

/** The check after `mustHold("work")` at the top of the assistant's server actions: the pilot switch. Refuses (throws) when it is closed to the person. */
export async function mustAsk(): Promise<void> {
  if (!(await askOpen())) throw new Error("Not yours to do.");
}
