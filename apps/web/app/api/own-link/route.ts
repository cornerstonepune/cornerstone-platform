import { createHash, timingSafeEqual } from "node:crypto";
import { sql, TENANT_SLUG } from "@/lib/db";
import { lastingLink } from "@/lib/page-link";
import { siteUrl } from "@/lib/site-url";

// The engine asks here for a parent's own link as it sends a notice (ADR 0300): the link is worked out from this site's secret, which
// the engine never holds. No person opens this door: it answers the engine's key alone, and only for an email an Owner approved that is
// still waiting to go, named by the send and never by the parent. With no send it gives a sample address that opens nobody's page.
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const answer = (body: object, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/** Whether the caller holds the engine's key; hashed first, so the compare is on equal lengths and tells nothing by its time. */
function fromEngine(request: Request): boolean {
  const key = process.env.ENGINE_KEY;
  const given = request.headers.get("x-engine-key");
  if (!key || !given) return false;
  const hash = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(hash(given), hash(key));
}

export async function POST(request: Request) {
  if (!fromEngine(request)) return answer({ detail: "Not yours to ask." }, 401);
  const site = siteUrl();
  if (!site) return answer({ detail: "This site has no address of its own set." }, 503);
  const { send } = ((await request.json().catch(() => null)) ?? {}) as { send?: unknown };
  if (send === null) return answer({ link: `${site}/parent/family-name-sample` });
  if (typeof send !== "string" || !UUID.test(send)) return answer({ detail: "Name the send." }, 400);
  const [row] = await sql<{ parent: string; family: string }[]>`
    select s.parent_id::text as parent, s.family_id::text as family from parent_message_send s join parent_message m on m.id = s.message_id
    where s.id = ${send}::uuid and s.tenant_id = (select id from tenant where slug = ${TENANT_SLUG})
      and s.channel = 'email' and s.state = 'queued' and m.state = 'sending' and position('{link}' in m.body) > 0`;
  if (!row) return answer({ detail: "No such send is waiting." }, 404);
  return answer({ link: await lastingLink(row.parent, "a notice", row.family) });
}
