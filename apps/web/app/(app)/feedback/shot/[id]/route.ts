import { requireStaff } from "@/lib/auth";
import { shotOf } from "@/lib/feedback";
import { requireRight } from "@/lib/rights";

/** The screenshot sent with a note (ADR 0242): for School setup only, since it may show what the person's screen showed. The GitHub issue
 *  links here and never carries the picture. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  await requireStaff();
  if (!(await requireRight("setup"))) return new Response("Not yours to open.", { status: 403 });
  const shot = await shotOf((await params).id);
  if (!shot) return new Response("No screenshot.", { status: 404 });
  return new Response(new Uint8Array(shot.bytes), { headers: { "Content-Type": shot.type, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox" } });
}
