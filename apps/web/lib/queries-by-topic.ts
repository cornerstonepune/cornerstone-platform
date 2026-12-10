// The Assessments page groups its one table by grade, then topic (ADR 0213, batch B2; Nimish 10 Dec 2026: "grade > topic > paper").
// The topics are named and ordered here, in the curriculum's own order.
import { sql } from "./db";

/** What waits on the educator herself: an approval, answers to check, papers to sign off. */
export const NEEDS_YOU: ReadonlySet<string> = new Set(["approve", "check", "signoff"]);

/** The topics' names and their place in the curriculum, to say a code in the school's words and to order a page's topics. */
export const topicNamesOf = () => sql<{ code: string; name: string; ord: number }[]>`select code, name, ord from topic order by ord`;
