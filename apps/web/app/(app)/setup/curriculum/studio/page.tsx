import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import Link from "@/components/link";
import { SubjectTag } from "@/components/subject-tag";
import { Button } from "@/components/ui/button";
import { requireStaff } from "@/lib/auth";
import { grades } from "@/lib/queries";
import { needRight } from "@/lib/rights";
import { builds, madeBy, names, whereIs, type Build } from "@/lib/studio";
import { subjectLook, subjectLooks } from "@/lib/subject-looks";
import type { Column } from "@/lib/ux-rules";

// Curriculum › Studio (#1391, ADR 0211, drawing s1): one row per subject and grade being built, where its chain is and who it waits on.
// The builds and their counts are the engine's (`GET /studio/builds`, which checks the `studio` right again); this page only names them.
const HERE = "/setup/curriculum/studio";
const n = (v: number | null) => (v == null ? "–" : v.toLocaleString("en-IN"));

export default async function StudioPage() {
  await needRight("studio");
  const me = await requireStaff();
  const [list, said, looks, grade] = await Promise.all([builds(me.email), names(), subjectLooks(), grades()]);
  const rows = list.map((b) => ({ ...b, where: whereIs(b.steps) }));
  type Row = (typeof rows)[number];
  const columns: Column<Row>[] = [
    { key: "subject", label: "Subject", width: "10rem", value: (b) => said.subject.get(b.subject) ?? b.subject, cell: (b) => <SubjectTag look={subjectLook(looks, b.subject)} words={said.subject.get(b.subject) ?? b.subject} /> },
    { key: "grade", label: "Grade", width: "6rem", value: (b) => grade.name(b.grade) },
    { key: "source", label: "Source", value: (b: Build) => said.source.get(b.source_ref) ?? b.source_ref },
    { key: "now", label: "Now at", width: "11rem", value: (b) => b.where.now?.name ?? "Done", cell: (b) => <span data-now>{b.where.now?.name ?? "Done"}</span> },
    { key: "waiting", label: "Waiting on", width: "9rem", value: (b) => b.where.waiting ?? "–", cell: (b) => <span data-waiting>{b.where.waiting ?? "–"}</span> },
    { key: "objectives", label: "Objectives", num: true, keep: true, width: "6rem", value: (b) => madeBy(b, "objectives"), cell: (b) => <span data-objectives>{n(madeBy(b, "objectives"))}</span> },
    { key: "lessons", label: "Lessons", num: true, keep: true, width: "6rem", value: (b) => madeBy(b, "lessons"), cell: (b) => <span data-lessons>{n(madeBy(b, "lessons"))}</span> },
  ];
  return (
    <Screen stage="Curriculum" title="Curriculum Studio" purpose="Build a subject's curriculum from a source to lessons and questions. Each row is one subject and grade.">
      {rows.length ? (
        <DataTable
          label="Curricula being built"
          columns={columns}
          rows={rows}
          rowKey={(b) => b.id}
          limit={rows.length}
          more={{ page: 1, href: () => HERE }}
          extras={{ attrs: (b) => ({ "data-build": b.id }) }}
          actionsWidth="6rem"
          actions={(b) => (
            <Button asChild variant="outline" size="sm">
              <Link href={`${HERE}/${b.id}`}>Open</Link>
            </Button>
          )}
        />
      ) : (
        <EmptyState>
          No curriculum is being built yet. Each one is a subject and grade taken from a source, such as a framework in the school&apos;s library, through
          objectives, units, lessons and questions, with your signature at two gates. Starting one from this page comes next; until then the school&apos;s
          developer starts it.
        </EmptyState>
      )}
    </Screen>
  );
}
