import { classSaid } from "@/lib/grade-said";
import { DAY_MONTH, dashed } from "@/lib/week";
import { notFound } from "next/navigation";
import Link from "@/components/link";
import { ActivitySections } from "@/components/activity-page";
import { StatusBar } from "@/components/activity/status-bar";
import { Crumbs } from "@/components/crumbs";
import { Screen } from "@/components/app-frame";
import { requireStaff } from "@/lib/auth";
import { gateFor } from "@/lib/curriculum-screens";
import { openTo } from "@/lib/educator/data";
import { screenHref } from "@/lib/built";
import { activityEdit } from "@/lib/activity-edit";
import { nextToApprove, placeOf, type Crumb } from "@/lib/detail-trail";
import { activityFacts, activityPage, activitySiblings, objectiveOf } from "@/lib/teaching";
import { needRight } from "@/lib/rights";
import { activityFeedback } from "@/lib/loops";
import { WENT } from "@/lib/loop-words";
import { staffNames } from "@/lib/work";
import { Section } from "@/components/section";
import { StatusChip } from "@/components/status-chip";
import { GradeChip } from "@/components/grade-chip";
import { grades as schoolGrades } from "@/lib/queries";

// One activity on one page (Nimish, 19 Nov 2026; CP-53 before it; 17 Dec 2026 "so convoluted": the topic's activities beside it, this one lit,
// and the parts on one sheet in the order a teacher uses them): the full path, the title, one line of what it is for, grade and subject, and a
// slim bar that says what AI drafted with Approve and Approve, then next; a line naming the objective it serves; then the sections (components/activity-page.tsx), each reading
// clean with its own Edit. An educator who does not review sees the same page read only. `?edit=<section>` opens one section's form;
// `?from=<objective>` is the objective the path runs through when the activity belongs to several. An old `?tab=` address still opens it.
type Q = { back?: string; from?: string; edit?: string; find?: string; kind?: string; open?: string; said?: string; tab?: string };

export default async function ActivityScreen({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<Q> }) {
  await needRight("curriculum");
  const me = await requireStaff();
  const code = decodeURIComponent((await params).code);
  const q = await searchParams;
  await openTo(me);
  const page = await activityPage(code);
  if (!page) notFound();
  const [facts, gate, beside, said] = await Promise.all([activityFacts(me, page.code), gateFor(me.email), activitySiblings(page.code), activityFeedback(page.code)]);
  const [who, gnames] = said.length ? await Promise.all([staffNames(), schoolGrades()]) : [[], null];
  const nameOf = new Map(who.map((x) => [x.id, x.name]));
  const here = `/setup/activities/${encodeURIComponent(page.code)}`;
  const base = { back: q.back, from: q.from };
  const at = (more: Record<string, string | undefined> = {}) => {
    const s = new URLSearchParams(Object.entries({ ...base, ...more }).flatMap(([k, v]) => (v ? [[k, v]] : [])));
    return s.size ? `${here}?${s}` : here;
  };
  const reviews = gate?.reviews ?? false;
  const edit = await activityEdit(me, page.code, { objectives: facts.objectives.map((o) => o.code), skills: facts.skills.map((s) => s.code) });
  const objectiveHref = (c: string) => screenHref("objective", { code: c }) ?? `/setup/objectives/${encodeURIComponent(c)}`;
  const skillHref = (c: string) => screenHref("skill", { code: c }) ?? `/setup/skills/${encodeURIComponent(c)}`;
  // the path runs through one objective: the one named, else the first this activity builds toward
  const via = facts.objectives.find((o) => o.code === q.from) ?? facts.objectives[0];
  const lo = via ? await objectiveOf(me, via.code) : null;
  const place = lo ? await placeOf(lo) : null;
  const trail: Crumb[] = lo && place ? [...place.crumbs, { label: lo.title, href: objectiveHref(lo.code) }] : [{ label: "Curriculum", href: "/setup/curriculum" }];
  // the activities beside it: its grade's activities of the same topic, this one lit (an early-years objective belongs to one activity)
  const sibs = beside?.rows ?? [];
  const at_ = sibs.findIndex((a) => a.code === page.code);
  const hrefOf = (c: string) => `/setup/activities/${encodeURIComponent(c)}`;
  const [prev, next] = [at_ > 0 ? hrefOf(sibs[at_ - 1].code) : null, at_ >= 0 && at_ < sibs.length - 1 ? hrefOf(sibs[at_ + 1].code) : null];
  // a long topic shows the 12 around this one, and a link to the whole list
  const from = Math.max(0, Math.min(at_ - 5, sibs.length - 12));
  const shown = sibs.slice(from, from + 12);
  const waitsParts = page.parts.filter((p) => p.source === "drafted").length;
  const waitsLinks = [...facts.objectives, ...facts.skills].filter((l) => l.origin === "machine" || l.own === "machine").length;
  const waiting = waitsParts + waitsLinks > 0;
  const gradeCode = edit.grades[0]?.code;
  const after = waiting && reviews && gradeCode ? await nextToApprove(page.code, gradeCode) : null;
  const nextHref = after ? `/setup/activities/${encodeURIComponent(after.code)}` : "";
  const objective = (page.parts.find((p) => p.part === "objective")?.text ?? "").split(/(?<=[.!?])\s/)[0].slice(0, 140);
  const chip = (t: string) => <span className="b-nchipc" data-chip>{t}</span>;
  return (
    <Screen
      stage="Activity"
      stageChip={<span className="inline-flex flex-wrap items-center gap-[var(--space-1)]">{edit.grades.map((g) => <span key={g.code}>{chip(g.name)}</span>)}{page.section ? chip(page.section) : null}</span>}
      trail={<Crumbs parts={trail} here={page.name} />}
      title={page.name}
      purpose="One activity: what it is for, its levels, its materials and how to run it."
      lead={objective}
      action={waiting ? <StatusBar code={page.code} name={page.name} parts={waitsParts} links={waitsLinks} reviews={reviews} here={at()} next={after ? { ...after, href: nextHref } : null} /> : undefined}
      next={q.back?.startsWith("/timetable?") ? { href: q.back, label: "Back to the day" } : lo ? { href: objectiveHref(lo.code), label: "Back to the objective" } : { href: "/setup/curriculum", label: "Curriculum" }}
    >
      {sibs.length > 1 ? (
        <nav aria-label="Activities beside this one" className="flex items-center gap-[var(--space-2)] lg:hidden" data-siblings>
          {prev ? <Link href={prev} className="btn secondary" aria-label="Previous activity">‹</Link> : null}
          <span className="flex-1 text-center">
            <span className="text-[var(--ink-muted)]">Activity {at_ + 1} of {sibs.length} in </span>
            <b>{classSaid(page.section)}</b>
          </span>
          {next ? <Link href={next} className="btn secondary" aria-label="Next activity">›</Link> : null}
        </nav>
      ) : null}
      <div className={`grid min-w-0 items-start gap-[var(--space-3)] ${sibs.length > 1 ? "lg:grid-cols-[18rem_minmax(0,1fr)]" : ""}`} data-activity-layout>
        {sibs.length > 1 ? (
          <nav aria-label={`${page.section} activities`} className="card grid content-start gap-[var(--space-1)] max-lg:hidden" data-card data-topic-list>
            <span className="text-[length:var(--text-eyebrow)] font-semibold text-[var(--ink-muted)]">{[edit.grades[0]?.name, page.section].filter(Boolean).join(" · ")}</span>
            <h2 className="text-[length:var(--text-title-small)] font-semibold">{sibs.length} activities</h2>
            <ol className="grid gap-[var(--space-0)]">
              {shown.map((a) => {
                const here_ = a.code === page.code;
                return (
                  <li key={a.code}>
                    <Link href={hrefOf(a.code)} aria-current={here_ ? "page" : undefined} className={`flex min-h-[var(--tap)] items-center gap-[var(--space-2)] rounded-[var(--radius-control)] px-[var(--space-2)] ${here_ ? "bg-[var(--kind-activity-bg)] font-semibold text-[var(--ink)]" : "text-[var(--ink)] hover:bg-[var(--surface)]"}`} data-sibling={a.code}>
                      <span className="b-num w-[var(--space-4)] shrink-0 text-right text-[length:var(--text-label)] text-[var(--ink-muted)]">{sibs.indexOf(a) + 1}</span>
                      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{a.name}</span>
                      {a.waits ? <span className="size-[var(--space-1)] shrink-0 rounded-full bg-[var(--state-wait)]" title="AI's draft waits for a person" data-waits /> : null}
                    </Link>
                  </li>
                );
              })}
            </ol>
            {shown.length < sibs.length ? (
              <Link href={`/setup/curriculum?view=appendix&grade=${encodeURIComponent(beside!.band)}`} className="min-h-[var(--tap)] content-center text-[var(--link)]">
                All {sibs.length} in the list
              </Link>
            ) : null}
            {shown.some((a) => a.waits) ? <p className="text-[length:var(--text-label)] text-[var(--ink-muted)]"><span className="mr-[var(--space-1)] inline-block size-[var(--space-1)] rounded-full bg-[var(--state-wait)]" />AI&rsquo;s draft waits for a person</p> : null}
          </nav>
        ) : null}
      <ActivitySections
        page={page}
        facts={facts}
        edits={reviews}
        edit={reviews ? edit : undefined}
        grades={edit.grades.map((g) => g.name)}
        said={q.said?.slice(0, 200)}
        at={at}
        editing={q.edit}
        find={q.find}
        kind={q.kind}
        details={q.open === "details"}
        objectiveHref={(c) => `${objectiveHref(c)}`}
        skillHref={skillHref}
      />
      </div>
      <Section
        id="feedback"
        title="How it went in class"
        count={said.length}
        why={said.length ? <>{said.filter((f) => f.went === "well").length} went well · {said.filter((f) => f.went === "mixed").length} mixed · {said.filter((f) => f.went === "not").length} didn&rsquo;t work</> : "What educators say after teaching it shows here."}
        label="How it went in class"
      >
        {said.length ? (
          <ul className="grid gap-[var(--space-2)]" data-feedback-lines>
            {said.map((f) => (
              <li key={f.id} className="grid gap-[var(--space-1)] border-b border-[var(--line)] pb-[var(--space-2)]" data-went={f.went}>
                <span className="flex flex-wrap items-center gap-[var(--space-2)] text-[length:var(--text-label)] text-[var(--ink-muted)]">
                  <StatusChip state={WENT[f.went].state} words={WENT[f.went].words} compact />
                  <GradeChip grade={f.grade} label={gnames?.name(f.grade) ?? f.grade} href={`/children/${f.class_id}`} />
                  <span>{nameOf.get(f.staff_id) ?? "Educator"}</span>
                  <Link href={`/period/${f.session_id}`} className="whitespace-nowrap">
                    {new Date(`${f.on_day}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).replace(DAY_MONTH, dashed)}
                  </Link>
                </span>
                {f.words ? <span className="whitespace-pre-line">{f.words}</span> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-[var(--ink-muted)]">Nothing said yet. After teaching it, an educator taps How did it go? on the lesson.</p>
        )}
      </Section>
    </Screen>
  );
}
