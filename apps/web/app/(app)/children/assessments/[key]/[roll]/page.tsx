import { notFound } from "next/navigation";
import { qLabel } from "./question-label";
import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { DetailPanel } from "@/components/detail-panel";
import { Details } from "@/components/details";
import { EmptyState } from "@/components/empty-state";
import { Notice } from "@/components/parts";
import { StatusChip, type State } from "@/components/status-chip";
import { requireStaff } from "@/lib/auth";
import { decidable } from "@/lib/decides";
import { staffNames } from "@/lib/timetable-ui";
import { deadline } from "@/lib/deadline";
import { sees } from "@/lib/reach";
import { grades } from "@/lib/queries";
import { KIND_WORDS, paperList } from "@/lib/queries-papers";
import { fileLinks, paperScreensOf, scanFacts } from "@/lib/queries-assessment-extras";
import { paperAnswers, paperHeader, sameChildPapers, shownOf, type CaptureAnswer } from "@/lib/queries-read";
import { assessmentCard, standing } from "@/lib/queries-card";
import { readAs, reading, waits } from "@/lib/reading-words";
import { sql } from "@/lib/db";
import { childNames } from "@/lib/queries-children";
import { misconceptionNames, setSkills } from "@/lib/queries";
import { assessmentHref, openIdOf, paperHref } from "@/lib/assessment-ui";
import { assessmentSkillHref } from "@/lib/skill-set-href";
import { assessmentPanel } from "../../assessment-panel";
import { dateWords, weekWords } from "@/lib/week";
import { Tag } from "./tag";
import { childrenIfAll } from "./assessment-reach";
import { EditPaper } from "./edit-paper";
import { AnswerPanel } from "./answer-panel";
import { Lanes } from "./lanes";
import { MarkAway, PaperChecker, type Q } from "./paper-checker";
import { keysOn, pageLost, proofOf, unnamedOn } from "./answer-data";
import { needRight } from "@/lib/rights";
import { schoolZone } from "@/lib/school-clock";

const safeDecode = (v: string) => {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Props = { params: Promise<{ key: string; roll: string }>; searchParams: Promise<Record<string, string | undefined>> };

/** One answer's mark: three signals that stay three (rule 5), and an answer nobody has settled, which is the person's to judge. */
type Mark = "right" | "wrong" | "working" | "blank" | "judge";
const markOf = (a: CaptureAnswer): Mark =>
  a.status === "correct" ? "right"
  : a.status === "blank" ? "blank"
  : a.status === "wrong" ? (a.working_shown && a.working_shown !== "none" ? "working" : "wrong")
  : "judge";
const CHIP: Record<Mark, { state: State; words: string }> = {
  right: { state: "right", words: "Right" },
  wrong: { state: "wrong", words: "Wrong" },
  working: { state: "wrong", words: "Wrong, with working" },
  blank: { state: "blank", words: "Blank" },
  judge: { state: "judge", words: "For you to judge" },
};
const BACK = ["scanned", "checked", "signed off"];

// One child's paper (page charter Part C: "a child's paper: become B6's panel; full-page address kept for links"): the board's assessment
// panel opened full page on this paper, its Check tab open on it. Checking is one page (S22 C1 to C7, ADR 0137): the page as photographed
// beside one table, the answers that wait for a person first, each with the child's writing cut out, its reading in a box to type over and
// the mark the engine gives it; one button accepts the paper as shown, signs it off and opens the next child's. The other tabs (Copies,
// Upload, Results) are the assessment's, as on the board.
export default async function PaperPage({ params, searchParams }: Props) {
  await needRight("assessments");
  const me = await requireStaff();
  const zone = await schoolZone();
  const raw = await params;
  // the address arrives percent-encoded where the key or the Sr. No. holds a character an address cannot
  const key = safeDecode(raw.key);
  const roll = safeDecode(raw.roll);
  const q = await searchParams;
  // the set can hold a "~" of its own (a paper made from chosen areas), so it is the rest of the key
  const [kind, section, week, ...rest] = key.split("~");
  const set = rest.join("~");
  const skillHref = assessmentSkillHref(set);
  const all = await deadline(paperList({ kind, class: section || undefined, week: week || undefined, set: set || undefined }, me.email, me, "roll"));
  const mine = all.rows.filter((p) => p.roll_no === roll && !p.spare && !p.extra);
  // one child can hold two copies of one assessment (an earlier paper done twice), and both then share this address: the copy that holds the
  // answer the address names is the one opened, so "Check this paper" on My day lands on that paper and not on its twin
  const [named] = mine.length > 1 && UUID.test(q.answer ?? "") ? await sql<{ id: string }[]>`select c.sheet_instance_id as id from item_result r join capture c on c.id = r.capture_id where r.id = ${q.answer!}::uuid` : [];
  const sheet = mine.find((p) => p.id === named?.id) ?? mine.find((p) => p.qr === q.copy) ?? mine.find((p) => p.stage !== "replaced") ?? mine[0];
  if (!sheet || !(await sees(me, [{ sheet: sheet.id }]))) notFound();
  const [header, answers, g] = await deadline(Promise.all([paperHeader(sheet.id, me.email), paperAnswers(sheet.id), grades()]));
  // a copy before it prints has no answers yet, and its questions are the page: a home assessment's, and a class copy drawn for its child
  const editing = (kind === "focus" || (sheet.drawn && (kind === "practice" || kind === "assessment" || kind === "evaluation"))) && (sheet.stage === "made" || sheet.stage === "printed") && answers.length === 0;
  if (answers.length === 0 && !header && !editing) notFound();
  const scan = await deadline(scanFacts(sheet.id));
  const ids = answers.map((a) => a.id);
  // the answer the address names (as a row of What needs doing opens the paper): the row in focus, and the one "more about" is folded for
  const pick = answers.find((x) => x.id === q.answer);
  const open = (a: CaptureAnswer) => a.status === "unreadable" || a.status === "needs_teacher";
  // a number with a right answer for code to compare with (not a tick, not a sentence): as `keyedSql`, which the server holds a press to
  const keyed = (a: CaptureAnswer) => a.kind !== "text" && a.answer !== null && a.answer_state !== "for_a_person";
  // its page's photograph is asked for alongside the rest: the answer named, else the first that waits, else the first
  const seen = pick ?? answers.find(open) ?? answers[0];
  // whose page each photograph is, for every page of the paper (the set the server checks before it writes): one the engine doubts is this
  // child's is not written on, nor the paper signed off, until a person says
  const doubt = [...new Map(answers.map((a) => [`${a.capture_id}/${a.file_page}`, a])).values()];
  const none = Promise.resolve(undefined);
  const [skills, siblings, unnamed, keys, proofs, lost, touched, [spot], boxes, staff, mayLeave] = await deadline(
    Promise.all([
      setSkills(),
      sameChildPapers(sheet.id),
      // the wrong answers no named mistake explains: asked only where a wrong answer carries no mistake
      Promise.all([...new Set(answers.filter((a) => a.status === "wrong" && !a.misconception_codes.length).map((a) => a.capture_id))].map(unnamedOn)),
      pick ? keysOn(pick.capture_id) : none,
      Promise.all(doubt.map((a) => proofOf(a.capture_id, a.file_page))),
      seen ? pageLost(seen.capture_id, seen.page ?? 1) : none,
      // the answers a person has already judged right, wrong or blank (a `read_correction` with its judgement)
      ids.length ? sql<{ id: string }[]>`select distinct item_result_id::text as id from read_correction where judged is not null and item_result_id = any(${ids}::uuid[])` : [],
      // the paper's one spot-check, as the list of answers to check counts it (`checkQueue`): the settled answer with the smallest md5 of its id
      ids.length
        ? sql<{ id: string }[]>`
            select id::text as id from item_result where id = any(${ids}::uuid[]) and status in ('correct', 'wrong', 'blank')
              and raw_read::jsonb ->> 'answer_state' = 'written'
              and not exists (select 1 from answer_left_out x where x.item_result_id = item_result.id) order by md5(id::text) limit 1`
        : [],
      // each answer's box in its question (`rid`): which other boxes the dialog offers to leave out with it
      ids.length ? sql<{ id: string; rid: string }[]>`select id::text as id, rid from item_result where id = any(${ids}::uuid[])` : [],
      answers.some((a) => a.left_out) ? staffNames() : new Map<string, string>(),
      // whoever may sign off papers may leave a question out of the marks of every paper of the assessment, and put it back: the whole of it in their reach
      decidable(me).then((may) => (may("papers") ? childrenIfAll(me, key) : null)),
    ]),
  );
  // the names of the mistakes this paper's answers carry, and of those offered for a wrong answer no named mistake explains
  const names = await deadline(
    misconceptionNames(undefined, [
      ...new Set([
        ...answers.flatMap((a) => a.misconception_codes),
        ...unnamed.flatMap((u) => Object.values(u ?? {}).flatMap((x) => (x?.shortlist ?? []).map(([c]) => c))),
      ]),
    ]),
  );
  const marks = answers.map((a) => ({ a, m: markOf(a) }));
  const judged = new Set(touched.map((r) => r.id));
  // the child's other papers, oldest first: this one's place among them, and the way to the paper before and after
  const at = siblings.findIndex((x) => x.id === sheet.id);
  const around = await deadline(paperScreensOf(siblings.filter((x) => x.id !== sheet.id).map((x) => x.id), me));
  // a paper's address is its assessment and Sr. No.: a twin copy at the same address is an extra, never a way on, so the way on skips it
  const own = paperHref(key, roll);
  const ways = siblings.map((x) => around.get(x.id)).map((h) => (h && h !== own ? h : undefined));
  const before = ways.slice(0, at).filter(Boolean).pop();
  const after = ways.slice(at + 1).find(Boolean);
  const skillName = Object.fromEntries(skills.map((x) => [x.code, x.name]));
  const level = sheet.level ?? "";
  const items: Q[] = marks.map((x, i) => {
    // it waits while the engine has not settled it, and the spot-check while it is a candidate no person has looked at
    const w = waits(x.a, x.a.id === spot?.id && x.a.state === "candidate" && x.a.human_read === null && !judged.has(x.a.id));
    const blank = x.m === "judge" && w?.words === "read as blank";
    const lo = x.a.left_out;
    const boxOf = (id: string) => boxes.find((b) => b.id === id)?.rid;
    return {
      id: x.a.id,
      label: String(qLabel(x.a, i)),
      question: x.a.question,
      asks: x.a.asks ?? x.a.question,
      // the engine's mark; for an answer it holds for a person, the mark its own reading earns, which its reason says ("read as a wrong answer")
      mark: x.m === "judge" ? (readAs(x.a) ?? (blank ? "blank" : "judge")) : x.m,
      // a question left out of the marks waits for no one, and no sign-off waits for it
      waits: lo ? null : w,
      says: reading(x.a),
      signedOff: x.a.state === "confirmed",
      shown: shownOf(x.a),
      blank,
      // a tick or a sentence: no right answer for code to compare with, so a person marks it. A number never is, whatever was typed of it
      byHand: !keyed(x.a),
      open: x.a.status === "needs_teacher" && x.a.state === "candidate",
      capture: x.a.capture_id,
      page: x.a.file_page,
      box: x.a.box,
      outlined: x.a.box?.length === 4 && x.a.answer_state !== "not_found",
      answer: x.a.answer,
      read: x.a.human_read ?? x.a.read ?? x.a.guess ?? "",
      system: x.a.read ?? x.a.guess ?? "",
      // the system had no reading of this box, whatever a person has said of it since
      leftOut: lo ? { by: (lo.staff_id && staff.get(lo.staff_id)) || "an educator", on: new Date(lo.at).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: zone }).replace("Sept", "Sep"), words: lo.words.charAt(0).toLowerCase() + lo.words.slice(1) } : null,
      slot: x.a.slot,
      sisters: x.a.sisters.flatMap((rid) => answers.filter((o) => !o.left_out && o.capture_id === x.a.capture_id && o.slot === x.a.slot && boxOf(o.id) === rid).map((o) => ({ rid, label: qLabel(o, answers.indexOf(o)) }))),
      none: !(x.a.read ?? x.a.guess) && (!!w?.doubt || (!!x.a.answer_state && x.a.answer_state !== "blank" && x.a.answer_state !== "written")),
    };
  });
  const who = sheet.child_id ? (await deadline(childNames([sheet.child_id], me.email))).get(sheet.child_id) : undefined;
  const whoWords = who ? `${who} (Roll ${roll})` : `Roll ${roll}`;
  // the papers of this assessment that are back, in roll order: this one's place among them, and the next one back and not signed off
  const back = all.rows.filter((p) => !p.spare && !p.extra && p.roll_no && p.answers > 0 && BACK.includes(p.stage));
  const place = back.findIndex((p) => p.id === sheet.id);
  const todo = back.filter((p) => p.stage !== "signed off" && p.roll_no !== roll);
  const next = todo.find((p) => back.indexOf(p) > place) ?? todo[0];
  const nextAt = next ? { href: paperHref(key, next.roll_no ?? ""), words: `Paper ${back.indexOf(next) + 1} of ${back.length}` } : undefined;

  // a paper read and not yet signed off is signed off here; any other leads back to its assessment
  const signable = (sheet.stage === "checked" || sheet.stage === "scanned") && answers.length > 0;
  // once this paper is signed off: how the assessment stands (S22 C6), by the card's own count (`standing`), and who is not back
  const where = sheet.stage === "signed off" ? standing(await deadline(assessmentCard({ class: section, week, kind, set: set || undefined }, me.email, me))) : null;
  const out = where && where.signed === where.inn ? where.out : [];
  const outNames = out.length ? await deadline(childNames(out.flatMap((c) => (c.child_id ? [c.child_id] : [])), me.email)) : new Map<string, string>();
  // the wrong answers no named mistake explains: named later, in the fold of their own; no sign-off waits for them (ADR 0137 point 5)
  const unnamedIds = ids.filter((id) => unnamed.some((u) => u[id]));
  const more = (id: string) => `${own}?answer=${id}&more=1#more-${id}`;
  const proofOn = (a: CaptureAnswer) => proofs[doubt.findIndex((d) => d.capture_id === a.capture_id && d.file_page === a.file_page)];
  const doubted = doubt.find((a) => proofOn(a) && !proofOn(a)!.may_confirm);

  // this paper, as the Check tab of the assessment's panel opened full page shows it: whose it is among the child's papers and the scan, the
  // page as photographed beside the one table, what the paper says by skill, and more about the answer the address names, folded
  const leads = (
    <nav aria-label="Where this paper leads" className="flex flex-wrap gap-x-[var(--space-3)] gap-y-1" data-part="leads">
      <Link href={assessmentHref(key)}>The assessment</Link>
      {nextAt ? <Link href={nextAt.href}>The next paper to check</Link> : null}
    </nav>
  );
  const prevBack = back.slice(0, place).filter((p) => p.roll_no !== roll).pop();
  const nextBack = back.slice(place + 1).find((p) => p.roll_no !== roll);
  const checking = (
    <div className="grid gap-[var(--space-3)]" data-part="this-paper">
      <section aria-label="Paper details" data-section="details" className="card">
        <h2 className="b-vh">1 · Paper details</h2>
        <div className="flex flex-wrap items-start justify-between gap-x-[var(--space-3)] gap-y-[var(--space-2)] border-b border-[var(--line)] pb-[var(--space-2)]">
          <dl className="flex flex-wrap items-center gap-x-2 gap-y-1" data-part="who">
            <dt className="b-vh">Child</dt>
            <dd>{who ? <><b>{who}</b> <Tag of="quiet">Roll {roll}</Tag></> : <b>{`Roll ${roll}`}</b>}</dd>
            <dt className="b-vh">This paper</dt>
            <dd>{sheet.stage === "signed off" ? <StatusChip state="done" words="Signed off" /> : <StatusChip state="toSignOff" words="Not signed off" />}</dd>
            <dt className="b-vh">Assessment</dt>
            <dd className="b-muted basis-full">
              {[sheet.band ? g.name(sheet.band) : null, weekWords(week), KIND_WORDS[kind]].filter(Boolean).join(" · ")}
              {skillHref ? <> · <Link href={skillHref}>The skill</Link></> : null}
              {" · "}<Link href={assessmentHref(key)}>The assessment</Link>
              {sheet.child_id ? <> · <Link href={`/growth/${sheet.child_id}`}>This child</Link></> : null}
            </dd>
          </dl>
          {place >= 0 ? (
            <nav className="flex flex-wrap items-center gap-2" aria-label="Papers back in this assessment">
              {prevBack ? <Link href={paperHref(key, prevBack.roll_no ?? "")} className="btn secondary" data-prev-back="">← Previous</Link> : null}
              <span className="b-muted">Paper {place + 1} of {back.length} back</span>
              {nextBack ? <Link href={paperHref(key, nextBack.roll_no ?? "")} className="btn secondary" data-next-back="">Next paper back →</Link> : null}
            </nav>
          ) : null}
        </div>
        <div className="b-caption flex flex-wrap items-center gap-x-[var(--space-3)] gap-y-1">
          <dl className="flex flex-wrap gap-x-[var(--space-3)] gap-y-1" data-part="scan">
            {scan ? (
              <>
                <div className="flex gap-1"><dt>Scanned</dt><dd>{dateWords(scan.on.slice(0, 10))}, {scan.on.slice(11)}</dd></div>
                <div className="flex gap-1"><dt>Pages</dt><dd>{scan.pages}</dd></div>
                <div className="flex gap-1"><dt>Sheet</dt><dd>{sheet.qr}</dd></div>
                <div className="flex gap-1"><dt>QR</dt><dd>{scan.own ? "read, and it belongs to this assessment" : "read, but it is another copy's"}</dd></div>
              </>
            ) : null}
            <div className="flex gap-1"><dt>Signed off in this assessment</dt><dd>{back.filter((p) => p.stage === "signed off").length} of {back.length} papers back</dd></div>
          </dl>
          {sheet.child_id && siblings.length > 1 ? (
            <p className="flex flex-wrap items-center gap-2" aria-label="This child's papers">
              <span>This child&apos;s other papers: {siblings.length} in all</span>
              {before ? <Link href={before} data-prev-paper="">← previous ({ways.indexOf(before) + 1} of {siblings.length})</Link> : null}
              {after ? <Link href={after} data-next-paper="">next ({ways.indexOf(after) + 1} of {siblings.length}) →</Link> : null}
            </p>
          ) : null}
        </div>
      </section>
      {items.length ? (
        <PaperChecker
          key={sheet.id}
          items={items}
          paper={sheet.id}
          here={own}
          leave={mayLeave !== null ? { key, words: [sheet.band ? g.name(sheet.band) : null, weekWords(week), KIND_WORDS[kind]].filter(Boolean).join(" · "), children: mayLeave } : undefined}
          focus={pick?.id}
          lost={lost}
          lostOn={seen ? `${seen.capture_id}/${seen.file_page}` : undefined}
          bySkill={answers.length > 0 ? (
            <Lanes
              marks={marks.map((x, at) => ({ a: x.a, at, mark: x.m, chip: CHIP[x.m], leftOut: !!x.a.left_out }))}
              lane={(a) => a.set_name ?? skillName[a.skill_code] ?? a.skill_code}
              names={names}
            />
          ) : null}
          finished={where && out.length > 0 ? (
            <Notice tone="neem">
              <b>{where.signed} of {where.inn} papers back are signed off</b> · {where.out.length} not back
              <span className="block">Not back: {out.map((c) => outNames.get(c.child_id ?? "") ?? `Roll ${c.roll_no ?? c.qr}`).join(", ")}. A paper marked away does not hold the assessment back.</span>
              <MarkAway assessment={key} qrs={out.map((c) => c.qr)} done={assessmentHref(key)} />
            </Notice>
          ) : null}
          leads={leads}
          more={pick ? (
            <Details summary={`More about question ${qLabel(pick, answers.indexOf(pick))}: the right answer, the mistake, whose page`} open={!!(q.more || q.key || q.error || proofOn(pick)?.problem)} name="more">
              <AnswerPanel a={pick} paperId={sheet.id} assessment={key} roll={roll} names={names} unnamed={unnamed.find((u) => u[pick.id])?.[pick.id]} keyOf={keys?.[pick.id]} proof={proofOn(pick)} said={{ key: q.key, error: q.error }} at={answers.indexOf(pick)} />
            </Details>
          ) : null}
          place={place >= 0 ? `Paper ${place + 1} of ${back.length} back` : undefined}
          next={nextAt}
          signable={signable}
          locked={doubted ? more(doubted.id) : undefined}
          unnamed={unnamedIds.map((id) => ({ label: String(qLabel(answers.find((a) => a.id === id)!, ids.indexOf(id))), href: more(id) }))}
        />
      ) : null}
      {editing ? <EditPaper me={me} qr={sheet.qr} assessment={key} roll={roll} child={who ?? whoWords} twin={mine.length > 1} copies={all.rows.filter((p) => !p.spare && !p.extra && p.stage !== "replaced").length} sp={q} /> : null}
      {answers.length === 0 && !editing ? (
        <EmptyState>Nothing has been read from this paper yet. When the scan is read, each answer appears here.</EmptyState>
      ) : null}
    </div>
  );
  // above the tabs: this scan's facts and where the paper leads (the child, the skill, the assessment, the next paper to check)
  // the board's assessment panel opened full page on this child's paper (page charter Part C): the same tabs, Check open on this paper
  const files = (await deadline(fileLinks([{ key, qrs: all.rows.map((p) => p.qr) }], me))).byKey.get(key) ?? [];
  const opened = await assessmentPanel(
    me,
    { key, openKey: `assessment:${openIdOf(key)}`, title: `${whoWords}'s paper`, line: [sheet.band ? g.name(sheet.band) : null, level || null, sheet.qr].filter(Boolean).join(" · "), files, next: { href: assessmentHref(key), label: "The assessment" } },
    { kind, section, week, set },
    { closeHref: paperHref(key, roll), here: paperHref(key, roll), tab: q.tab ?? "check", read: q.read, why: q.why, pages: q.pages, reading: false },
    { actions: null, more: { check: checking }, replace: ["check"] },
  );

  return (
    <Screen
      stage={`${sheet.band ? g.name(sheet.band) : "Assessment"}${section ? ` · ${section}` : ""} · ${whoWords}${level ? ` · ${level}` : ""}`}
      title="Check the answers"
      purpose="Type over any reading that is not what the child wrote, then sign the paper off."
      next={nextAt ? { href: nextAt.href, label: "The next paper to check" } : { href: assessmentHref(key), label: "Back to the assessment" }}
    >
      {q.said ? <p role="status" className="mb-3 p-3">{q.said}</p> : null}
      <div data-titled="">
        <DetailPanel inline open={opened} summary={{ title: "", stats: [] }} />
      </div>
    </Screen>
  );
}
