// SO-class-desk, /children/parents (ADR 0150; design/wireframes/SO-class-desk.html, approved 7 Dec 2026): the WhatsApp tickets
// of the parents of the classes the signed-in educator teaches today, read and answered through the engine. Built only
// from the kit (docs/frontend/DESIGN.md §0): Screen, StatTiles, FilterBar + DataTable, DetailPanel (`?t=<id>`), StatusChip,
// ChatThread, Form, Button, Notice, EmptyState. What it shows: its ticket's body.
import type { ReactNode } from "react";
import { Screen } from "@/components/app-frame";
import { requireStaff } from "@/lib/auth";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export default async function ParentsTickets({ searchParams }: Props) {
  await requireStaff();
  const q = await searchParams;
  return (
    <Screen stage="Children" title="Parents' tickets" purpose="Parents' WhatsApp messages for the classes you teach today: answer, note for staff, or close." next={null}>
      {await desk(q)}
    </Screen>
  );
}

/** Everything under the title: the takeaway line, the counts that filter (`?show=`), the queue, and the open ticket
 *  (`?t=`) with its chat and its actions, or the refusal or empty state that replaces them. */
async function desk(q: Record<string, string | undefined>): Promise<ReactNode> {
  void q;
  throw new Error("not implemented");
}
