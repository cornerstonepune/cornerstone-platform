"use client";
// One part of the note for the parent: its bullets, a way to type over them, and a line to ask for a change in words
// (ADR 0182 item 5). Both go to the engine, which holds the new words to the facts; a refusal says why and the words stay.
import { Fragment, useState } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { editNote, rewriteNote, type Said } from "./note-actions";

const SAID = "text-label text-[color:var(--state-wait)]";

function Send({ words, busy }: { words: string; busy: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="outline" size="sm" icon="send" disabled={pending}>
      {pending ? busy : words}
    </Button>
  );
}

const why = (s: Said) => [...(s.problems ?? []), ...(s.error ? [s.error] : [])];

export function NotePart(p: {
  part: string;
  head: string;
  bullets: string[];
  name: string;
  keyOf: string;
  child: string;
  note: string;
  /** an approved note, or one gone out of date, is not changed here */
  editable: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(p.bullets.join("\n"));
  const [ask, setAsk] = useState("");
  const [edit, setEdit] = useState<Said>({});
  const [rewrite, setRewrite] = useState<Said>({});
  const ids = (
    <>
      <input type="hidden" name="key" value={p.keyOf} />
      <input type="hidden" name="child_id" value={p.child} />
      <input type="hidden" name="note_id" value={p.note} />
      <input type="hidden" name="part" value={p.part} />
      <input type="hidden" name="name" value={p.name} />
    </>
  );
  return (
    <section className="grid gap-[var(--space-2)]" aria-label={p.head}>
      <div className="flex flex-wrap items-center justify-between gap-[var(--space-2)]">
        <h3>{p.head}</h3>
        {p.editable && !open ? (
          <Button type="button" variant="ghost" size="sm" icon="correct" data-note-edit={p.part} onClick={() => { setText(p.bullets.join("\n")); setEdit({}); setOpen(true); }}>
            Edit
          </Button>
        ) : null}
      </div>
      <ul data-note-part={p.part} className="grid list-disc gap-[var(--space-1)] pl-[var(--space-4)]">
        {p.bullets.map((b, i) => (
          <Fragment key={i}>
            <li>{b}</li>{" "}
          </Fragment>
        ))}
      </ul>
      {open ? (
        <form
          data-note-form
          className="b-field"
          action={async (fd) => {
            const r = await editNote({}, fd);
            setEdit(r);
            if (r.ok) setOpen(false);
          }}
        >
          {ids}
          <label htmlFor={`edit-${p.part}`}>One bullet a line. The words are held to {p.name}&apos;s answers.</label>
          <textarea id={`edit-${p.part}`} name={p.part} rows={Math.max(3, p.bullets.length + 1)} value={text} onChange={(e) => setText(e.target.value)} />
          {why(edit).map((w) => (
            <p key={w} data-note-refused role="alert" className={SAID}>{w}</p>
          ))}
          <div className="flex gap-[var(--space-2)]">
            <Button type="submit" size="sm" icon="confirm" data-note-save>Save</Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => { setOpen(false); setEdit({}); }}>Cancel</Button>
          </div>
        </form>
      ) : null}
      {p.editable ? (
        <form
          data-rewrite={p.part}
          className="b-field"
          action={async (fd) => {
            const r = await rewriteNote({}, fd);
            setRewrite(r);
            if (r.ok) setAsk("");
          }}
        >
          <label htmlFor={`ask-${p.part}`}>What should change?</label>
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <input id={`ask-${p.part}`} name="ask" value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="For example: simpler words" maxLength={1000} className="min-w-0 flex-1" />
            <Send words="Ask for a change" busy="Rewriting…" />
          </div>
          {ids}
          {why(rewrite).map((w) => (
            <p key={w} data-rewrite-refused role="alert" className={SAID}>{w} The words are as they were.</p>
          ))}
        </form>
      ) : null}
    </section>
  );
}
