import type { ReactNode } from "react";
import { Card } from "@/components/cards";
import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { KeyValue } from "@/components/key-value";
import { OpenSection } from "@/components/open-section";
import { Section } from "@/components/section";
import { Tip } from "@/components/tip";
import { Icon, type IconName } from "@/lib/icons";
import type { Area } from "@/components/cue";
import { requireStaff } from "@/lib/auth";
import { isBuilt, screenHref } from "@/lib/built";
import { sectionFor } from "@/lib/guide-path";
import help from "../../../design-system/help.json";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const SECTIONS = help.sections;
// each page's own drawing in the colour of its part of school life (ADR 0279); a page added to the inventory gets its group's until it is named here
const GROUP: Record<string, readonly [Area, IconName]> = { Today: ["teach", "today"], Children: ["care", "child"], Timetable: ["teach", "week"], Setup: ["run", "setup"] };
const LOOK: Record<string, readonly [Area, IconName]> = {
  period: ["teach", "period"], confirm: ["teach", "audio"], notes: ["teach", "note"], fortnight: ["teach", "fortnight"], draft: ["teach", "from-draft"], rules: ["teach", "checklist"], materials: ["teach", "materials"], time: ["teach", "time"],
  picture: ["care", "class"], assessments: ["papers", "assessment"], assessment: ["papers", "assessment"], paper: ["papers", "act-check"], reports: ["papers", "form"],
  activity: ["teach", "activity"], objective: ["teach", "objective"], skill: ["teach", "skill"], skillset: ["teach", "tree"], across: ["care", "class"], curriculum: ["teach", "board"], "skills-approve": ["teach", "act-sign"], bank: ["papers", "assessment"], question: ["papers", "help"],
  staff: ["run", "educator"], classes: ["care", "class"], map: ["run", "help"], login: ["run", "sign-out"], help: ["run", "help"], feedback: ["run", "alerts"],
};
const lookOf = (id: string, group: string) => LOOK[id] ?? GROUP[group] ?? (["run", "help"] as const);
const STAGES = ["The bank: skills and questions made and checked", "Assemble and print the papers", "Read, mark and update each child's picture", "The daily round: periods, notes, the fortnight"];

// The school's words a first-time educator meets in the guide, explained where they stand (ADR 0213, P10), in GLOSSARY.md's meaning.
const WORDS: Record<string, string> = {
  objective: "What the curriculum says a child learns. Activities and lessons hang from it; skills show whether it is learnt.",
  "skill set": "One skill described at each of the school's levels, from the easiest to the hardest.",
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
// Built from the kit (ADR 0213): one list of pages, grouped under their menu group in columns, each with an Open link (the jobs);
// school words carry a tip. It fits about 2 screens (Nimish's 2.5-screen cap, 10 Dec).
export default async function Guide({ searchParams }: Props) {
  await requireStaff();
  const q = await searchParams;
  const from = q.from?.startsWith("/") ? q.from : "/";
  const fromId = sectionFor(from);
  const came = SECTIONS.find((s) => s.id === fromId);
  const jobs = SECTIONS.filter((s) => s.id !== "help" && s.id !== "login" && isBuilt(s.id) && screenHref(s.id))
    // two versions of one address (Today) are one job
    .filter((s, i, all) => all.findIndex((x) => screenHref(x.id) === screenHref(s.id)) === i);
  const isJob = new Set(jobs.map((s) => s.id));
  const groups = [...new Set(SECTIONS.map((s) => s.group))];
  return (
    <Screen
      stage="Start here"
      title="Start here"
      purpose="What each page is for and the usual jobs. The ? on every page opens its own section here."
      action={came ? <Link href={`/guide#${came.id}`} className="btn" data-press data-main>{`About ${came.title}`}</Link> : undefined}
      next={{ href: from, label: came ? `Back to ${came.title}` : "Back to the page you came from" }}
    >
      <OpenSection />
      <Section title="The school's steps, in four stages" label="The school's four stages">
        {/* read, not pressed and not a state: a numbered list, never tags (page check 55) */}
        <ol aria-label="The school's four stages" className="m-0 grid list-decimal gap-[var(--space-1)] pl-[var(--space-4)]">{STAGES.map((words) => <li key={words}>{words}</li>)}</ol>
      </Section>
      <Section title="Each page" count={SECTIONS.length} why="Open goes to the page. The name shows what it is for and what is on it. A page with no Open is one lesson, one child or one paper: reach it from its list." label="Each page">
        <div className="grid items-start gap-[var(--space-4)] grid-cols-[repeat(auto-fill,minmax(min(100%,24rem),1fr))]">
          {groups.map((g) => (
            <div key={g} className="grid gap-[var(--space-1)]">
              <h3 className="m-0 text-[length:var(--text-body)]">{g === "Outside the bar" ? "Other pages" : g}</h3>
              <div className="grid gap-[var(--space-1)]">
                {SECTIONS.filter((s) => s.group === g).map((s) => (
                  <Card as="details" flush key={s.id} id={s.id} data-block="Details" className="b-details">
                    <summary data-section>
                      <span data-area={lookOf(s.id, s.group)[0]} className="b-cue" aria-hidden="true">
                        <Icon name={lookOf(s.id, s.group)[1]} size={16} />
                      </span>
                      {s.title}
                      {isJob.has(s.id) ? (
                        <a href={screenHref(s.id)!} data-job className="ml-auto inline-flex min-h-[var(--space-6)] items-center px-[var(--space-2)] font-normal">
                          Open
                        </a>
                      ) : null}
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
            </div>
          ))}
        </div>
      </Section>
    </Screen>
  );
}
