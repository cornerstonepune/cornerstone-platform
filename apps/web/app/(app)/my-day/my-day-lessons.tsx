import type { Opened } from "@/components/detail-panel";
import { Part, RubricRows } from "@/components/lesson-panel";
import type { Session } from "@/lib/auth";
import { lessonView, type LessonView } from "@/lib/lesson-view";
import type { MyLesson } from "@/lib/today-data";
import { classWords } from "@/lib/voice-types";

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
