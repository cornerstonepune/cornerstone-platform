"use client";

// One message template (ADR 0258): its words on the left, what a parent sees on the right, filled with a sample and redrawn as the words
// change. The placeholders it may use are listed under the words; pressing one puts it where the cursor is. Only a founder saves.
import { useRef, useState, useTransition } from "react";
import { Notice } from "@/components/parts";
import { Button } from "@/components/ui/button";
import { fill, problems, type Template } from "@/lib/template-words";
import { saveWords, type Saved } from "./actions";

export function TemplateEditor({ t, owner }: { t: Template; owner: boolean }) {
  const [subject, setSubject] = useState(t.subject ?? "");
  const [body, setBody] = useState(t.body);
  const [said, setSaid] = useState<Saved | null>(null);
  const [busy, start] = useTransition();
  const area = useRef<HTMLTextAreaElement>(null);
  const email = t.channel === "email";
  const who = t.to === "Staff" ? "a staff member" : "a parent";
  const wrong = problems(t, email ? subject : null, body);
  const changed = body !== t.body || (email && subject !== (t.subject ?? ""));
  const put = (name: string) => {
    const a = area.current;
    const at = a ? a.selectionStart : body.length;
    setBody(`${body.slice(0, at)}{${name}}${body.slice(a ? a.selectionEnd : at)}`);
    requestAnimationFrame(() => a?.focus());
  };
  const id = `tpl-${t.key.replace(/\W/g, "-")}`;
  return (
    <div className="grid gap-[var(--space-4)] lg:grid-cols-2" data-template={t.key}>
      <div className="grid content-start gap-[var(--space-2)]">
        {email ? (
          <div className="b-field">
            <label htmlFor={`${id}-subject`}>Subject</label>
            <input id={`${id}-subject`} value={subject} onChange={(e) => setSubject(e.target.value)} readOnly={!owner} maxLength={200} />
          </div>
        ) : null}
        <div className="b-field">
          <label htmlFor={`${id}-body`}>Words</label>
          <textarea id={`${id}-body`} ref={area} rows={8} value={body} onChange={(e) => setBody(e.target.value)} readOnly={!owner} maxLength={2000} />
        </div>
        <div className="flex flex-wrap items-center gap-[var(--space-1)] text-[length:var(--text-label)]" aria-label="What it can fill in">
          <span className="text-[var(--ink-muted)]">Fills in:</span>
          {Object.entries(t.fills).map(([k, what]) => (
            <button key={k} type="button" className="b-svc" title={what} onClick={() => put(k)} disabled={!owner}>
              {`{${k}}`}
              {t.needs.includes(k) ? " ·needed" : ""}
            </button>
          ))}
        </div>
        {wrong.length && changed ? <Notice tone="terracotta">{wrong.join(" ")}</Notice> : null}
        {said ? <Notice tone={said.ok ? "neem" : "terracotta"}>{said.said}</Notice> : null}
        {owner ? (
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <Button type="button" disabled={!changed || wrong.length > 0 || busy} onClick={() => start(async () => setSaid(await saveWords(t.key, email ? subject : null, body)))}>
              {busy ? "Saving…" : "Save the words"}
            </Button>
            <Button type="button" variant="outline" disabled={!changed || busy} onClick={() => (setSubject(t.subject ?? ""), setBody(t.body), setSaid(null))}>
              Undo changes
            </Button>
          </div>
        ) : (
          <p className="m-0 text-[length:var(--text-label)] text-[var(--ink-muted)]">Only a founder (Owner) changes these words.</p>
        )}
      </div>
      <figure className="m-0 grid content-start gap-[var(--space-1)]" aria-label={`What ${who} sees: ${t.label}`}>
        <figcaption className="text-[length:var(--text-label)] text-[var(--ink-muted)]">What {who} sees, with sample details</figcaption>
        <div className="grid gap-[var(--space-2)] rounded-[var(--radius-control)] bg-[var(--surface)] p-[var(--space-3)]" data-preview="">
          {email ? <p className="m-0 font-semibold">{fill(subject, t.sample)}</p> : null}
          <p className="m-0 whitespace-pre-wrap break-words">{fill(body, t.sample)}</p>
        </div>
      </figure>
    </div>
  );
}
