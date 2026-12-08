import { NextResponse } from "next/server";
import { currentStaff } from "@/lib/auth";
import { liveMeasures } from "@/lib/workflows";

// The engine map's live numbers for the footer's "How it works" dialog (ADR 0187). A plain GET, not a server action: the browser runs
// one server action at a time, and these numbers can take seconds, so an action would hold the Report form behind them. Null when the
// database was slow. Signed out: refused.
export async function GET() {
  if (!(await currentStaff())) return NextResponse.json({ detail: "Sign in first." }, { status: 401 });
  return NextResponse.json({ counts: await liveMeasures() }, { headers: { "Cache-Control": "no-store" } });
}
