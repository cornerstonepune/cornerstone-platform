"use client";

// Write a message to parents (ADR 0241): the words with a small toolbar (bold, italic, list, link), one PDF or picture, the ways it goes,
// who it is for (each choice narrows; the count of families, emails and WhatsApp numbers follows every pick), and a preview of exactly what
// a parent sees, by way. Keeping it makes a draft; the test and the approval are on the draft's row below.
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Notice } from "@/components/parts";
import { ActionButton } from "@/components/ui/action";
import { Button } from "@/components/ui/button";
import { reachFor, saveDraft, type Reach } from "./actions";
import type { Choices } from "./data";
import { EmailWords, WhatsAppWords, toWhatsApp, whatsAppWarnings, type Audience } from "./format";

const WAYS = [
  { id: "home", label: "Home page", says: "On each family's Home page for 30 days" },
  { id: "email", label: "Email", says: "From admin@, to both parents" },
  { id: "whatsapp", label: "WhatsApp", says: "To one parent a family; Meta approves the words first" },
] as const;

export function Composer({ choices, number }: { choices: Choices; number: string }) {
  const router = useRouter();
  const words = useRef<HTMLTextAreaElement>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [link, setLink] = useState("");
  const [file, setFile] = useState<string | null>(null);
  const [ways, setWays] = useState<string[]>(["home", "email", "whatsapp"]);
  const [a, setA] = useState<Audience>({ email_parents: "both", whatsapp_parents: "one" });
  const [reach, setReach] = useState<Reach | null>(null);
  const [view, setView] = useState<"whatsapp" | "email" | "home">("whatsapp");
  const [said, setSaid] = useState<{ ok: boolean; said: string } | null>(null);
  const [busy, start] = useTransition();

  useEffect(() => {
    let live = true;
    reachFor(a).then((r) => live && setReach(r)).catch(() => live && setReach(null));
    return () => {
      live = false;
    };
  }, [a]);

  const pick = (k: "grades" | "campuses" | "classes", id: string) =>
    setA((x) => {
      const now = x[k] ?? [];
      return { ...x, [k]: now.includes(id) ? now.filter((v) => v !== id) : [...now, id] };
    });
  const mark = (before: string, after = before, line = false) => {
    const t = words.current;
    if (!t) return;
    const [s, e] = [t.selectionStart, t.selectionEnd];
    const chosen = body.slice(s, e) || (line ? "" : "words");
    const next = line ? `${body.slice(0, s)}${s && body[s - 1] !== "\n" ? "\n" : ""}${before}${chosen}${body.slice(e)}` : `${body.slice(0, s)}${before}${chosen}${after}${body.slice(e)}`;
    setBody(next);
    requestAnimationFrame(() => t.focus());
  };
  const has = (w: string) => ways.includes(w);
  const waOver = reach && has("whatsapp") && reach.phones > reach.whatsapp_left;
  const warn = has("whatsapp") ? whatsAppWarnings(body, Boolean(file)) : [];

  const keep = (f: FormData) =>
    start(async () => {
      f.set("audience", JSON.stringify(a));
      const r = await saveDraft(f);
      setSaid(r);
      if (r.ok) router.push(`/messages?draft=${r.id}#drafts`);
    });

  return (
    <form action={keep} className="grid gap-[var(--space-4)] lg:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="grid content-start gap-[var(--space-4)]">
        <fieldset className="grid gap-[var(--space-2)] border-0 p-0">
          <legend className="sr-only">Write</legend>
          <div className="b-field">
            <label htmlFor="msg-title">Title</label>
            <input id="msg-title" name="title" maxLength={60} required value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="b-field">
            <label htmlFor="msg-words">Message</label>
            <div role="toolbar" aria-label="Format" className="flex flex-wrap gap-[var(--space-1)]">
              <Button type="button" variant="outline" onClick={() => mark("**")} aria-label="Bold">
                <strong>B</strong>
              </Button>
              <Button type="button" variant="outline" onClick={() => mark("_")} aria-label="Italic">
                <em>I</em>
              </Button>
              <Button type="button" variant="outline" onClick={() => mark("- ", "", true)}>
                List
              </Button>
              <Button type="button" variant="outline" onClick={() => mark("[", "](https://)")}>
                Link
              </Button>
            </div>
            <textarea ref={words} id="msg-words" name="words" maxLength={1000} rows={9} required value={body} onChange={(e) => setBody(e.target.value)} className="py-[var(--space-2)]" />
            <span className="text-[length:var(--text-label)] text-[var(--ink-muted)]">
              {body.length} of 1,000 characters. **bold**, _italic_, a line starting “- ” is a list.
            </span>
          </div>
          <div className="b-field">
            <label htmlFor="msg-link">Link (optional): a “Read more” button</label>
            <input id="msg-link" name="link" type="url" pattern="https://.*" placeholder="https://" value={link} onChange={(e) => setLink(e.target.value)} />
          </div>
          <div className="b-field">
            <label htmlFor="msg-file">Attachment (optional): one PDF, JPG or PNG, up to 4 MB</label>
            <input id="msg-file" name="file" type="file" accept=".pdf,.jpg,.jpeg,.png" className="py-[var(--space-1)]" onChange={(e) => setFile(e.target.files?.[0]?.name ?? null)} />
          </div>
        </fieldset>

        <fieldset className="m-0 flex flex-wrap gap-[var(--space-2)] border-0 p-0">
          <legend className="mb-[var(--space-1)] text-[length:var(--text-label)]">Send by</legend>
          {WAYS.map((w) => (
            <label key={w.id} className="b-chip-radio" title={w.says}>
              <input type="checkbox" name="way" value={w.id} checked={has(w.id)} onChange={() => setWays((x) => (x.includes(w.id) ? x.filter((y) => y !== w.id) : [...x, w.id]))} />
              {w.label}
            </label>
          ))}
        </fieldset>

        <fieldset className="grid gap-[var(--space-2)] border-0 p-0">
          <legend className="mb-[var(--space-1)] text-[length:var(--text-label)]">Who gets it (nothing picked in a row: everyone)</legend>
          <Row label="Grade">
            {choices.grades.map((g) => (
              <Pick key={g.id} on={(a.grades ?? []).includes(g.id)} toggle={() => pick("grades", g.id)} label={g.name} n={g.families} />
            ))}
          </Row>
          <Row label="Campus">
            {choices.campuses.map((g) => (
              <Pick key={g.id} on={(a.campuses ?? []).includes(g.id)} toggle={() => pick("campuses", g.id)} label={g.name} n={g.families} />
            ))}
          </Row>
          <Row label="Class">
            {choices.classes.map((g) => (
              <Pick key={g.id} on={(a.classes ?? []).includes(g.id)} toggle={() => pick("classes", g.id)} label={g.name} n={g.families} />
            ))}
          </Row>
          <Row label="Fees">
            {(
              [
                [null, "Any"],
                ["overdue", "Something overdue"],
                ["clear", "Nothing overdue"],
              ] as const
            ).map(([v, l]) => (
              <Pick key={l} radio on={(a.fees ?? null) === v} toggle={() => setA((x) => ({ ...x, fees: v }))} label={l} />
            ))}
          </Row>
          <Row label="Email to">
            <Pick radio on={a.email_parents !== "one"} toggle={() => setA((x) => ({ ...x, email_parents: "both" }))} label="Both parents" />
            <Pick radio on={a.email_parents === "one"} toggle={() => setA((x) => ({ ...x, email_parents: "one" }))} label="One a family" />
          </Row>
          <Row label="WhatsApp to">
            <Pick radio on={a.whatsapp_parents !== "both"} toggle={() => setA((x) => ({ ...x, whatsapp_parents: "one" }))} label="One a family" />
            <Pick radio on={a.whatsapp_parents === "both"} toggle={() => setA((x) => ({ ...x, whatsapp_parents: "both" }))} label="Both parents" />
          </Row>
        </fieldset>
      </div>

      <aside aria-label="Who it reaches and what they see" className="grid content-start gap-[var(--space-3)]">
        <dl className="m-0 grid grid-cols-3 gap-[var(--space-2)]" data-reach>
          <Fact n={reach?.families} words="families" />
          <Fact n={has("email") ? reach?.emails : 0} words="emails" />
          <Fact n={has("whatsapp") ? reach?.phones : 0} words="WhatsApp" />
        </dl>
        {reach && has("whatsapp") ? (
          <Notice tone={waOver ? "terracotta" : "neem"}>
            {waOver
              ? `${reach.phones} WhatsApp messages, but only ${reach.whatsapp_left} new chats are left in Meta's 24 hours. Send to fewer families, or wait.`
              : `${reach.whatsapp_left} new WhatsApp chats left in Meta's 24 hours (250 until the school is verified).`}
          </Notice>
        ) : null}
        {reach?.no_address ? <Notice tone="bamboo">{reach.no_address} families have no email or phone: they see it on their Home page only.</Notice> : null}
        <div role="tablist" aria-label="Preview" className="flex gap-[var(--space-1)]">
          {(["whatsapp", "email", "home"] as const).map((v) => (
            <Button key={v} type="button" role="tab" aria-selected={view === v} variant={view === v ? "default" : "outline"} onClick={() => setView(v)}>
              {v === "whatsapp" ? "WhatsApp" : v === "email" ? "Email" : "Home page"}
            </Button>
          ))}
        </div>
        <div role="tabpanel" aria-label={`${view} preview`} className="rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--surface)] p-[var(--space-3)] text-[length:var(--text-body)]">
          {view === "whatsapp" ? (
            <>
              <p className="m-0 mb-[var(--space-2)] text-center text-[length:var(--text-label)] text-[var(--ink-muted)]">{number}</p>
              <div className="rounded-[var(--radius-control)] bg-[var(--ground)] p-[var(--space-2)]">
                {file ? <p className="m-0 mb-[var(--space-1)] text-[var(--ink-muted)]">📎 {file}</p> : <p className="m-0 mb-[var(--space-1)] font-semibold">{title || "Title"}</p>}
                <WhatsAppWords text={(file ? `*${title || "Title"}*\n\n` : "") + (toWhatsApp(body) || "Your message")} />
                <p className="m-0 mt-[var(--space-2)] text-[length:var(--text-label)] text-[var(--ink-muted)]">Cornerstone School</p>
                {link ? <p className="m-0 mt-[var(--space-2)] border-t border-[var(--line)] pt-[var(--space-1)] text-center text-[var(--link)]">Read more</p> : null}
              </div>
              {warn.length ? <ul className="m-0 mt-[var(--space-2)] pl-[var(--space-4)] text-[length:var(--text-label)] text-[var(--ink-muted)]">{warn.map((w) => <li key={w}>{w}</li>)}</ul> : null}
            </>
          ) : view === "email" ? (
            <>
              <p className="m-0 text-[length:var(--text-label)] text-[var(--ink-muted)]">From admin@cornerstoneschool.in{file ? ` · 📎 ${file}` : ""}</p>
              <p className="m-0 mb-[var(--space-2)] text-[length:var(--text-lead)] font-semibold">{title || "Title"}</p>
              <EmailWords md={body || "Your message"} />
              {link ? <p className="m-0 mt-[var(--space-2)]"><a href={link}>Read more</a></p> : null}
            </>
          ) : (
            <>
              <p className="m-0 font-semibold">{title || "Title"}</p>
              <p className="m-0 whitespace-pre-line">{body || "Your message"}</p>
            </>
          )}
        </div>
        {said ? <Notice tone={said.ok ? "neem" : "terracotta"} alert={!said.ok}>{said.said}</Notice> : null}
        <div>
          <ActionButton kind="make" primary type="submit" disabled={busy || !ways.length || Boolean(waOver)}>
            {busy ? "Keeping…" : "Keep as a draft"}
          </ActionButton>
        </div>
        <p className="m-0 text-[length:var(--text-label)] text-[var(--ink-muted)]">Nothing is sent yet. Next: a test to your own phone and email, then a founder approves.</p>
      </aside>
    </form>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid items-start gap-[var(--space-2)] border-b border-[var(--line)] pb-[var(--space-2)] sm:grid-cols-[7rem_1fr]">
      <span className="pt-[var(--space-1)] text-[length:var(--text-label)] text-[var(--ink-muted)]">{label}</span>
      <div className="flex flex-wrap gap-[var(--space-1)]">{children}</div>
    </div>
  );
}

function Pick({ on, toggle, label, n, radio }: { on: boolean; toggle: () => void; label: string; n?: number; radio?: boolean }) {
  return (
    <label className="b-chip-radio">
      <input type={radio ? "radio" : "checkbox"} checked={on} onChange={toggle} className="sr-only" />
      {label}
      {n !== undefined ? <span className="b-num text-[var(--ink-muted)]">{n}</span> : null}
    </label>
  );
}

function Fact({ n, words }: { n: number | undefined; words: string }) {
  return (
    <div className="rounded-[var(--radius-card)] border border-[var(--line)] p-[var(--space-2)]">
      <dd className="m-0 text-[length:var(--text-figure)] font-semibold tabular-nums">{n === undefined ? "…" : n.toLocaleString("en-IN")}</dd>
      <dt className="text-[length:var(--text-label)] text-[var(--ink-muted)]">{words}</dt>
    </div>
  );
}
