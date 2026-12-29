import { Screen } from "@/components/app-frame";
import { AnswersWaiting, ClassAbout, classViews } from "@/components/children/class-about";
import { ChildrenTable } from "@/components/children/children-table";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import Link from "@/components/link";
import { ViewToggle } from "@/components/kanban-board";
import type { Session } from "@/lib/auth";
import { childrenTable } from "@/lib/children-reads";
import { byRoll, inShow, quietWords, SHOWS, type Show } from "@/lib/children-view";
import { mayOpen } from "@/lib/rights";

/** A class's page as it opens (ADR 0320): its children, one line each, cut by a few tags with their counts. A name opens the child. */
export async function ClassList({ me, classId, section, name, campus, show: asked }: { me: Session; classId: string; section: string; /** the class as its card says it: "Grade 1" */ name: string; campus: string | null; show?: string }) {
  const [t, reports] = await Promise.all([childrenTable({ ...me, email: me.email }, { classId }), mayOpen("/growth/child/parent")]);
  const kids = [...t.rows].sort(byRoll);
  const here = `/children/${classId}`;
  const WORDS: Record<Show, string> = { help: "Needs help", quiet: quietWords(t.days), report: "Report to finish" };
  const n = (s: Show) => kids.filter((r) => inShow(r, s, t.today, t.days)).length;
  // a tag that would show nobody is not offered, but the one the address names stays, or its list could not be left
  const tags = SHOWS.map((s) => ({ value: s, label: WORDS[s], count: n(s) }));
  const show = tags.find((x) => x.value === asked)?.value;
  const rows = show ? kids.filter((r) => inShow(r, show, t.today, t.days)) : kids;
  // nor is one that holds everybody: it cuts nothing
  const offered = tags.filter((x) => (x.count && x.count < kids.length) || x.value === show);
  return (
    <Screen
      stage={[campus, `${kids.length} ${kids.length === 1 ? "child" : "children"}`].filter(Boolean).join(" · ")}
      title={name}
      purpose="Click a child to open their page. Tick children to make one paper for them."
      action={<ClassAbout classId={classId} section={section} toggle={<ViewToggle current="list" views={classViews(classId)} />} />}
      next={null}
    >
      {kids.length === 0 ? (
        <EmptyState>No child in this class yet.</EmptyState>
      ) : (
        <>
          <AnswersWaiting n={t.answers[classId] ?? 0} section={section} />
          {offered.length ? <FilterBar action={here} filters={[]} segments={{ name: "show", label: "Which children", all: { value: "", label: "All", count: kids.length }, options: offered, value: show ?? "" }} /> : null}
          {rows.length ? <ChildrenTable rows={rows} showClass={false} today={t.today} days={t.days} reports={reports} /> : <EmptyState>Nobody here now. <Link href={here}>Show every child</Link>.</EmptyState>}
        </>
      )}
    </Screen>
  );
}
