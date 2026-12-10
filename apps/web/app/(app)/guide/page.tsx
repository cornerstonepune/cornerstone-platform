import { Fragment, type ReactNode } from "react";
import { Card } from "@/components/cards";
import { DataTable } from "@/components/data-table";
import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { KeyValue } from "@/components/key-value";
import { OpenSection } from "@/components/open-section";
import { Section } from "@/components/section";
import { Stepper } from "@/components/stepper";
import { Tip } from "@/components/tip";
import { ICON_SIZE, Icon } from "@/lib/icons";
import { requireStaff } from "@/lib/auth";
import { isBuilt, screenHref } from "@/lib/built";
import { sectionFor } from "@/lib/guide-path";
import type { Column } from "@/lib/ux-rules";
import help from "../../../design-system/help.json";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
type HelpSection = (typeof help.sections)[number];
const SECTIONS = help.sections;
const STAGES = ["1 · The bank: skills and questions made and checked", "2 · Assemble and print the papers", "3 · Read, mark and update each child's picture", "4 · The daily round: periods, notes, the fortnight"];

// The school's words a first-time educator meets in the guide, explained where they stand (ADR 0213, P10), in GLOSSARY.md's meaning.
const WORDS: Record<string, string> = {
  objective: "What the curriculum says a child learns. Activities and lessons hang from it; skills show whether it is learnt.",
  "skill set": "One skill described at its four levels, Easy, Medium, Hard and Advance.",
  "sign off": "An educator's approval that a paper's results stand. Until then parents see nothing of it.",
  secure: "The child has shown the skill steadily, on more than one day.",
  practising: "The child gets it right sometimes; more practice comes next.",
};
const WORD = new RegExp(`\\b(${Object.keys(WORDS).join("|")})\\b`, "i");

/** `text` with an ⓘ after the first school word in it. */
function explained(text: string): ReactNode {
  const m = WORD.exec(text);
  if (!m) return text;
  const at = m.index + m[0].length;
  return (
    <>
      {text.slice(0, at)}
      <Tip term={m[0]}>{WORDS[m[0].toLowerCase()]}</Tip>
      {text.slice(at)}
    </>
  );
}

// Start here (UI-12): what each page is for, the usual jobs and what each button does. Every section is made from docs/frontend/screens.json
// by scripts/help.mjs, so a screen added to the inventory has its help with no hand edit. The "?" of a page opens this page at that page's
// section (`/guide#<screen id>`); a job is a link to a built screen, so none is a dead link while screens are still being made.
// Built from the kit (ADR 0213): the jobs are one grid, the pages are grouped under their menu group, school words carry a tip.
export default async function Guide({ searchParams }: Props) {
  await requireStaff();
  const q = await searchParams;
  const from = q.from?.startsWith("/") ? q.from : "/";
  const fromId = sectionFor(from);
  const came = SECTIONS.find((s) => s.id === fromId);
  const jobs = SECTIONS.filter((s) => s.id !== "help" && s.id !== "login" && isBuilt(s.id) && screenHref(s.id))
    // two versions of one address (Today) are one job
    .filter((s, i, all) => all.findIndex((x) => screenHref(x.id) === screenHref(s.id)) === i);
  const columns: Column<HelpSection>[] = [
    {
      key: "job",
      label: "Page",
      width: "16rem",
      keep: true,
      value: (s) => s.title,
      cell: (s) => (
        <a href={screenHref(s.id)!} data-job>
          {s.title}
        </a>
      ),
    },
    { key: "for", label: "What it is for", value: (s) => s.purpose, cell: (s) => explained(s.purpose) },
  ];
  const groups = [...new Set(SECTIONS.map((s) => s.group))];
  return (
    <Screen
      stage="Start here"
      title="Start here"
      purpose="What each page is for and the usual jobs. The ? on every page opens its own section here."
      action={
        <>
          <span>{came ? `You came from ${came.title}.` : "Each page has a section below."}</span>
          <Link href={`/guide#${came?.id ?? "help"}`} className="btn" data-press data-main>
            Go to its section
          </Link>
        </>
      }
      next={{ href: from, label: came ? `Back to ${came.title}` : "Back to the page you came from" }}
    >
      <OpenSection />
      {jobs.length ? (
        <Section title="I want to…" count={jobs.length} why="The pages you use most. Each name opens its page." label="I want to">
          <DataTable label="I want to" columns={columns} rows={jobs} rowKey={(s) => s.id} limit={jobs.length} more={{ by: (s) => s.group }} wide />
        </Section>
      ) : null}
      <Section title="The school's steps, in four stages" label="The school's four stages">
        <Stepper label="The school's four stages" steps={STAGES.map((words) => ({ state: "notYet" as const, words }))} />
      </Section>
      <Section title="Each page" count={SECTIONS.length} why="Open a page to read what it is for and what is on it." label="Each page">
        <div className="grid gap-[var(--space-3)]">
          {groups.map((g) => (
            <Fragment key={g}>
              <h3 className="m-0 text-[length:var(--text-body)]">{g}</h3>
              <div className="grid gap-[var(--space-1)]">
                {SECTIONS.filter((s) => s.group === g).map((s) => (
                  <Card as="details" flush key={s.id} id={s.id} data-block="Details" className="b-details">
                    <summary data-section>
                      <Icon name="details" size={ICON_SIZE.table} />
                      {s.title}
                    </summary>
                    <div>
                      <KeyValue
                        rows={[
                          { label: "What it is for", value: explained(s.purpose) },
                          { label: "On this page", value: s.does.map((d) => ("says" in d ? `${d.label}: ${d.says}` : d.label)).join(" · ") },
                        ]}
                      />
                    </div>
                  </Card>
                ))}
              </div>
            </Fragment>
          ))}
        </div>
      </Section>
    </Screen>
  );
}
