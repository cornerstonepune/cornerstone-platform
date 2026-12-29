import { Screen } from "@/components/app-frame";
import { EmptyState } from "@/components/empty-state";
import { NotYours } from "@/components/not-yours";
import { requireStaff } from "@/lib/auth";
import { classOf } from "@/lib/children-picture";
import { observationAreas } from "@/lib/observations";
import { requireRight } from "@/lib/rights";
import { schoolToday } from "@/lib/school-clock";
import { kidsForNotes } from "@/lib/today-educator";
import { NewNote } from "./new-note";

// New, Note about a child (ADR 0293): what you just saw a child do, written from anywhere: every child the person may write about, by class. The note
// is kept on the child's own page, under Notes.
export default async function NewNotePage({ searchParams }: { searchParams: Promise<{ class?: string }> }) {
  const me = await requireStaff();
  if (!(await requireRight("children"))) return <NotYours what="Notes about children" right />;
  const { class: classId } = await searchParams;
  const [all, areas, today, cls] = await Promise.all([kidsForNotes(me), observationAreas(), schoolToday(), classId ? classOf({ ...me, email: me.email }, classId) : null]);
  // come from a class's page: that class's children alone
  const kids = cls ? all.filter((k) => k.klass === cls.section) : all;
  return (
    <Screen stage="" title="Note about a child" purpose="What you saw a child do. It is kept on the child's page, under Notes." next={null}>
      {kids.length && areas.length ? <NewNote kids={kids} areas={areas} today={today} /> : <EmptyState>{kids.length ? "The note form could not be opened just now. Try again in a minute." : "No child is in a class of yours yet."}</EmptyState>}
    </Screen>
  );
}
