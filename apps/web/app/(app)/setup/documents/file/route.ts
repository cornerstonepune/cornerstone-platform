// One file of a document (ADR 0235), opened in the browser or saved (`?v=<version id>`, `&save=1`). Every signed-in member of staff may
// ask; the database's door `document_file` answers only when the person may open that document (everyone, unless it names roles), so a
// file someone may not open is "not found", never a refusal that says it exists.
import { requireStaff } from "@/lib/auth";

import { sql } from "@/lib/db";

const UUID = /^[0-9a-f-]{36}$/;

export async function GET(req: Request): Promise<Response> {
  await requireStaff();
  const url = new URL(req.url);
  const v = url.searchParams.get("v") ?? "";
  if (!UUID.test(v)) return new Response("Not found", { status: 404 });
  const [f] = await sql<{ file_name: string; mime: string; body: Buffer }[]>`select * from public.document_file(${v}::uuid)`;
  if (!f) return new Response("Not found", { status: 404 });
  const name = f.file_name.replace(/["\\\r\n]/g, "");
  return new Response(new Uint8Array(f.body), {
    headers: {
      "content-type": f.mime,
      "content-disposition": `${url.searchParams.get("save") ? "attachment" : "inline"}; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
