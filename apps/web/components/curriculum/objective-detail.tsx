import { DAY_MONTH, dashed } from "@/lib/week";
import Link from "@/components/link";
import { ActionLink } from "@/components/ui/action";
import type { ObjectiveDetail, ObjectiveLine } from "@/lib/curriculum-map";
import type { ObjectiveActivity } from "@/lib/teaching";
import { ObjectiveEdit } from "./objective-edit";
import { ObjectiveAsk } from "./objective-ask";
import { requireStaff } from "@/lib/auth";
import { gateFor } from "@/lib/curriculum-screens";
import { curriculumTree } from "@/lib/curriculum-cache";
import { subjectList } from "@/lib/curriculum-tree";
import { objectiveOf } from "@/lib/teaching";

// One objective end to end, the map's right-hand column (components/curriculum/chain-map.tsx): its Cambridge lines (with the list a
// line stores after a colon), its lesson, the answers that reached it and its questions kind by kind and level by level.

const say = (n: number) => n.toLocaleString("en-IN");
const day = (d: string | null) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" }).replace(DAY_MONTH, dashed) : "");
const RELATION: Record<string, string> = { meets: "Meets", partly_meets: "Partly meets", extends: "Goes beyond" };
const KIND: Record<string, string> = { game: "Game", activity: "Activity", story: "Story", real_task: "Real task" };

/** One objective end to end. Each missing step says so and links to where it is fixed. */
export function ObjectiveDetailColumn({ d, lo, grade, edit, activities }: { d: ObjectiveDetail; lo: ObjectiveLine; grade: string; edit: string; activities: ObjectiveActivity[] }) {
  const all = d.kinds.reduce((t, k) => t + Object.values(k.at).reduce((a, b) => a + b, 0), 0);
  const short = d.levels.filter((lv) => d.kinds.reduce((t, k) => t + (k.at[lv] ?? 0), 0) < d.perLevel);
  return (
    <>
      <div className="b-cmap-colh">
        <b>The child can</b>
        <Link href={edit} className="b-cmap-edit" data-edit-objective={d.code} scroll={false}>
          Edit objective
        </Link>
      </div>
      <p className="b-cmap-lo">{d.title}</p>

      <div className="b-cmap-blk" data-part="cambridge">
        <h3>Cambridge</h3>
        {d.cam.length ? (
          d.cam.map((c) => (
            <p key={c.code + c.relation} className="b-cmap-cam">
              <b>{c.code}</b>
              <span data-relation={c.relation}>{RELATION[c.relation] ?? c.relation}</span>
              <span>
                {c.text || "Words not loaded"}
                {c.items.length ? (
                  <ul className="b-cmap-items">
                    {c.items.map((it) => (
                      <li key={it}>{it}</li>
                    ))}
                  </ul>
                ) : null}
              </span>
            </p>
          ))
        ) : (
          <p className="b-cmap-gap" data-state="late">
            Not linked to a Cambridge statement. <Link href={`/setup/curriculum/sign-off?grade=${grade}&tab=nocode`}>See objectives with no code</Link>
          </p>
        )}
      </div>

      <div className="b-cmap-blk" data-part="lesson">
        <h3>Lesson</h3>
        {d.lessons.length ? (
          d.lessons.map((l) => (
            <div key={l.code} className="b-cmap-lesson">
              <b>{l.title}</b>
              <span className="b-cmap-sub">
                {KIND[l.kind] ?? l.kind} · {l.minutes} min · {l.status === "live" ? `live${l.signedAt ? `, signed ${day(l.signedAt)}` : ""}` : l.status} · {l.taught ? "taught" : "not taught yet"}
              </span>
              {l.misconception ? <span className="b-cmap-mis">Watch for: {l.misconception.replace(/^new:\s*/i, "")}</span> : null}
            </div>
          ))
        ) : (
          <p className="b-cmap-gap" data-state="late">
            No lesson yet. <Link href="/setup/curriculum/studio">Lessons are written in the Studio</Link>
          </p>
        )}
      </div>

      {/* the activities that build toward it (Nimish, 17 Dec 2026: objective, then its lessons and activities, then edit), each
          opening its own page; the old tree's Activities tab is no longer the way in */}
      <div className="b-cmap-blk" data-part="activities">
        <h3>Activities</h3>
        {activities.length ? (
          <ul className="b-cmap-acts">
            {activities.map((a) => (
              <li key={a.code}>
                <Link href={`/setup/activities/${encodeURIComponent(a.code)}?from=${encodeURIComponent(d.code)}`} data-activity-link={a.code}>
                  {a.name}
                </Link>
                <span className="b-cmap-sub">
                  {a.last ? `last taught ${day(a.last)}` : "not taught yet"}
                  {a.origin === "machine" ? " · drafted by AI" : ""}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="b-cmap-none">No activity builds toward it yet.</p>
        )}
      </div>

      <div className="b-cmap-blk" data-part="assessed">
        <h3>Assessed</h3>
        {d.answers ? (
          <p className="b-cmap-facts">
            <span>
              <b>{say(d.answers)}</b> {d.answers === 1 ? "answer" : "answers"}
            </span>
            <span>
              <b>{say(d.children)}</b> {d.children === 1 ? "child" : "children"}
            </span>
            {d.last ? (
              <span>
                last <b>{day(d.last)}</b>
              </span>
            ) : null}
            {d.oldPapers ? <span className="b-cmap-sub">{say(d.oldPapers)} from old scanned papers</span> : null}
          </p>
        ) : (
          <p className="b-cmap-gap" data-state={lo.questions ? "wait" : "late"}>
            No child&rsquo;s answer has reached it yet.
          </p>
        )}
      </div>

      <div className="b-cmap-blk" data-part="questions">
        <h3>
          Questions <span className="b-cmap-n">{say(all)}</span>
          {all ? (
            <ActionLink kind="make" small href="/make" className="b-cmap-make">
              Make a paper
            </ActionLink>
          ) : null}
        </h3>
        {d.kinds.length ? (
          <p className="b-cmap-gap" data-state={short.length ? "wait" : "ok"} data-short={short.join(" ")}>
            {short.length
              ? `Needs ${d.perLevel} at each level; short at ${short.join(", ")}.`
              : `At least ${d.perLevel} at every level.`}
          </p>
        ) : null}
        {d.kinds.length ? (
          <table className="grid b-cmap-q">
            <thead>
              <tr>
                <th scope="col">Kind of question</th>
                {d.levels.map((lv) => (
                  <th key={lv} scope="col" className="r">
                    {lv}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.kinds.map((k) => (
                <tr key={k.skill + k.template} data-kind-row={`${k.skill}/${k.template}`}>
                  <td className="wrap">
                    {k.skill ? (
                      <Link href={`/setup/skill-sets/${encodeURIComponent(k.skill)}`} title="Its levels">
                        {k.skillName}
                      </Link>
                    ) : (
                      k.skillName
                    )}
                    {k.sample ? <span className="b-cmap-sub">e.g. {k.sample}</span> : null}
                  </td>
                  {d.levels.map((lv) => (
                    <td key={lv} className="r">
                      {k.at[lv] ? say(k.at[lv]) : <span className="b-cmap-none">·</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="b-cmap-gap" data-state="late">
            No question tests this objective yet.
          </p>
        )}
      </div>
    </>
  );
}

/** Edit objective, in the map's own column (17 Dec 2026: it used to open the old tree's side panel): the objective as it stands, Ask AI to
 *  change it (ADR 0254), then its words, subject, unit and grades by hand.
 *  Only a reviewer edits (the engine checks again); anyone else is told so. Done goes back to the objective. */
export async function ObjectiveEditColumn({ code, done }: { code: string; done: string }) {
  const me = await requireStaff();
  const [lo, gate] = await Promise.all([objectiveOf(me, code), gateFor(me.email)]);
  return (
    <div data-objective-editing={code}>
      <div className="b-cmap-colh">
        <b>Edit objective</b>
        <Link href={done} className="b-cmap-edit" scroll={false} data-edit-done>
          Done
        </Link>
      </div>
      {!lo ? (
        <p className="b-cmap-empty">This objective could not be read.</p>
      ) : gate?.reviews ? (
        <>
          <p className="b-cmap-lo">{lo.title}</p>
          <ObjectiveAsk lo={lo} back={done} />
          <div className="b-cmap-blk" data-part="by-hand">
            <h3>Or change it by hand</h3>
            <ObjectiveEdit lo={lo} subjects={await subjectList()} grades={(await curriculumTree()).map((g) => ({ code: g.code, name: g.name }))} back={done} />
          </div>
        </>
      ) : (
        <p className="b-cmap-empty">Only a curriculum reviewer can change an objective.</p>
      )}
    </div>
  );
}
