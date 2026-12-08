"use server";

import { requireStaff } from "@/lib/auth";
import { liveMeasures, type Measure } from "@/lib/workflows";

/** The engine map's live numbers for the footer's "How it works" dialog (ADR 0187): null when the database was slow. */
export async function mapCounts(): Promise<Record<string, Measure> | null> {
  await requireStaff();
  return liveMeasures();
}
