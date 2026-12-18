// A notice's attachment for the parent it is for (ADR 0257): the file a message carried, when that message also went on the Home page.
// Served only when the notice is one `pii.parent_notices` shows this parent (their grades, live now); else 404. The office's "see as
// parent" view reads it the same way.
import { sql } from "@/lib/db";
import { parentPage } from "@/lib/parent-session";
import { parentNotices } from "../../../data";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const me = await parentPage(); // the parent's own session, or the office's read-only view; else to sign-in
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  if (!(await parentNotices(me.id)).some((n) => n.id === id)) return new Response("Not found", { status: 404 });
  const [f] = await sql<{ file_name: string; file_mime: string; file_body: Buffer }[]>`
    select file_name, file_mime, file_body from parent_message where notice_id = ${id}::uuid and file_body is not null limit 1`;
  if (!f) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(f.file_body), {
    headers: {
      "content-type": f.file_mime,
      "content-disposition": `inline; filename="${f.file_name.replace(/[^\w.\- ]/g, "_")}"`,
      "cache-control": "private, no-store",
    },
  });
}
