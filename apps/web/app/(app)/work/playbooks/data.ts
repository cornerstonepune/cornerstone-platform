// Work › Playbooks (ADR 0260): what the pages need besides lib/work.ts: the roles a step can name, the library's documents, the keeper
// choices. Read through public tables and doors (app_web may read public tables); nothing here writes.
import { sql } from "@/lib/db";
import { staffNames } from "@/lib/work";
import type { LibraryDoc, Role, Staff } from "./editors";

export const rolesOfSchool = (): Promise<Role[]> =>
  sql<Role[]>`select code, label from role where tenant_id = public.my_tenant() order by ord`;

export const libraryDocs = (): Promise<LibraryDoc[]> =>
  sql<LibraryDoc[]>`select id::text, title, category from public.documents_list()`;

export const keeperChoices = (): Promise<Staff[]> => staffNames();

/** "Dec 2026" from an ISO day, as the drawing says it. */
export const monthOf = (day: string | null) => (day ? new Date(`${day.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" }).replace("Sept", "Sep") : "");
