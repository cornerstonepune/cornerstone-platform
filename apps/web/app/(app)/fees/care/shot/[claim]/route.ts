import { requireStaff } from "@/lib/auth";
import { EngineDown, engineSend } from "@/lib/engine";
import { namesMayShow } from "@/lib/queries-coordinator";
import { requireRight } from "@/lib/rights";
import { claim } from "../../data";

/** The screenshot a parent sent with a payment (ADR 0280): staff holding `care`, for a claim of this school only. */
export async function GET(_: Request, { params }: { params: Promise<{ claim: string }> }): Promise<Response> {
  await requireStaff();
  if (!(await requireRight("care")) || !(await namesMayShow())) return new Response("Not yours to open.", { status: 403 });
  const found = await claim((await params).claim);
  if (!found) return new Response("No screenshot.", { status: 404 });
  try {
    const res = await engineSend("/fees/claims/screenshot/get", { claim_id: found.id });
    if (!res.ok) return new Response("This payment came without a screenshot. Check it against the bank by its reference.", { status: 404 });
    return new Response(res.body, { headers: { "Content-Type": res.headers.get("content-type") ?? "application/octet-stream", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox" } });
  } catch (e) {
    if (e instanceof EngineDown) return new Response("The screenshot could not be opened. Try again in a minute.", { status: 503 });
    throw e;
  }
}
