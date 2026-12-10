import Link from "@/components/link";
import { DataTable } from "@/components/data-table";
import type { Opened } from "@/components/detail-panel";
import { EmptyState } from "@/components/empty-state";
import { Part, RubricRows } from "@/components/lesson-panel";
import { StatusChip } from "@/components/status-chip";
import { SubjectDot } from "@/components/subject-tag";
import type { Session } from "@/lib/auth";
import { lessonView, type LessonView } from "@/lib/lesson-view";
import { subjectLook, type Looks } from "@/lib/subject-looks";
import type { MyLesson } from "@/lib/today-data";
import { classWords } from "@/lib/voice-types";
import { todayAt as dayAt } from "./waiting-work";
import { subjectLabels } from "@/lib/timetable-grid";

// My day, part one (CP-69; ADR 0213): the day's lessons as one grid in period order, each subject in its colour. A lesson's name opens what to
// prepare on the right: what it is for, the activity's steps, the materials to get ready and, where the activity has one, the rubric. A part
// is drawn only where the data has it, and never as a placeholder. "Open lesson" is the lesson's own page, where it is recorded.
const has = (s: string | null | undefined) => !!s && s.trim() !== "";

/** The parts of the lesson's preparation that have words, each as it is read on the lesson's own panel (components/lesson-panel.tsx). */
function Prep({ v, id }: { v: LessonView; id: string }) {
  const objective = v.objective?.text || v.full?.outcome;
  const steps = v.steps?.items.length || has(v.steps?.text) || has(v.full?.steps);
  const materials = v.page?.materials.items.length || has(v.page?.materials.text) || has(v.full?.materials_text);
  const levels = v.full?.levels ?? [];
  const rubric = levels.some(Boolean);
  if (!has(objective) && !steps && !materials && !rubric) return <p data-lesson-prep data-for={id}>Nothing is written for this lesson&apos;s preparation.</p>;
  return (
    <div className="grid gap-[var(--space-3)]" data-lesson-prep data-for={id}>
      {has(objective) ? (
        <div data-prep="objective">
          <Part title="What it is for" machine={v.objective?.source === "drafted"}>
            <p data-part="outcome">{objective}</p>
          </Part>
        </div>
      ) : null}
      {steps ? (
        <div data-prep="steps">
          <Part title="The steps" machine={v.steps?.source === "drafted"}>
            {v.steps?.items.length ? (
              <ol className="list-decimal pl-[var(--space-4)]" data-part="steps">
                {v.steps.items.map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ol>
            ) : (
              <p className="whitespace-pre-line">{v.steps?.text || v.full?.steps}</p>
            )}
          </Part>
        </div>
      ) : null}
      {materials ? (
        <div data-prep="materials">
          <Part title="Get ready">
            {v.page?.materials.items.length ? (
              <ul className="list-disc pl-[var(--space-4)]" data-part="materials">
                {v.page.materials.items.map((m) => (
                  <li key={m.name}>
                    {m.name}
                    {m.quantity ? ` · ${m.quantity}${m.unit ? ` ${m.unit}` : ""}` : ""}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="whitespace-pre-line">{v.page?.materials.text || v.full?.materials_text}</p>
            )}
          </Part>
        </div>
      ) : null}
      {rubric ? (
        <div data-prep="rubric">
          <Part title="The rubric">
            <RubricRows levels={levels} hideEmpty />
          </Part>
        </div>
      ) : null}
    </div>
  );
}

/** The lesson chosen (`open`, a session id), opened on the right: what to prepare, and its own page a click on. */
export async function lessonPanel(me: Session, lessons: readonly MyLesson[], open: string | null, closeHref: string): Promise<Opened | null> {
  const l = open ? lessons.find((x) => x.session_id === open) : undefined;
  if (!l) return null;
  const view = await lessonView(me, l.session_id);
  return {
    key: `lesson:${l.session_id}`,
    kind: "activity",
    title: l.activity?.name ?? l.name,
    line: `${l.starts_at}${l.ends_at ? `–${l.ends_at}` : ""} · ${classWords({ grade: l.class.grade, section: l.class.section })}`,
    closeHref,
    full: `/period/${l.session_id}`,
    tabs: [{ key: "prepare", label: "Prepare", body: view ? <Prep v={view} id={l.session_id} /> : <p>This lesson could not be read just now.</p> }],
  };
}

const STATE = { done: { state: "done", words: "Taught" }, not_done: { state: "late", words: "Not taught" }, moved: { state: "moved", words: "Moved" } } as const;

/** The grid. `q`: the address's own words, kept in every link. */
export async function MyLessons({ lessons, scope, open, q, looks, gradeName }: { lessons: readonly MyLesson[]; scope: "mine" | "school"; open: string | null; q: Record<string, string | undefined>; looks: Looks; gradeName: (g: string) => string }) {
  if (!lessons.length) return <EmptyState next={{ href: "/timetable", label: "Open the timetable" }}>No lesson is planned for this day.</EmptyState>;
  const labels = await subjectLabels();
  const mixed = scope === "school" || new Set(lessons.map((l) => l.class.id)).size > 1;
  const klass = (l: MyLesson) => classWords({ grade: l.class.grade, section: l.class.section, gradeName: gradeName(l.class.grade) });
  const subject = (l: MyLesson) => (l.subject && labels.get(l.subject)) || l.name;
  return (
    <div data-my-lessons>
      <DataTable
        label="Lessons"
        rows={lessons}
        rowKey={(l) => l.session_id}
        more={{ page: 1, href: () => dayAt(q) }}
        limit={lessons.length}
        wide
        selected={(l) => l.session_id === open}
        extras={{ attrs: (l) => ({ "data-lesson": l.session_id, "data-subject": subjectLook(looks, l.subject) }) }}
        columns={[
          { key: "time", label: "Time", width: "8.5rem", value: (l) => `${l.starts_at}${l.ends_at ? `–${l.ends_at}` : ""}`, cell: (l) => <span className="tabular-nums">{`${l.starts_at}${l.ends_at ? `–${l.ends_at}` : ""}`}</span> },
          ...(mixed ? [{ key: "class", label: "Class", width: "10rem", value: klass }] : []),
          { key: "subject", label: "Subject", width: "13rem", value: subject, cell: (l: MyLesson) => <SubjectDot look={subjectLook(looks, l.subject)} words={subject(l)} /> },
          {
            key: "lesson",
            label: "Lesson",
            value: (l) => l.activity?.name ?? l.name,
            cell: (l) => (
              <Link href={dayAt(q, { open: l.session_id === open ? undefined : `lesson:${l.session_id}` })} scroll={false} data-lesson-open="" aria-expanded={l.session_id === open} aria-controls={l.session_id === open ? "detail-panel" : undefined}>
                {l.activity?.name ?? l.name}
              </Link>
            ),
          },
          { key: "state", label: "Taught", width: "9rem", status: true, value: (l) => (l.state in STATE ? STATE[l.state as keyof typeof STATE].words : null), cell: (l) => (l.state in STATE ? <StatusChip state={STATE[l.state as keyof typeof STATE].state} words={STATE[l.state as keyof typeof STATE].words} round /> : null) },
          {
            key: "next",
            label: "Next",
            width: "9rem",
            keep: true,
            value: () => "Open lesson",
            cell: (l) => (
              <Link href={`/period/${l.session_id}`} className="btn secondary" data-lesson-page="">
                Open lesson
              </Link>
            ),
          },
        ]}
      />
    </div>
  );
}
