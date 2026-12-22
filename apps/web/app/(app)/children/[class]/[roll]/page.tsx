import Link from "@/components/link";
import { EntityLink } from "@/components/entity-link";
import { Screen } from "@/components/app-frame";
import { DetailPanel } from "@/components/detail-panel";
import { ChildGraph, type GraphSkill } from "@/components/child-graph";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import { NotYours } from "@/components/not-yours";
import { Fact } from "@/components/cue";
import { STATES, StatusChip } from "@/components/status-chip";
import { Timeline } from "@/components/timeline";
import { Trend } from "@/components/trend";
import { Answers } from "@/components/children/answers";
import { SwitchedOff } from "@/components/children/switched-off";
import { Papers, childOpened } from "@/components/children/child-panel";
import { CareTab } from "@/components/children/care-tab";
import { requireStaff } from "@/lib/auth";
import { screensOn } from "@/lib/children-reads";
import { screenHref } from "@/lib/built";
import { historyOf } from "@/lib/children-peek";
import { childPanelOf } from "@/lib/child-panel";
import { sittingsOf, type ChildSkill } from "@/lib/children-picture";
import { initialsOf } from "@/lib/children-view";
import { childEvidence, misconceptionNames } from "@/lib/queries";
import { dateWords } from "@/lib/week";
import type { Column } from "@/lib/ux-rules";
import { needRight } from "@/lib/rights";

const PAGE = 10;
const DOMAIN_SLOTS = ["numeracy", "language", "arts"] as const;

// One child's page (page charter B5, Part C): the class picture's child panel opened full page, at its own address (by class and Sr. No.;
// a name is never in it), so it can be linked. The tabs are the panel's, Skills · Notes · Papers · Report, each saying more here: the graph
// and the skills table (on a phone the graph is not drawn and the table is the list), every entry seen, the answers behind the papers.
export default async function TheChild({ params, searchParams }: { params: Promise<{ class: string; roll: string }>; searchParams: Promise<{ skill?: string; before?: string; answers?: string; tab?: string }> }) {
  await needRight("children");
  const me = await requireStaff();
  if (!(await screensOn())) return <SwitchedOff title="Where this child is" stage="Children" />;
  const { class: classId, roll } = await params;
  const sp = await searchParams;
  const c = await childPanelOf({ ...me, email: me.email }, classId, roll);
  if (!c) return <NotYours what="This child's class" />;
  const here = (q: Record<string, string | undefined>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v) u.set(k, v);
    return `/children/${classId}/${encodeURIComponent(roll)}${u.size ? `?${u}` : ""}`;
  };
  const skills = c.skills;
  const skill = skills.find((s) => s.code === sp.skill) ?? skills[0];
  const sittings = skill ? await sittingsOf(c.id, skill.code) : [];
  const [evidence, mistakes] = await Promise.all([childEvidence(c.id), misconceptionNames(c.id)]);
  const answersPage = Math.max(1, Number.parseInt(sp.answers ?? "1", 10) || 1);
  const newest = await historyOf(c.id, PAGE + 1, sp.before && !Number.isNaN(Date.parse(sp.before)) ? sp.before : null);
  const entries = newest.slice(0, PAGE);
  const older = newest.length > PAGE ? entries[entries.length - 1]?.at : undefined;
  const href = (code: string) => screenHref("skill", { code }) ?? `/setup/skills/${encodeURIComponent(code)}`;
  const domains = [...new Set(skills.map((s) => s.domain))].sort();
  const slot = (d: string) => DOMAIN_SLOTS[Math.max(0, domains.indexOf(d)) % DOMAIN_SLOTS.length];
  const graph: GraphSkill[] = skills.map((s) => ({ name: s.name, state: s.look, seen: s.seen, domain: slot(s.domain), href: href(s.code) }));
  const by = { secure: 0, practising: 0, emerging: 0 };
  for (const s of skills) by[s.look]++;
  const label = `${skills.length} ${skills.length === 1 ? "skill" : "skills"} seen: ${by.secure} secure, ${by.practising} practising, ${by.emerging} emerging`;
  const summary = c.summary;
  const skillsTab = skills.length === 0 ? (
    <>
      <EmptyState>Not seen yet on any skill. The graph is the child alone.</EmptyState>
      <ChildGraph initials={initialsOf(c.name)} skills={[]} empty="not seen yet" label="0 skills seen" />
    </>
  ) : (
    <>
      <ChildGraph initials={initialsOf(c.name)} skills={graph} label={label} table={false} />
      <div className="mb-[var(--space-2)] flex flex-wrap items-center gap-[var(--space-2)]" data-child-facts>
        {(["secure", "practising", "emerging"] as const).map((k) => (by[k] ? <StatusChip key={k} state={k} words={`${by[k]} ${STATES[k].words}`} /> : null))}
        {summary.notes ? <Fact icon="note">{summary.notes} {summary.notes === 1 ? "note" : "notes"}</Fact> : null}
        {summary.papers ? <Fact icon="assessment">{summary.papers} {summary.papers === 1 ? "paper" : "papers"} read</Fact> : null}
        {summary.newest ? <Fact icon="week">{dateWords(summary.newest)}</Fact> : null}
        <Link href={`/children/${classId}?view=matrix`} data-all-skills className="inline-flex min-h-[var(--tap)] items-center text-[length:var(--text-label)]">Against every skill</Link>
      </div>
      <DataTable<ChildSkill> label="Where this child is on each skill" columns={columns(href)} rows={skills} rowKey={(s) => s.code} more={{ page: 1, href: () => "" }} limit={skills.length} />
      <h3 className="mt-4 mb-2 text-body">Level by sitting</h3>
      <FilterBar action={here({})} filters={[{ name: "skill", label: "Skill", value: skill?.code, all: "", required: true, options: skills.map((s) => [s.code, s.name] as const) }]} />
      <Trend sittings={sittings} empty="No sitting with a level named yet" />
    </>
  );
  const notesTab = (
    <>
      {entries.length === 0 ? <EmptyState>Nothing seen yet for this child.</EmptyState> : <Timeline entries={[...entries].reverse().map((e) => ({ kind: e.kind, title: e.title, line: e.line, when: e.when, more: e.more }))} />}
      {older ? (
        <p className="mt-2">
          <Link data-more href={here({ skill: skill?.code, before: older, tab: "notes" })}>Older entries</Link>
        </p>
      ) : null}
    </>
  );
  const papersTab = (
    <>
      <Papers c={c} />
      <h3 className="mt-4 mb-2 text-body">Answers</h3>
      <Answers rows={evidence} names={mistakes} skills={Object.fromEntries(skills.map((s) => [s.code, s.name]))} page={answersPage} href={(n) => here({ skill: skill?.code, before: sp.before, answers: String(n), tab: "papers" })} />
    </>
  );
  // Care (ADR 0234): what the parents wrote in the joining form, each part as this person's rights reach it
  const opened = childOpened(c, { tab: sp.tab, note: "/my-day", more: { skills: skillsTab, notes: notesTab, papers: papersTab } });
  opened.tabs = [...(opened.tabs ?? []), { key: "care", label: "Care", body:
    // read (and logged) only when Care is asked for: health words never reach a page that did not open them
    sp.tab === "care" ? <CareTab child={c.id} first={c.name.split(" ")[0] || "this child"} actor={me.email} /> : <Link href={here({ tab: "care" })} data-open-care className="inline-flex min-h-[var(--tap)] items-center underline">Show allergies, emergency contacts and what the parents wrote</Link> }];
  return (
    <Screen
      stage={`${c.section} · Sr. No. ${c.roll}`}
      title={c.name || `Sr. No. ${c.roll}`}
      heading={c.name ? <EntityLink kind="child" id={c.id}>{c.name}</EntityLink> : undefined}
      purpose="Each skill by where the child stands, what was seen, their papers and report."
      action={<Link href={`/children/${classId}?${new URLSearchParams({ open: `child:${c.roll}` })}`} className="btn secondary">Back to the class</Link>}
    >
      <div data-childpage="">
        <DetailPanel inline open={opened} summary={{ title: "", stats: [] }} />
      </div>
    </Screen>
  );
}

function columns(href: (code: string) => string): Column<ChildSkill>[] {
  return [
    { key: "skill", label: "Skill", keep: true, value: (s) => s.name, cell: (s) => <Link href={href(s.code)} data-skill-row className="inline-flex min-h-[var(--tap)] items-center">{s.name}</Link> },
    { key: "state", label: "State", keep: true, status: true, value: (s) => s.words, cell: (s) => <StatusChip state={s.look} round /> },
    { key: "seen", label: "Seen", keep: true, num: true, value: (s) => s.seen },
    { key: "last", label: "Last seen", keep: true, width: "9rem", value: (s) => (s.lastSeen ? dateWords(s.lastSeen) : null) },
    { key: "next", label: "Ready next", keep: true, tip: "Only what a person confirmed as next.", value: (s) => s.readyNext.join(", ") || null },
  ];
}
