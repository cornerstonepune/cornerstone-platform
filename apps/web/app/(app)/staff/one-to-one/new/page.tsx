import { notFound, redirect } from "next/navigation";
import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { EmptyState } from "@/components/empty-state";
import { NotYours } from "@/components/not-yours";
import { requireStaff } from "@/lib/auth";
import { requireRight } from "@/lib/rights";
import { schoolToday } from "@/lib/school-clock";
import { mayHold, people, stillOpen } from "../data";
import { NewTalk } from "./talk";

// A new 1:1 with one member of staff (ADR 0277): opens with the actions still open from earlier 1:1s with them, then the talk itself.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function NewOneToOne({ searchParams }: { searchParams: Promise<{ with?: string }> }) {
  const me = await requireStaff();
  if (!(await requireRight("leave"))) return <NotYours what="1:1s" right />;
  const back = <Link href="/staff/one-to-one" className="text-[var(--link)] underline">‹ 1:1s</Link>;
  if (!(await mayHold()))
    return (
      <Screen stage="Staff · 1:1s" title="New 1:1" purpose="A coordinator, head or founder records a 1:1 with a member of staff." trail={back} next={null}>
        <EmptyState next={{ href: "/staff/one-to-one", label: "See your 1:1s" }}>Only a coordinator, head or founder holds a 1:1.</EmptyState>
      </Screen>
    );
  const { with: withStaff } = await searchParams;
  if (!withStaff) redirect("/staff/one-to-one"); // who it is with is picked from the people on 1:1s
  if (!UUID.test(withStaff)) notFound();
  const [list, open, today] = await Promise.all([people(), stillOpen(withStaff), schoolToday()]);
  const person = list.find((p) => p.staff_id === withStaff);
  if (!person) notFound();
  const name = person.name ?? "This person";
  return (
    <Screen
      stage="Staff · 1:1s"
      title={`New 1:1 · ${name}`}
      purpose={open.length ? "Start with what was agreed last time, then record or paste the talk. The summary and actions are written from its words for you to check and sign." : "Record or paste the talk. The summary and actions are written from its words for you to check and sign."}
      trail={back}
      next={null}
    >
      <NewTalk withStaff={withStaff} withName={name} heldName={me.name ?? ""} open={open} today={today} />
    </Screen>
  );
}
