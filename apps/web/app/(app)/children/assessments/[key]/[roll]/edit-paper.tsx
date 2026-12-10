import { notFound } from "next/navigation";
import Link from "@/components/link";
import { EmptyState } from "@/components/empty-state";
import { FilterBar, type Filter } from "@/components/filter-bar";
import { Notice, Panel } from "@/components/parts";
import { StatusChip, type State } from "@/components/status-chip";
import type { Session } from "@/lib/auth";
import { sql } from "@/lib/db";
import { EngineDown, engineGet } from "@/lib/engine";
import { staffList } from "@/lib/queries";
import { childNames } from "@/lib/queries-children";
import { sees, seesSheet } from "@/lib/reach";
import { paperHref } from "@/lib/assessment-ui";
import { AfterChange } from "./after-change";
import { Land, LandOnTitle } from "./land";
import { inWords, KIND_WORDS, many, type Others } from "./others";
import { Printed, type Q, type Review } from "./printed";
import { QuestionGroups } from "./question-groups";
import { RemoveForm } from "./remove-form";
import { addToThisPaper, approveThisPaper } from "./actions";
import { ActionButton } from "@/components/ui/action";

// A copy before it prints, on the paper screen: its questions by skill and level, each drawn as it prints with a tick to remove it (one bar,
// one edit), the bank's dropdowns to add one, the same change offered to the other copies of one paper for all (ADR 0131), and the copy
// approved in the educator's name. (The old review page, moved; Nimish, 2026-10-27: "When a teacher generates an assessment, they should see
// a page where they can look at the actual questions, and that should have an add/remove button".)
// The bank's dropdowns write their choice into this screen's own address under an `e` prefix, so they never meet the paper's own.

type Bank = { topics: { code: string; name: string }[]; skills: { code: string; name: string }[]; levels: { code: string }[]; kinds: { code: string; words: string }[]; questions: Q[] };

const STATE: Record<Review["state"], [State, string]> = {
  waiting: ["toApprove", "waiting for approval"],
  approved: ["approved", "approved, not printed yet"],
  printed: ["leftScreen", "printed"],
  replaced: ["replaced", "replaced by a newer one"],
};

async function read<T>(path: Parameters<typeof engineGet>[0]): Promise<T | string> {
  try {
    const res = await engineGet(path);
    if (res.status === 404) notFound();
    return res.ok ? ((await res.json()) as T) : `The engine could not show this paper (${res.status}).`;
  } catch (e) {
    return e instanceof EngineDown ? e.message : "The engine could not show this paper.";
  }
}

const QR = /^CS[0-9A-F]{6}$/;
/** The engine's refusal of a paper that has left the screen, its reason before what to do (S22 state 4). */
const whyFirst = (s: string) => s.replace(/^This paper is already printed\. Make a new one to change it\. (\w)(.*)\.$/, (_, a: string, rest: string) => `This paper is already printed: ${a.toLowerCase()}${rest}. Make a new one to change it.`);
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
const short = (s: string) => (s.length > 70 ? `${s.slice(0, 68)}…` : s);

/** The other copies of this paper for all that this person sees, and the change; none when this copy is not an edit's, or the engine is away. */
async function readOthers(qr: string, me: Session): Promise<Others | null> {
  try {
    const res = await engineGet(`/paper/${qr}/others`);
    if (!res.ok) return null;
    const o = (await res.json()) as Others;
    const seen = new Set((await sql<{ qr: string }[]>`select qr_code as qr from sheet_instance where qr_code = any(${o.copies.map((c) => c.qr)}) and ${seesSheet(me, sql`id`)}`).map((r) => r.qr));
    return { ...o, copies: o.copies.filter((c) => seen.has(c.qr)) };
  } catch (e) {
    if (e instanceof EngineDown) return null;
    throw e;
  }
}

/** What this copy's own edit was, in the notice's words. */
function ChangedWords({ o, r }: { o: Others; r: Review }) {
  const { change } = o;
  const did = change.added.length ? `Added ${inWords(change.questions[0]?.text ?? "a question")} as question ${change.at}:` : `Removed ${many(change.removed.length, "question")}:`;
  return (
    <>
      <b>{did}</b> the paper now holds {r.questions.length}. New code {r.qr}.
      <span className="block">
        {change.uncovered.map((g) => `${g} now has no question. `).join("")}
        {change.withdrew_approval ? "Its approval was withdrawn: it waits for approval again." : "It waits for approval."}
      </span>
    </>
  );
}

/** The engine did not answer a click: slow, the change may still be made, so the page never says nothing changed (ADR 0131 decision 8). */
function Unsure({ how, what, again }: { how: string; what: string; again: string }) {
  const others = what === "others";
  return (
    <Notice tone={how === "slow" ? "bamboo" : "terracotta"} alert>
      <b>{how === "slow" ? "The engine is taking longer than usual." : "The engine is not answering."}</b>{" "}
      {how === "slow"
        ? `The change${others ? " to the others" : ""} may still be made. This page has not had its answer, so it does not say nothing changed.`
        : `Your change${others ? " to the others" : ""} was not confirmed. Read ${others ? "the copies" : "the paper"} again in a few minutes; if ${others ? "they are" : "it is"} unchanged, ask again.`}
      <span className="mt-[var(--space-1)] block"><Link href={again} className="btn secondary" data-read-again="">{others ? "Read the copies again" : "Read the paper again"}</Link></span>
    </Notice>
  );
}

type Props = {
  me: Session;
  qr: string;
  assessment: string;
  roll: string;
  /** The child as a sentence names them. */
  child: string;
  /** The child holds two copies of this assessment, so every address here names the copy. */
  twin: boolean;
  /** How many copies of this assessment there are, this one among them. */
  copies: number;
  sp: Record<string, string | string[] | undefined>;
};

export async function EditPaper({ me, qr, assessment, roll, child, twin, copies, sp }: Props) {
  const at = paperHref(assessment, roll);
  const copy: Record<string, string> = twin ? { copy: qr } : {};
  const href = (q: Record<string, string>) => {
    const s = new URLSearchParams({ ...copy, ...q }).toString();
    return s ? `${at}?${s}` : at;
  };
  const [topic, skill, level, kind, pick] = ["etopic", "eskill", "elevel", "ekind", "eq"].map((k) => one(sp[k]));
  const live = await read<Review>(`/paper/${qr}/review`);
  if (typeof live === "string") return <p className="note">{live}</p>;
  const mine = live.changed_by === me.email;
  // the copy they were looking at, replaced by this one while they chose: shown once more, with nothing on it to press (S22 state 5)
  const lostRace = /changed since/.test(one(sp.error) ?? "");
  const old = lostRace ? one(sp.old) : undefined;
  const before = old && QR.test(old) && !mine && (await sees(me, [{ qr: old }])) ? await read<Review>(`/paper/${old}/review`) : null;
  const r = before && typeof before !== "string" && before.newer === qr ? before : live;
  const editable = !r.why_not;
  const query = new URLSearchParams(Object.entries({ topic, skill, level, kind }).filter((e): e is [string, string] => !!e[1]));
  const bank = editable ? await read<Bank>(`/paper/${qr}/bank?${query}`) : null;
  const b = typeof bank === "string" || !bank ? null : bank;
  const valid = <T,>(v: string | undefined, rows: T[] | undefined, key: (t: T) => string) => (v && rows?.some((x) => key(x) === v) ? v : undefined);
  const chosen = b?.questions.find((x) => x.id === pick);
  const filters: Filter[] = b
    ? [
        { name: "etopic", label: "Topic", all: "Choose a topic", value: valid(topic, b.topics, (t) => t.code), options: b.topics.map((t) => [t.code, t.name] as const) },
        ...(topic ? [{ name: "eskill", label: "Skill", all: "Choose a skill", value: valid(skill, b.skills, (s) => s.code), options: b.skills.map((s) => [s.code, s.name] as const) }] : []),
        ...(skill ? [{ name: "elevel", label: "Level", all: "Choose a level", value: valid(level, b.levels, (l) => l.code), options: b.levels.map((l) => [l.code, l.code] as const) }] : []),
        ...(level && b.kinds.length > 1 ? [{ name: "ekind", label: "Kind of question", all: "Any kind", value: valid(kind, b.kinds, (k) => k.code), options: b.kinds.map((k) => [k.code, k.words] as const) }] : []),
        ...(level
          ? [{ name: "eq", label: "Question", all: b.questions.length ? "Choose a question" : "None left at this level", value: chosen?.id, options: b.questions.map((x) => [x.id, short(x.text) + (x.days != null ? ` · given ${x.days} ${x.days === 1 ? "day" : "days"} ago` : "")] as const) }]
          : []),
      ]
    : [];
  const n = r.questions.length;
  const [done, error, unsure, what, lost] = ["done", "error", "unsure", "what", "lost"].map((k) => one(sp[k]));
  const edited = done === "remove" || done === "add" || done === "others" || (!!unsure && what === "others");
  const o = edited ? await readOthers(qr, me) : null;
  const asking = !!o?.copies.length && !unsure && !one(sp.later);
  const names = o?.copies.length ? await childNames(o.copies.map((c) => c.child_id), me.email) : new Map<string, string>();
  const kindWords = KIND_WORDS[r.kind] ?? "paper";
  const changedBy = lostRace ? ((await staffList()).find((x) => x.email === live.changed_by)?.name ?? "someone else") : "";
  // a click with no answer, read again and clicked once more: what "changed since" is their own earlier change
  const ownEarlier = lostRace && mine;
  // what the page last said, so that focus lands on it once and only when it is new
  const focus = [qr, done, error, unsure, lost, one(sp.later)].join("|");
  const hidden = (extra: Record<string, string> = {}) =>
    Object.entries({ qr: r.qr, key: assessment, roll, ...copy, ...extra }).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);
  const ofAll = o && one(sp.later) === undefined && !o.copies.length && copies > 1 && r.kind !== "custom";
  // the answer about the others has a notice of its own, and focus is on that one
  const theirs = !!unsure || (asking && (!!lost || o!.copies.some((c) => c.was)));
  const notice = edited ? (
    <Notice tone="neem">
      {o ? <ChangedWords o={o} r={r} /> : `${done === "add" ? "Added" : "Removed"}: the paper now holds ${many(n, "question")}. It waits for approval.`}
      {ofAll ? <span className="block">Each child in this {kindWords} had a paper of their own, so no other copy is changed.</span> : null}
    </Notice>
  ) : done === "approved" ? (
    <Notice tone="neem">Approved in your name: it may be printed now.</Notice>
  ) : ownEarlier ? (
    <Notice tone="bamboo" alert>
      <b>Your own earlier change to this paper was made:</b> it holds {many(n, "question")} now, and its code is {r.qr}. This click {what === "add" ? "added" : "removed"} nothing more.
    </Notice>
  ) : error ? (
    <Notice tone="terracotta" alert>
      {what === "remove" ? <b>Nothing was removed. </b> : what === "add" ? <b>Nothing was added. </b> : null}
      {lostRace ? <>This paper was changed by {changedBy} while you were choosing. <Link href={href({})}>Open the newer copy</Link> and {what === "remove" ? "tick" : "choose"} again.</> : whyFirst(error)}
    </Notice>
  ) : null;

  return (
    <section aria-label="Questions on this paper" className="mb-6 grid grid-cols-[minmax(0,1fr)] gap-[var(--space-2)]">
      <div data-summary className="flex flex-wrap items-center gap-3 text-[length:var(--text-label)]">
        <StatusChip state={STATE[r.state][0]} words={STATE[r.state][1]} />
        <span data-count-questions={n}>{many(n, "question")}</span>
        <span className="b-muted">{`${r.covers.length ? many(r.covers.length, "skill and level", "skills and levels") : "no skill or level"} · the fewest a paper keeps is ${r.min}, the most ${r.max}`}</span>
        {r.state === "waiting" && editable ? (
          <form action={approveThisPaper} className="max-md:w-full">
            {hidden()}
            <ActionButton kind="sign" className="b-act max-md:w-full" data-approve-paper="">{`Approve this ${kindWords}`}</ActionButton>
          </form>
        ) : null}
      </div>
      {notice ? (theirs ? notice : <Land on={focus}>{notice}</Land>) : Object.keys(sp).length === 0 ? <LandOnTitle /> : null}
      {unsure ? <Land on={focus}><Unsure how={unsure} what={what ?? ""} again={href(what === "others" ? { done: "others", earlier: "1" } : {})} /></Land> : null}
      {r.why_not && !error ? <Notice tone="terracotta">{r.why_not}</Notice> : null}
      {r.state === "approved" && editable ? (
        <p className="note">Approved by {(await staffList()).find((x) => x.email === r.approved_by)?.name ?? r.approved_by}. Changing it withdraws the approval: it then waits for approval again.</p>
      ) : null}
      <div className={asking ? "grid grid-cols-[minmax(0,1fr)] items-start gap-[var(--space-3)] xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]" : undefined}>
        {asking && o ? (
          <div className="xl:col-start-2 xl:row-start-1">
            <AfterChange o={o} names={names} child={child} kind={r.kind} assessment={assessment} lost={lost ?? ""} of={Number(one(sp.of)) || 0} earlier={!!one(sp.earlier)} hidden={hidden(one(sp.earlier) ? { earlier: "1" } : {})} notNow={href({ done: done === "add" ? "add" : "remove", later: "1" })} again={href({ done: "others", earlier: "1" })} focus={focus} />
          </div>
        ) : null}
        <div className="min-w-0 xl:row-start-1">
          {!n ? (
            <EmptyState>This paper holds no question.</EmptyState>
          ) : editable ? (
            <RemoveForm key={r.qr} parts={r.questions.map((x) => ({ id: x.id, skill: x.skill ?? x.skill_set, level: x.level }))} min={r.min} approved={r.state === "approved"} hidden={hidden()}>
              <QuestionGroups r={r} here={href({})} />
            </RemoveForm>
          ) : (
            <QuestionGroups r={r} here={href({})} />
          )}
        </div>
      </div>
      {editable && b ? (
        <section aria-label="Add a question from the bank" className="mt-6">
          <h2 className="mb-2 text-body">Add a question from the bank</h2>
          {/* a question picked step by step (topic, skill, level, kind, question): every step stays in the row, none behind More filters */}
          <FilterBar action={at} filters={filters} shown={filters.length} keep={copy} />
          {chosen ? (
            <Panel title="See it" label="The chosen question">
              <div className="text-[length:var(--text-label)]" data-item={chosen.item_key}>
                <Printed q={chosen} />
              </div>
              <p className="note mt-2">
                {chosen.skill ?? chosen.skill_set} · {chosen.level}
                {chosen.kind_words ? ` · ${chosen.kind_words}` : ""}
              </p>
              {n >= r.max ? (
                <p className="note mt-2">This paper already holds {r.max} questions, the most a paper may hold. Remove one first.</p>
              ) : (
                <form action={addToThisPaper} className="mt-3 flex flex-wrap items-center gap-2">
                  {hidden({ item_id: chosen.id })}
                  <label className="flex items-center gap-2 text-[length:var(--text-label)]">
                    Put it
                    <select name="at" defaultValue="" className="select !w-auto">
                      <option value="">at the end</option>
                      {r.questions.map((_, i) => (
                        <option key={i} value={i + 1}>{`before question ${i + 1}`}</option>
                      ))}
                    </select>
                  </label>
                  <button className="btn" type="submit" data-add-question="">Add</button>
                </form>
              )}
            </Panel>
          ) : null}
        </section>
      ) : null}
    </section>
  );
}
