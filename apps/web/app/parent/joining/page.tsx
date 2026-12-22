import Link from "@/components/link";
import { ParentCard, ParentFrame, ParentHead, type ParentStep } from "@/components/parent-frame";
import { Notice } from "@/components/parts";
import { ActionButton, ActionLink } from "@/components/ui/action";
import { StatusChip } from "@/components/status-chip";
import { Icon } from "@/lib/icons";
import { complete, named, parentForm, type Answers, type Part, type Question, prefill } from "@/lib/joining-form";
import { parentPage } from "@/lib/parent-session";
import { parentChildren } from "../data";
import { savePart, signForm } from "./actions";
import "./joining.css";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

const REFUSED: Record<string, string> = {
  missing: "Some answers this part needs are empty. Please fill them in.",
  wrong: "One answer could not be kept as written. Please check the phone numbers and PIN code.",
  parts: "A part of the form is still to fill. Each part is listed below.",
  failed: "This could not be saved. Please try again.",
};
const WHO: Record<Part["seen"], string> = {
  everyday: "Seen by {name}'s educators, daycare and the school office, so they can keep {name} safe.",
  growing: "Seen only by {name}'s class educator, the coordinator, the special educator and the school's heads.",
  family: "Seen only by the school office and the school's heads.",
};

/** The joining form (ADR 0234), /parent/joining?child=<id>&part=<code>|sign|done: one part a page, its answers saved on
 *  Next, a bar of the parts on top; the signature after the last; "done" thanks the parent. With no part named, the list
 *  of parts with what is filled. Only for a child of the parent's own family that the school asked for. */
export default async function JoiningFormPage({ searchParams }: Props) {
  const q = await searchParams;
  const me = await parentPage();
  const kids = await parentChildren(me.id);
  const child = kids.find((k) => k.child_id === q.child)?.child_id ?? kids[0]?.child_id;
  const f = child ? await parentForm(me.id, child) : null;
  if (!child || !f || !f.asked) {
    return (
      <ParentFrame me={me} child={q.child} trail={[["Onboarding form"]]}>
        <ParentHead title="Onboarding form" cue="document" line="There is no onboarding form waiting for your family." />
        <Link href="/parent" className="underline">Back to Home</Link>
      </ParentFrame>
    );
  }
  const name = f.first;
  const parts = f.questions.parts;
  const at = parts.findIndex((p) => p.code === q.part);
  const part = at >= 0 ? parts[at] : null;
  const done = (p: Part) => complete(p, f.parts[p.code]?.answers);
  const trail: ParentStep[] = [["Onboarding form", `/parent/joining?child=${child}`], ...(part ? [[named(part.title, name)] as ParentStep] : [])];
  const refused = q.refused && REFUSED[q.refused] ? <Notice tone="terracotta" alert>{REFUSED[q.refused]}</Notice> : null;

  if (part) {
    const saved: Answers = f.parts[part.code]?.answers ?? prefill(part.code, f.held, part);
    const whens = part.questions.map((x) => x.when).filter((w): w is string => !!w && /^[a-z_]+$/.test(w));
    return (
      <ParentFrame me={me} child={child} trail={trail}>
        <ParentHead title={named(part.title, name)} cue="document" line={`Part ${at + 1} of ${parts.length}${part.optional ? ", if you like" : ""}. ${part.hint ? named(part.hint, name) : "Your answers are kept when you press Next."}`} />
        <div className="jf-steps mb-[var(--space-3)] max-w-180" aria-hidden="true">
          {parts.map((p, i) => <i key={p.code} data-done={done(p) || undefined} data-here={i === at || undefined} />)}
        </div>
        {refused}
        {/* a detail asked only when its yes/no is yes: hidden until that yes is picked (no script) */}
        <style>{whens.map((w) => `[data-when="${w}"]{display:none}form:has(input[name="${w}"][value="yes"]:checked) [data-when="${w}"]{display:grid}`).join("")}</style>
        <ParentCard title={named(part.title, name)} className="max-w-180">
          <form data-block="Form" className="b-form" action={savePart}>
            <input type="hidden" name="child" value={child} />
            <input type="hidden" name="part" value={part.code} />
            {part.questions.map((x) => <Field key={x.key} q={x} name={name} value={saved[x.key]} />)}
            <p className="jf-who">
              <Icon name="frozen" size={16} />
              <span>{named(WHO[part.seen], name)}</span>
            </p>
            <div className="flex flex-wrap items-center gap-[var(--space-3)]">
              <ActionButton kind="sign" primary>{parts[at + 1] ? `Next: ${named(parts[at + 1].title, name)}` : "Next: sign"}</ActionButton>
              <Link href={at > 0 ? `/parent/joining?child=${child}&part=${parts[at - 1].code}` : `/parent/joining?child=${child}`} className="inline-flex min-h-[var(--tap)] items-center underline">
                Back
              </Link>
            </div>
          </form>
        </ParentCard>
      </ParentFrame>
    );
  }

  if (q.part === "done") {
    return (
      <ParentFrame me={me} child={child} trail={trail}>
        <ParentHead title="Thank you" cue="document" line={`${name}'s onboarding form is with the school. You can change an answer here at any time; the school sees every change.`} />
        <Link href="/parent" className="underline">Back to Home</Link>
      </ParentFrame>
    );
  }

  const left = parts.filter((p) => !p.optional && !done(p));
  const signing = q.part === "sign";
  return (
    <ParentFrame me={me} child={child} trail={trail}>
      <ParentHead
        title={`${name}'s onboarding form`}
        cue="document"
        line={f.signedAt ? `Signed by ${f.signedName}. You can still change an answer; the school sees every change.` : `Health, emergency contacts and a little about ${name}, so the school is ready for ${name}. About 10 minutes; you can stop and come back.`}
      />
      {refused}
      <div className="grid max-w-180 gap-[var(--space-3)]">
        <ParentCard title="The parts">
          <ul className="jf-parts">
            {parts.map((p) => (
              <li key={p.code}>
                {done(p) ? <StatusChip state="approved" words="filled" compact /> : p.optional ? <StatusChip state="notYet" words="if you like" compact /> : <StatusChip state="waiting" words="to fill" compact />}
                <Link href={`/parent/joining?child=${child}&part=${p.code}`} className="underline">{named(p.title, name)}</Link>
                <span className="jf-sp" />
                <span className="jf-hint">{p.minutes ? `${p.minutes} min` : null}</span>
              </li>
            ))}
          </ul>
          {!signing && left.length ? <ActionLink kind="sign" primary href={`/parent/joining?child=${child}&part=${left[0].code}`}>{Object.keys(f.parts).length ? "Continue" : "Start"}</ActionLink> : null}
        </ParentCard>
        {left.length === 0 && !f.signedAt ? (
          <ParentCard title="Sign" cue="notes">
            <form data-block="Form" className="b-form" action={signForm}>
              <input type="hidden" name="child" value={child} />
              <p>{named(f.questions.declaration, name)}</p>
              <div className="b-field">
                <label htmlFor="jf-name">Your full name, as your signature</label>
                <input id="jf-name" name="name" required maxLength={120} autoComplete="name" />
              </div>
              <ActionButton kind="sign" primary>Sign and send</ActionButton>
            </form>
          </ParentCard>
        ) : null}
      </div>
    </ParentFrame>
  );
}

/** One question, by its kind: yes/no and a choice as big buttons, a list as ticks, the rest as a box for words. */
function Field({ q, name, value }: { q: Question; name: string; value: Answers[string] | undefined }) {
  const id = `jf-${q.key}`;
  const label = named(q.label, name);
  const hint = q.hint ? <span className="jf-hint">{named(q.hint, name)}</span> : null;
  const needed = Boolean(q.required) && !q.when;
  if (q.kind === "yesno" || q.kind === "choice" || q.kind === "multi") {
    const opts = q.kind === "yesno" ? [["yes", "Yes"], ["no", "No"]] : (q.options ?? []).map((o) => [o, o]);
    const on = (v: string) => (q.kind === "yesno" ? (value === true && v === "yes") || (value === false && v === "no") : Array.isArray(value) ? value.includes(v) : value === v);
    return (
      <fieldset className="jf-q" data-when={q.when}>
        <legend className="jf-l">
          {label} {hint}
        </legend>
        <div className={`jf-pick${q.kind === "yesno" ? " jf-yn" : ""}`}>
          {opts.map(([v, words]) => (
            <label key={v}>
              <input type={q.kind === "multi" ? "checkbox" : "radio"} name={q.key} value={v} defaultChecked={on(v)} required={needed && q.kind !== "multi" ? true : undefined} />
              {words}
            </label>
          ))}
        </div>
      </fieldset>
    );
  }
  const text = typeof value === "string" ? value : "";
  return (
    <div className="b-field jf-q" data-when={q.when}>
      <label htmlFor={id} className="jf-l">
        {label} {hint}
      </label>
      {q.kind === "long" ? (
        <textarea id={id} name={q.key} rows={3} maxLength={2000} defaultValue={text} required={needed || undefined} />
      ) : (
        <input
          id={id}
          name={q.key}
          defaultValue={text}
          maxLength={200}
          required={needed || undefined}
          type={q.kind === "phone" ? "tel" : q.kind === "email" ? "email" : "text"}
          inputMode={q.kind === "phone" || q.kind === "pin" ? "numeric" : undefined}
          pattern={q.kind === "pin" ? "[1-9][0-9]{5}" : undefined}
        />
      )}
    </div>
  );
}
