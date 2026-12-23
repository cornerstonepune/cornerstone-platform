import Link from "@/components/link";
import { ChildGraph, type GraphSkill } from "@/components/child-graph";
import { DataTable } from "@/components/data-table";
import { FilterBar } from "@/components/filter-bar";
import { Section } from "@/components/section";
import { StatusChip } from "@/components/status-chip";
import { Trend } from "@/components/trend";
import { screenHref } from "@/lib/built";
import { sittingsOf, type ChildSkill } from "@/lib/children-picture";
import { initialsOf } from "@/lib/children-view";
import type { Column } from "@/lib/ux-rules";
import { dateWords } from "@/lib/week";

const RINGS = ["numeracy", "language", "arts"] as const; // the graph's three rings, one a domain

const hrefOf = (code: string) => screenHref("skill", { code }) ?? `/setup/skills/${encodeURIComponent(code)}`;

/** Overview, for a child whose skills are seen by an educator in class and not read from papers (nursery and KG): the skills around the
 *  child, the same as a table, and one skill's level sitting by sitting. The page leaves it out for a child whose skills come from papers:
 *  the topic table says those (ADR 0291). On a phone the drawing is left out and the table is the list. */
export async function SeenInClass({ id, name, skills, skill: asked }: { id: string; name: string; skills: ChildSkill[]; skill?: string }) {
  const skill = skills.find((s) => s.code === asked) ?? skills[0];
  const sittings = await sittingsOf(id, skill.code);
  const domains = [...new Set(skills.map((s) => s.domain))].sort();
  const graph: GraphSkill[] = skills.map((s) => ({ name: s.name, state: s.look, seen: s.seen, domain: RINGS[domains.indexOf(s.domain) % RINGS.length], href: hrefOf(s.code) }));
  const by = { secure: 0, practising: 0, emerging: 0 }; // the drawing's three looks
  for (const s of skills) by[s.look]++;
  return (
    <Section title="Skills seen in class" label="Skills seen in class" count={skills.length} why="Each skill an educator saw this child do in class, and where the child stands on it.">
      <ChildGraph
        initials={initialsOf(name)}
        skills={graph}
        label={`${skills.length} ${skills.length === 1 ? "skill" : "skills"} seen: ${by.secure} secure, ${by.practising} practising, ${by.emerging} emerging`}
        table={false}
      />
      <DataTable<ChildSkill> label="Where this child is on each skill" columns={COLUMNS} rows={skills} rowKey={(s) => s.code} more={{ page: 1, href: () => "" }} limit={skills.length} />
      <h3 className="mt-4 mb-2 text-body">Level by sitting</h3>
      <FilterBar action={`/growth/${id}`} filters={[{ name: "skill", label: "Skill", value: skill.code, all: "", required: true, options: skills.map((s) => [s.code, s.name] as const) }]} />
      <Trend sittings={sittings} empty="No sitting with a level named yet" />
    </Section>
  );
}

const COLUMNS: Column<ChildSkill>[] = [
  { key: "skill", label: "Skill", keep: true, value: (s) => s.name, cell: (s) => <Link href={hrefOf(s.code)} data-skill-row className="inline-flex min-h-[var(--tap)] items-center">{s.name}</Link> },
  { key: "state", label: "State", keep: true, status: true, value: (s) => s.words, cell: (s) => <StatusChip state={s.look} round /> },
  { key: "seen", label: "Seen", keep: true, num: true, value: (s) => s.seen },
  { key: "last", label: "Last seen", keep: true, width: "9rem", value: (s) => (s.lastSeen ? dateWords(s.lastSeen) : null) },
  { key: "next", label: "Ready next", keep: true, tip: "Only what a person confirmed as next.", value: (s) => s.readyNext.join(", ") || null },
];
