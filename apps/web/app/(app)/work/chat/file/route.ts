// One file attached in a staff chat (ADR 0260), shown or saved (`?f=<file id>`, `&save=1`). Same gate as the chat (right `work`, the pilot
// switch included); the database's door `chat_file` answers only when the person may read that chat, so a file someone may not open is
// "not found", never a refusal that says it exists. Pictures show inline; everything else is a download, with the type the database kept.
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { requireRight } from "@/lib/rights";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHOWN = new Set(["image/jpeg", "image/png", "image/webp"]); // heic is not drawn by most browsers: it downloads

export async function GET(req: Request): Promise<Response> {
  await requireStaff();
  if (!(await requireRight("work"))) return new Response("Not found", { status: 404 });
  const url = new URL(req.url);
  const f = url.searchParams.get("f") ?? "";
  if (!UUID.test(f)) return new Response("Not found", { status: 404 });
  const [row] = await sql<{ name: string; mime: string; body: Buffer }[]>`select * from public.chat_file(${f}::uuid)`;
  if (!row) return new Response("Not found", { status: 404 });
  const name = row.name.replace(/["\\\r\n/]/g, "_");
  const inline = SHOWN.has(row.mime) && !url.searchParams.get("save");
  return new Response(new Uint8Array(row.body), {
    headers: {
      "content-type": row.mime,
      "content-disposition": `${inline ? "inline" : "attachment"}; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "sandbox; default-src 'none'; img-src 'self'",
    },
  });
}
