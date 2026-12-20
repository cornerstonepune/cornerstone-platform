// One file attached in a staff chat (ADR 0260), shown or saved (`?f=<file id>`, `&save=1`). Same gate as the chat (right `work`, the pilot
// switch included); the database's door `chat_file` answers only when the person may read that chat, so a file someone may not open is
// "not found", never a refusal that says it exists. Pictures show inline; everything else is a download, with the type the database kept.
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { requireRight } from "@/lib/rights";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHOWN = new Set(["image/jpeg", "image/png", "image/webp", "audio/webm", "audio/mp4", "audio/ogg", "audio/mpeg"]); // heic is not drawn by most browsers: it downloads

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
  const all = new Uint8Array(row.body);
  // a voice note is played from a range of bytes (Safari asks for one before it plays; seeking asks for more)
  const asked = row.mime.startsWith("audio/") ? /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "") : null;
  const range = asked && (asked[1] || asked[2]) ? asked : null;
  let from = 0;
  let to = all.length - 1;
  if (range) {
    from = range[1] ? Number(range[1]) : Math.max(0, all.length - Number(range[2]));
    to = range[1] && range[2] ? Math.min(Number(range[2]), all.length - 1) : all.length - 1;
    if (from > to || from >= all.length) return new Response(null, { status: 416, headers: { "content-range": `bytes */${all.length}` } });
  }
  const part = range ? all.slice(from, to + 1) : all;
  return new Response(part, {
    status: range ? 206 : 200,
    headers: {
      ...(row.mime.startsWith("audio/") ? { "accept-ranges": "bytes" } : {}),
      ...(range ? { "content-range": `bytes ${from}-${to}/${all.length}` } : {}),
      "content-type": row.mime,
      "content-disposition": `${inline ? "inline" : "attachment"}; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "sandbox; default-src 'none'; img-src 'self'",
    },
  });
}
