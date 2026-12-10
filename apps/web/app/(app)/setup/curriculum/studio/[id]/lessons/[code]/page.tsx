import { notFound } from "next/navigation";
import { Screen } from "@/components/app-frame";
import { Card } from "@/components/cards";
import { NotYours } from "@/components/not-yours";
import { Crumbs } from "@/components/crumbs";
import { DataTable } from "@/components/data-table";
import Link from "@/components/link";
import { StatusChip, type State } from "@/components/status-chip";
import { CodeTag } from "@/components/chain-strip";
import { FixButton } from "@/components/studio-fix";
import { Button } from "@/components/ui/button";
import { requireStaff } from "@/lib/auth";
import { grades } from "@/lib/queries";
import { needRight } from "@/lib/rights";
import { staffNames } from "@/lib/timetable-ui";
import { lesson as lessonOf, names, type Lesson } from "@/lib/studio";
import type { Column } from "@/lib/ux-rules";
import { saveFix, signLesson } from "../../actions";

// Curriculum › Studio › one curriculum › one lesson (#1396, ADR 0211, ADR 0200, drawing s5): the lesson in Engage → Understand → Connect
// order with every line changeable in place (a step 6 answer fix, kept in the fix log), code's checks over its words as they stand, the
// checker's note, its objective's questions at each level, and its signatures. Signing is one lesson at a time, by the rule the school's
// setting puts it in. Everything is the engine's (`GET /studio/builds/{id}/lessons/{code}`, which checks the `curriculum` right again).
const STUDIO = "/setup/curriculum/studio";
const PART: Record<string, string> = { engage: "Engage", understand: "Understand", connect: "Connect" };
const OPENS: Record<string, string> = { game: "game", activity: "activity", story: "story", real_task: "real task" };
const STATUS: Record<string, { state: State; words: string }> = {
  draft: { state: "toDo", words: "Draft: not past the checker" },
  checked: { state: "toSignOff", words: "Waiting for a signature" },
  signed: { state: "toSignOff", words: "Signed, waiting for the countersign" },
  live: { state: "done", words: "Live" },
  sent_back: { state: "fixThis", words: "Sent back" },
  retired: { state: "stopped", words: "Retired" },
};
type Level = Lesson["questions"][number];

export default async function StudioLessonPage({ params }: { params: Promise<{ id: string; code: string }> }) {
  await needRight("curriculum");
  const me = await requireStaff();
  const { id, code } = await params;
  const [found, said, grade, who] = await Promise.all([lessonOf(me.email, id, decodeURIComponent(code)), names(), grades(), staffNames()]);
  if (!found) notFound();
  if (found === "refused") return <NotYours what="This lesson" right />;
  const l = found;
  const run = `${STUDIO}/${id}`;
  const here = `${run}/lessons/${encodeURIComponent(l.code)}`;
  const subject = said.subject.get(l.subject) ?? l.subject;
  const curriculum = `${grade.name(l.grade)} ${subject}`;
  const editable = l.status === "draft" || l.status === "checked";
  const fix = { build: id, step: "lessons", kind: "answer", key: l.code, back: here };
  const change = (part: string, value: string, line?: number) => (
    <FixButton
      label="Change"
      title={line ? `${PART[part]}, line ${line}` : `Change this line`}
      intro="The lesson takes your words; the change is kept in step 6's fix log and code checks the lesson again."
      action={saveFix}
      hidden={{ ...fix, part, ...(line ? { line: String(line) } : {}) }}
      fields={[{ name: "text", label: "Line", value }]}
    />
  );
  const q = l.queue;
  const levels: Column<Level>[] = [
    { key: "level", label: "Level", width: "7rem", value: (r) => r.level },
    { key: "count", label: "Questions", num: true, width: "7rem", value: (r) => r.count },
    { key: "example", label: "Example", value: (r) => r.example ?? "—" },
  ];
  return (
    <Screen
      stage="Curriculum"
      title={l.title}
      trail={
        <Crumbs
          parts={[
            { label: "Curriculum", href: "/setup/curriculum" },
            { label: "Studio", href: STUDIO },
            { label: curriculum, href: run },
            { label: "Lessons", href: `${run}?step=lessons` },
          ]}
          here={l.code}
        />
      }
      purpose="Read the lesson as an educator will teach it, change any line, and sign it on its own."
    >
      <p className="flex flex-wrap items-center gap-[var(--space-2)] text-[var(--ink-muted)]">
        <CodeTag kind="objective">{l.lo}</CodeTag>
        <span>{l.objective}</span>
        {l.old_names.length ? <span data-old-name>(was called {l.old_names.join(", ")})</span> : null}
        <span>· Unit: {l.unit_title} · {l.minutes} min{l.materials.length ? ` · ${l.materials.join(", ")}` : ""}</span>
      </p>
      <div data-queue className="flex flex-wrap items-center gap-[var(--space-2)] text-[var(--ink-muted)]">
        <span>
          {q.at ? `${q.at} of ${q.waiting} waiting for a signature` : `${q.waiting} waiting for a signature`}
          {q.oldest_days != null ? ` · oldest ${q.oldest_days} ${q.oldest_days === 1 ? "day" : "days"}` : ""}
        </span>
        {q.previous ? <Link href={`${run}/lessons/${encodeURIComponent(q.previous)}`}>← Previous</Link> : null}
        {q.next ? <Link href={`${run}/lessons/${encodeURIComponent(q.next)}`}>Next →</Link> : null}
      </div>
      <div className="grid items-start gap-[var(--space-4)] lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card>
          <div className="grid gap-[var(--space-3)]">
            <div className="flex items-start justify-between gap-[var(--space-2)]">
              <p data-outcome>{l.outcome}</p>
              {editable ? change("outcome", l.outcome) : null}
            </div>
            {l.parts.map((p) => (
              <section key={p.part} aria-label={PART[p.part]} data-part={p.part} className="grid gap-[var(--space-1)]">
                <h2 className="flex flex-wrap items-center gap-[var(--space-2)] font-semibold">
                  {PART[p.part]}
                  {p.part === "engage" ? ` · ${OPENS[l.engage_kind] ?? l.engage_kind}` : ""}
                  <span className="text-[var(--ink-muted)]">{p.minutes} min</span>
                </h2>
                <ol className="grid list-decimal gap-[var(--space-1)] pl-[var(--space-5)]">
                  {p.steps.map((s, i) => (
                    <li key={i}>
                      <span className="flex items-start justify-between gap-[var(--space-2)]">
                        <span data-line>{s}</span>
                        {editable ? change(p.part, s, i + 1) : null}
                      </span>
                    </li>
                  ))}
                </ol>
              </section>
            ))}
            <div className="grid gap-[var(--space-1)]">
              <p className="flex items-start justify-between gap-[var(--space-2)]">
                <span data-watch-for>
                  <strong>Watch for</strong> · {l.misconception}
                </span>
                {editable ? change("misconception", l.misconception) : null}
              </p>
              <p className="flex items-start justify-between gap-[var(--space-2)]">
                <span data-say-back>
                  <strong>Say back</strong> · {l.response}
                </span>
                {editable ? change("response", l.response) : null}
              </p>
            </div>
          </div>
        </Card>
        <div className="grid gap-[var(--space-3)]">
          <Card>
            <h2 className="font-semibold">Checks</h2>
            <ul className="grid gap-[var(--space-1)]">
              {l.checks.map((c) => (
                <li key={c.name} data-check={c.name} className="flex flex-wrap items-center gap-[var(--space-1)]">
                  <StatusChip state={c.ok ? "done" : "fixThis"} words="code" compact />
                  <span className="font-semibold">{c.name}</span>
                  <span className="text-[var(--ink-muted)]">{c.says}</span>
                </li>
              ))}
              <li data-checker className="flex flex-wrap items-center gap-[var(--space-1)]">
                <StatusChip state={l.checker ? "done" : "notYet"} words="checker" compact />
                <span>{l.checker ? `${l.checker.note} (${l.checker.by})` : "Not checked yet."}</span>
              </li>
            </ul>
          </Card>
          <Card>
            <h2 className="font-semibold">Questions linked · {l.questions.reduce((n, r) => n + r.count, 0)} in the bank</h2>
            <DataTable label="Questions at each level" columns={levels} rows={l.questions} rowKey={(r) => r.level} more={{ page: 1, href: () => here }} extras={{ attrs: (r) => ({ "data-level": r.level }) }} />
          </Card>
          <Signatures l={l} who={who} here={here} build={id} subject={subject} />
        </div>
      </div>
    </Screen>
  );
}

/** The lesson's signatures by ADR 0200's setting: the mode, the named signer, where it stands, and this person's one signature if it is
 *  theirs to give. Each lesson is signed on its own; there is no sign-all. */
function Signatures({ l, who, here, build, subject }: { l: Lesson; who: Map<string, string>; here: string; build: string; subject: string }) {
  const s = l.signing;
  const alone = s.mode === "pre_educator";
  const name = (id: string | null) => (id ? (who.get(id) ?? "A member of staff") : "nobody named yet");
  const status = l.status === "live" && l.pre_educator ? { state: "done" as State, words: "Live, before educators" } : (STATUS[l.status] ?? STATUS.draft);
  const button = s.next === "countersign" ? "Countersign and make live" : alone ? "Sign and make live" : "Sign as educator";
  return (
    <Card>
      <div data-signing className="grid gap-[var(--space-2)]">
        <h2 className="flex flex-wrap items-center gap-[var(--space-2)] font-semibold">
          Signatures
          <StatusChip state={alone ? "toConfirm" : "inUse"} words={alone ? "pre-educator mode" : "educator, then countersign"} compact />
        </h2>
        <p className="flex flex-wrap items-center gap-[var(--space-2)]">
          {subject} signer ({name(s.signer)})
          <StatusChip state={status.state} words={status.words} compact />
        </p>
        {s.signed_by ? <p className="text-[var(--ink-muted)]">Signed by {name(s.signed_by)}{s.countersigned_by ? `, countersigned by ${name(s.countersigned_by)}` : ""}.</p> : null}
        <p className="text-[length:var(--text-label)] text-[var(--ink-muted)]">
          {alone
            ? `Until educators use the portal, the ${subject} signer alone makes a lesson live, marked "pre-educator" (ADR 0200). When the school switches educator signing on, an educator signs first and the signer countersigns.`
            : `An educator signs first; the ${subject} signer then countersigns and the lesson goes live (ADR 0195).`}
        </p>
        {s.can_sign ? (
          <form action={signLesson}>
            {Object.entries({ build, lesson: l.code, version: String(s.version), seen: s.seen, back: here }).map(([k, v]) => (
              <input key={k} type="hidden" name={k} value={v} />
            ))}
            <Button type="submit" className="w-full">{`${button} · v${s.version}`}</Button>
          </form>
        ) : null}
        <p className="text-[length:var(--text-label)] text-[var(--ink-muted)]">Each lesson is signed on its own. No sign-all. The signature records who, when and which version.</p>
      </div>
    </Card>
  );
}
