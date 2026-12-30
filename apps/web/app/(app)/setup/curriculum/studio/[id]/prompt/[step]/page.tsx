import { DAY_MONTH, dashed } from "@/lib/week";
import { notFound } from "next/navigation";
import { Screen } from "@/components/app-frame";
import { Card } from "@/components/cards";
import { Crumbs } from "@/components/crumbs";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import Link from "@/components/link";
import { Refresh } from "@/components/refresh";
import { StatusChip, type State } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { requireStaff } from "@/lib/auth";
import { grades } from "@/lib/queries";
import { needRight } from "@/lib/rights";
import { schoolZone } from "@/lib/school-clock";
import { staffNames } from "@/lib/timetable-ui";
import { names, percent, promptPage, rupees, type SheetVersion } from "@/lib/studio";
import type { Column } from "@/lib/ux-rules";
import { makeSheetLive, saveSheet, scoreSheet, trySheet } from "../../actions";

// Curriculum › Studio › one curriculum › a step › Prompt (#1395, drawing s4): the step's locked core, read only, and the subject's sheet,
// which a person changes as a new draft; a draft is tried on a few of the build's objectives (or statements) and scored on its prompt's
// eval in the background, and goes live only when the engine finds its score, made on today's core, at or above every bar. How many a try
// writes for, which steps are tried and every count are the engine's. Everything is the engine's
// (`GET /studio/builds/{id}/prompts/{step}`, which checks the `curriculum` right again); this page only draws it.
const STUDIO = "/setup/curriculum/studio";
type Act = (form: FormData) => Promise<void>;

function Send({ action, label, fields, variant = "default" }: { action: Act; label: string; fields: Record<string, string>; variant?: "default" | "outline" }) {
  return (
    <form action={action}>
      {Object.entries(fields).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <Button type="submit" variant={variant} size="sm">
        {label}
      </Button>
    </form>
  );
}

/** Where a version stands: live; being scored; scored at every bar; scored below one; a score that stopped; not scored. */
function stateOf(v: SheetVersion): { state: State; words: string } {
  if (v.active) return { state: "inUse", words: "live" };
  if (!v.score) return { state: "notYet", words: "not scored" };
  if (v.score.state === "running") return { state: "waiting", words: "scoring" };
  if (v.score.state === "error" || v.score.state === "stalled") return { state: "fixThis", words: "score stopped" };
  return v.score.short?.length ? { state: "fixThis", words: "below the bar" } : { state: "done", words: "met the bar" };
}
/** What a score measures, in the school's words (skills/evals.py and stmt_match name them for the machine). */
const MEASURED: Record<string, string> = { gold: "Right answers", clean: "Good work passed", catch: "Mistakes caught", smoke: "Every grade answered", not_worse: "No worse than before", agree: "Agrees with the links", shortlist_recall: "Right one on the list", refused_at_most: "Refused, at most" };
const measured = (m: string) => MEASURED[m] ?? m[0].toUpperCase() + m.slice(1).replace(/_/g, " ");
const met = (v: SheetVersion) => !v.active && v.score?.state === "done" && !v.score.short?.length;
const score = (v: SheetVersion, m: string) => (v.score?.scores?.[m] == null ? "–" : percent(v.score.scores[m]));

export default async function PromptPageView({ params }: { params: Promise<{ id: string; step: string }> }) {
  await needRight("curriculum");
  const me = await requireStaff();
  const { id, step } = await params;
  const [p, said, grade, who, zone] = await Promise.all([promptPage(me.email, id, step), names(), grades(), staffNames(), schoolZone()]);
  if (!p) notFound();
  const here = `${STUDIO}/${p.build}/prompt/${p.step.key}`;
  const subject = said.subject.get(p.subject) ?? p.subject_name;
  const curriculum = `${grade.name(p.grade)} ${subject}`;
  const live = p.versions.find((v) => v.active) ?? null;
  const newest = p.versions[0] ?? null;
  const draft = newest && !newest.active ? newest : null;
  const editing = draft ?? live;
  const going = p.versions.some((v) => v.score?.state === "running") || p.tried?.state === "running";
  const measures = Object.keys(p.bars);
  const cases = !p.cases ? 0 : "reference" in p.cases ? p.cases.reference : p.cases.good + p.cases.planted + p.cases.smoke;
  const caseWords = p.cases && "reference" in p.cases ? "linked statements" : "test cases";
  const when = (at: string) => new Date(at).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: zone }).replace(DAY_MONTH, dashed);
  const base = { build: p.build, step: p.step.key, back: here };
  const columns: Column<SheetVersion>[] = [
    { key: "version", label: "Version", width: "6rem", value: (v) => `v${v.version}` },
    ...measures.map((m): Column<SheetVersion> => ({ key: m, label: measured(m), num: true, width: "6rem", value: (v) => score(v, m), cell: (v) => <span data-score={m}>{score(v, m)}</span> })),
    {
      key: "edited",
      label: "Edited by educators",
      num: true,
      value: (v) => (v.edited?.share == null ? "–" : percent(v.edited.share)),
      cell: (v) => (
        <span data-edited title={v.edited?.by_time ? `${v.edited.by_time.toLocaleString("en-IN")} of them name no version and are counted by the time they were made` : undefined}>
          {v.edited?.share == null ? "–" : `${percent(v.edited.share)} of ${v.edited.made.toLocaleString("en-IN")}`}
        </span>
      ),
    },
    { key: "state", label: "State", status: true, width: "9rem", value: (v) => stateOf(v).words, cell: (v) => <StatusChip state={stateOf(v).state} words={stateOf(v).words} /> },
  ];
  return (
    <Screen
      stage=""
      title={`${p.step.name} prompt for ${subject}`}
      trail={
        <Crumbs
          parts={[
            { label: "Curriculum", href: "/setup/curriculum" },
            { label: "Studio", href: STUDIO },
            { label: curriculum, href: `${STUDIO}/${p.build}?step=${p.step.key}&tab=prompt` },
          ]}
          here="Prompt"
        />
      }
      purpose="Every subject shares the core; change this subject's sheet. A new version goes live only once it scores at or above the bar."
    >
      {going ? <Refresh everyMs={3000} /> : null}
      {/* the versions and their scores across the page: beside the prompt the table was cut at the right (page check 107) */}
      <div className="mb-[var(--space-4)]">
      <Card>
        <div className="grid gap-[var(--space-2)]">
          <h2 className="font-semibold">Versions</h2>
          <DataTable
            label="Sheet versions"
            columns={columns}
            rows={p.versions}
            rowKey={(v) => String(v.version)}
            more={{ page: 1, href: () => here }}
            extras={{ attrs: (v) => ({ "data-version": String(v.version) }) }}
            actionsWidth="8rem"
            actions={(v) => (met(v) ? <Send action={makeSheetLive} label="Make live" fields={{ ...base, version: String(v.version), was: live ? String(live.version) : "" }} /> : null)}
          />
          <p className="text-[length:var(--text-label)] text-[var(--ink-muted)]" data-bars>
            {measures.length
              ? `To go live a version must reach: ${measures.map((m) => `${measured(m).toLowerCase()} ${percent(p.bars[m])}`).join(", ")}. A score counts only on today's core. "Edited by educators" is how much of the work made under a version they changed; work that names no version is counted under the one live when it was made.`
              : "This step's sheet has no test cases the Studio can run yet, so no version can go live from here."}
          </p>
        </div>
      </Card>
      </div>
      <div className="grid items-start gap-[var(--space-4)] lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="grid min-w-0 gap-[var(--space-3)]">
          <Card>
            <div data-core data-core-mark={JSON.stringify(p.core_mark)} className="grid gap-[var(--space-2)]">
              <h2 className="flex flex-wrap items-baseline justify-between gap-[var(--space-2)] font-semibold">
                Core · same for every subject
                <span className="text-[length:var(--text-label)] font-normal text-[var(--ink-muted)]">Changed only by the developers, with a decision record</span>
              </h2>
              <pre className="max-h-96 overflow-auto whitespace-pre-wrap text-[length:var(--text-label)]">{p.core}</pre>
            </div>
          </Card>
          <Card>
            <form action={saveSheet} className="b-form" data-sheet-form>
              <h2 className="flex flex-wrap items-baseline justify-between gap-[var(--space-2)] font-semibold">
                <span data-sheet-name>
                  {subject} sheet · {editing ? `${editing.active ? "live" : "draft"} v${editing.version}` : "none yet"}
                </span>
                {editing ? (
                  <span className="text-[length:var(--text-label)] font-normal text-[var(--ink-muted)]">
                    {editing.made_by ? `edited by ${who.get(editing.made_by) ?? "a member of staff"}` : "the first sheet"}, {when(editing.at)}
                  </span>
                ) : null}
              </h2>
              {Object.entries(base).map(([k, v]) => (
                <input key={k} type="hidden" name={k} value={v} />
              ))}
              <input type="hidden" name="base" value={editing ? String(editing.version) : ""} />
              <div className="b-field">
                <label htmlFor="sheet-text">This subject&apos;s words, rules and examples</label>
                <textarea id="sheet-text" name="text" required rows={14} defaultValue={editing?.text ?? ""} className="font-mono" />
              </div>
              <div>
                <Button type="submit" variant="outline">
                  Save as a new draft
                </Button>
              </div>
            </form>
            {draft ? (
              <div data-draft-actions className="mt-[var(--space-3)] flex flex-wrap gap-[var(--space-2)]">
                {p.score_price != null ? <Send action={scoreSheet} label={`Score draft v${draft.version} · ${cases.toLocaleString("en-IN")} ${caseWords} · ≈ ${rupees(p.score_price)}`} fields={{ ...base, version: String(draft.version) }} /> : null}
                {p.tries && p.try_price != null ? (
                  <Send action={trySheet} variant="outline" label={`Try on ${p.tries.count.toLocaleString("en-IN")} ${p.tries.of} · ≈ ${rupees(p.try_price)}`} fields={{ ...base, version: String(draft.version) }} />
                ) : (
                  <p data-no-try className="text-[length:var(--text-label)] text-[var(--ink-muted)]">
                    {p.step.name} is scored, not tried: its run writes as it goes, so it has no dry run yet.
                  </p>
                )}
              </div>
            ) : null}
          </Card>
          {p.tried ? (
            <Card>
              <div data-tried className="grid gap-[var(--space-2)]">
                <h2 className="font-semibold">
                  Last try · v{p.tried.version} · {p.tried.state === "running" ? "writing" : p.tried.state === "error" || p.tried.state === "stalled" ? (p.tried.why ?? "stopped") : `${(p.tried.outputs ?? []).length} written`}
                </h2>
                {(p.tried.outputs ?? []).length ? (
                  <DataTable
                    label="What the draft wrote"
                    columns={[
                      { key: "about", label: "For", width: "9rem", value: (o) => o.about },
                      { key: "words", label: "It wrote", value: (o) => o.words || "Nothing kept", cell: (o) => <span data-tried-words>{o.words || "Nothing kept"}</span> },
                      { key: "faults", label: "Checks", value: (o) => (o.ok ? "passed" : o.faults.join("; ")), cell: (o) => <StatusChip state={o.ok ? "done" : "fixThis"} words={o.ok ? "passed" : o.faults.join("; ") || "refused"} /> },
                    ]}
                    rows={p.tried.outputs ?? []}
                    rowKey={(o) => o.about}
                    limit={p.tries?.count ?? (p.tried.outputs ?? []).length}
                    more={{ page: 1, href: () => here }}
                    extras={{ attrs: (o) => ({ "data-tried-row": o.about }) }}
                  />
                ) : null}
              </div>
            </Card>
          ) : null}
        </div>
        <div className="grid min-w-0 gap-[var(--space-3)]">
          {p.cases ? (
            <Card>
              <div data-cases className="grid gap-[var(--space-1)]">
                <h2 className="font-semibold">Test cases a score reads</h2>
                {"reference" in p.cases ? (
                  <p>{p.cases.reference.toLocaleString("en-IN")} statements an earlier AI link holds: the matcher is scored on how often it names one of those objectives.</p>
                ) : (
                  <p>
                    {p.cases.good.toLocaleString("en-IN")} good answers written by hand, {p.cases.planted.toLocaleString("en-IN")} with a planted fault and {p.cases.smoke.toLocaleString("en-IN")} across grades and subjects, the held cases a skill is scored on.
                  </p>
                )}
              </div>
            </Card>
          ) : null}
          <Card>
            <div className="grid gap-[var(--space-2)]">
              <h2 className="font-semibold">Other steps for {subject}</h2>
              {p.others.length ? (
                <DataTable
                  label={`Other steps for ${subject}`}
                  columns={[
                    { key: "name", label: "Step", value: (o) => o.name, cell: (o) => <Link href={`${STUDIO}/${p.build}/prompt/${o.key}`}>{o.name}</Link> },
                    { key: "live", label: "Live sheet", width: "8rem", value: (o) => (o.live == null ? "none yet" : `v${o.live}`) },
                  ]}
                  rows={p.others}
                  rowKey={(o) => o.key}
                  more={{ page: 1, href: () => here }}
                />
              ) : (
                <EmptyState>No other step of this subject has a sheet.</EmptyState>
              )}
            </div>
          </Card>
        </div>
      </div>
    </Screen>
  );
}
