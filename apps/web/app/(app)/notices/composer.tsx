"use client";

// Write a notice (ADR 0257: notices and messages are one page). Left: the words, with "Draft it for me" (speak, upload a voice note or
// type what it is about; AI writes the title and words, the person edits), an event's day, the Home page's last day, a file and a link.
// Right, beside it: who it is for (each pick narrows; the count follows), how it goes (Home page, Email, WhatsApp, or All), what a
// parent sees, and the one action:
// - Home page only, no file: Publish, behind a confirm that says how many families will see it (the notice door, ADR 0193);
// - anything else: kept as a draft, tested on the writer's own phone and email, then a founder approves (ADR 0243).
import { FileDrop } from "@/components/drop-zone";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState, useTransition } from "react";
import { Card } from "@/components/cards";
import { Fact } from "@/components/cue";
import { Dialog } from "@/components/dialog";
import { Notice } from "@/components/parts";
import { ActionButton } from "@/components/ui/action";
import { Button } from "@/components/ui/button";
import { Icon } from "@/lib/icons";
import { reachFor, saveDraft, type Reach } from "../messages/actions";
import type { Choices } from "../messages/data";
import { EmailWords, hasOwn, WhatsAppWords, toWhatsApp, whatsAppWarnings, type Audience } from "../messages/format";
import { familiesFor, publishNotice } from "./actions";
import { AiDraft } from "./ai-draft";

const WAYS = [
  { id: "home", label: "Home page", icon: "parent", says: "On each family's Home page, in the console" },
  { id: "email", label: "Email", icon: "email", says: "From admin@, to both parents" },
  { id: "whatsapp", label: "WhatsApp", icon: "whatsapp", says: "To one parent a family; Meta approves the words first" },
] as const;
const ALL = WAYS.map((w) => w.id as string);

export function Composer({ choices, number, forClass, forCare }: { choices: Choices; number: string; /** the class whose page sent you here: its parents are already picked */ forClass?: string; /** the month (YYYY-MM) whose daycare list sent you here: the families still to book it are already picked, by email */ forCare?: string }) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const words = useRef<HTMLTextAreaElement>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [on, setOn] = useState("");
  const [until, setUntil] = useState("");
  const [link, setLink] = useState("");
  const [file, setFile] = useState<string | null>(null);
  // a class's Home page notice goes to its whole grade, so a class that shares its grade starts on Email, which goes to that class alone
  const cls = choices.classes.find((c) => c.id === forClass);
  const shared = !!cls && choices.classes.some((c) => c.grade === cls.grade && c.id !== cls.id);
  const care = choices.care.find((m) => m.id === forCare && m.waiting);
  const [pickedWays, setWays] = useState<string[]>([shared || care ? "email" : "home"]);
  const [a, setA] = useState<Audience>({ email_parents: "both", whatsapp_parents: "one", ...(cls ? { grades: [cls.grade] } : {}), ...(cls && shared ? { classes: [cls.id] } : {}), ...(care ? { care: care.id, care_waits: true } : {}) });
  const [reach, setReach] = useState<Reach | null>(null);
  const [picked, setView] = useState<"whatsapp" | "email" | "home">("home");
  const [said, setSaid] = useState<{ ok: boolean; said: string } | null>(null);
  const [publishing, setPublishing] = useState<number | null>(null);
  const [busy, start] = useTransition();

  const own = hasOwn(body); // each parent's own name or link in the words: email alone can carry it (ADR 0300)
  const ways = own ? ["email"] : pickedWays;
  const has = (w: string) => ways.includes(w);
  const outside = has("email") || has("whatsapp");
  const view = has(picked) ? picked : ((ways[0] ?? "home") as typeof picked);
  const direct = !outside && !file && !link.trim(); // Home page only, no file, no link: publish at once, as a notice always did
  const most = direct ? 600 : 1000;
  const narrowed = Boolean(a.campuses?.length || a.classes?.length || a.fees || a.care);

  useEffect(() => {
    let live = true;
    reachFor(a)
      .then((r) => live && setReach(r))
      .catch(() => live && setReach(null));
    return () => {
      live = false;
    };
  }, [a]);

  const pick = (k: "grades" | "campuses" | "classes", id: string) =>
    setA((x) => {
      const now = x[k] ?? [];
      const off = now.includes(id);
      const next = { ...x, [k]: off ? now.filter((v) => v !== id) : [...now, id] };
      // A class left behind by an unpicked grade would narrow the notice out of sight.
      if (k === "grades" && off) next.classes = (x.classes ?? []).filter((c) => choices.classes.find((g) => g.id === c)?.grade !== id);
      return next;
    });
  const put = (what: string) => {
    const t = words.current;
    const [s, e] = t ? [t.selectionStart, t.selectionEnd] : [body.length, body.length];
    setBody(`${body.slice(0, s)}${what}${body.slice(e)}`);
    requestAnimationFrame(() => (t?.focus(), t?.setSelectionRange(s + what.length, s + what.length)));
  };
  const mark = (before: string, after = before, line = false) => {
    const t = words.current;
    if (!t) return;
    const [s, e] = [t.selectionStart, t.selectionEnd];
    const chosen = body.slice(s, e) || (line ? "" : "words");
    setBody(line ? `${body.slice(0, s)}${s && body[s - 1] !== "\n" ? "\n" : ""}${before}${chosen}${body.slice(e)}` : `${body.slice(0, s)}${before}${chosen}${after}${body.slice(e)}`);
    requestAnimationFrame(() => t.focus());
  };
  const waOver = reach && has("whatsapp") && reach.phones > reach.whatsapp_left;
  const warn = has("whatsapp") ? whatsAppWarnings(body, Boolean(file)) : [];

  const ask = async () => {
    if (!form.current?.reportValidity()) return;
    if (body.length > most) return setSaid({ ok: false, said: `Keep the words under ${most} characters.` });
    if (direct) {
      try {
        setPublishing(await familiesFor(a.grades ?? []));
      } catch {
        setSaid({ ok: false, said: "That was refused: nothing was changed." });
      }
      return;
    }
    const f = new FormData(form.current);
    f.set("audience", JSON.stringify({ ...a, ...(on ? { on } : {}), ...(until ? { until } : {}) }));
    start(async () => {
      const r = await saveDraft(f);
      setSaid(r);
      if (r.ok) router.push(`/notices?draft=${r.id}#all`);
    });
  };

  return (
    <>
      <form id="notice-form" ref={form} action={publishNotice} onSubmit={() => setPublishing(null)} className="grid gap-[var(--space-4)] lg:grid-cols-[minmax(0,1fr)_27rem]" data-notice-composer="">
        <div className="grid content-start gap-[var(--space-3)]">
          <AiDraft
            onDraft={(d) => {
              setTitle(d.title.slice(0, 60));
              setBody(d.words.slice(0, 1000));
            }}
          />
          <div className="b-field">
            <label htmlFor="notice-title">Title</label>
            <input id="notice-title" name="title" maxLength={60} required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Annual Day on Saturday, 10 January" />
          </div>
          <div className="b-field">
            <label htmlFor="notice-words">Words</label>
            <div role="toolbar" aria-label="Format" className="flex flex-wrap gap-[var(--space-1)]">
              <Button type="button" variant="outline" onClick={() => mark("**")} aria-label="Bold">
                <strong>B</strong>
              </Button>
              <Button type="button" variant="outline" onClick={() => mark("_")} aria-label="Italic">
                <em>I</em>
              </Button>
              <Button type="button" variant="outline" onClick={() => mark("- ", "", true)}>
                <Icon name="checklist" size={16} />
                List
              </Button>
              <Button type="button" variant="outline" onClick={() => mark("[", "](https://)")}>
                Add a link
              </Button>
              <Button type="button" variant="outline" onClick={() => put("{parent}")}>
                Parent’s name
              </Button>
              <Button type="button" variant="outline" onClick={() => put("{link}")}>
                Parent’s own link
              </Button>
            </div>
            <textarea ref={words} id="notice-words" name="words" maxLength={1000} rows={8} required value={body} onChange={(e) => setBody(e.target.value)} className="py-[var(--space-2)]" />
            <span className={`text-[length:var(--text-label)] ${body.length > most ? "text-[var(--state-late)]" : "text-[var(--ink-muted)]"}`}>
              {body.length} of {most.toLocaleString("en-IN")} characters
            </span>
          </div>
          <div className="grid items-start gap-[var(--space-3)] sm:grid-cols-2 [&>*]:min-w-0">
            <div className="b-field">
              <label htmlFor="notice-on">Day of the event (optional)</label>
              <input id="notice-on" name="on" type="date" value={on} onChange={(e) => setOn(e.target.value)} />
            </div>
            <div className="b-field">
              <label htmlFor="notice-until">On the Home page until (optional)</label>
              <input id="notice-until" name="until" type="date" value={until} min={on || undefined} onChange={(e) => setUntil(e.target.value)} />
            </div>
            <FileDrop id="notice-file" name="file" label="Attach a PDF or photo (optional)" hint="Up to 4 MB" accept=".pdf,.jpg,.jpeg,.png" onFile={(f) => setFile(f.name)} />
            <div className="b-field">
              <label htmlFor="notice-link">“Read more” link (optional)</label>
              <input id="notice-link" name="link" type="url" pattern="https://.*" placeholder="https://" value={link} onChange={(e) => setLink(e.target.value)} />
            </div>
          </div>
          {(a.grades ?? []).map((c) => (
            <input key={c} type="hidden" name="grade" value={c} />
          ))}
          {ways.map((w) => (
            <input key={w} type="hidden" name="way" value={w} />
          ))}
        </div>

        <Card as="aside" aria-label="Who it is for and how it goes" className="grid content-start gap-[var(--space-3)]">
          <fieldset className="grid gap-[var(--space-2)] border-0 p-0">
            <legend className="mb-[var(--space-1)] text-[length:var(--text-title-small)] font-semibold">Who it is for</legend>
            {forClass && !cls && !(a.grades ?? []).length ? <Notice tone="terracotta">That class has no family on record. As it stands this goes to the whole school: pick who it is for.</Notice> : null}
            <Row label="Grade">
              <Pick on={!(a.grades ?? []).length} toggle={() => setA((x) => ({ ...x, grades: [], classes: [] }))} label="Whole school" n={choices.total} />
              {choices.grades.map((g) => (
                <Pick key={g.id} on={(a.grades ?? []).includes(g.id)} toggle={() => pick("grades", g.id)} label={g.name} n={g.families} />
              ))}
            </Row>
            {outside ? (
              <>
                {choices.campuses.length > 1 ? (
                  <Row label="Campus">
                    {choices.campuses.map((g) => (
                      <Pick key={g.id} on={(a.campuses ?? []).includes(g.id)} toggle={() => pick("campuses", g.id)} label={g.name} n={g.families} />
                    ))}
                  </Row>
                ) : null}
                <Row label="Class">
                  {!(a.grades ?? []).length ? <span className="pt-[var(--space-1)] text-[length:var(--text-label)] text-[var(--ink-muted)]">Pick a grade to narrow by class.</span> : null}
                  {choices.classes.filter((c) => (a.grades ?? []).includes(c.grade)).map((g) => (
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
                {choices.care.length ? (
                  <Row label="Daycare">
                    <Pick radio on={!a.care} toggle={() => setA((x) => ({ ...x, care: null, care_waits: false }))} label="Anyone" />
                    {choices.care.map((m) => (
                      <Fragment key={m.id}>
                        <Pick radio on={a.care === m.id && !a.care_waits} toggle={() => setA((x) => ({ ...x, care: m.id, care_waits: false }))} label={`On ${m.name}’s list`} n={m.families} />
                        {m.waiting ? <Pick radio on={a.care === m.id && !!a.care_waits} toggle={() => setA((x) => ({ ...x, care: m.id, care_waits: true }))} label={`${m.name} not booked yet`} n={m.waiting} /> : null}
                      </Fragment>
                    ))}
                  </Row>
                ) : null}
              </>
            ) : null}
          </fieldset>

          <fieldset className="grid gap-[var(--space-2)] border-0 border-t border-[var(--line)] p-0 pt-[var(--space-2)]">
            <legend className="sr-only">How it goes</legend>
            <span className="text-[length:var(--text-title-small)] font-semibold">How it goes</span>
            <div className="flex flex-wrap gap-[var(--space-1)]" data-way-pick="">
              {WAYS.map((w) => (
                <label key={w.id} className="b-chip-radio" title={w.says}>
                  <input type="checkbox" className="sr-only" checked={has(w.id)} disabled={own && w.id !== "email"} onChange={() => setWays((x) => (x.includes(w.id) ? (x.length > 1 ? x.filter((y) => y !== w.id) : x) : [...x, w.id]))} />
                  <Icon name={w.icon} size={16} />
                  {w.label}
                </label>
              ))}
              <label className="b-chip-radio" title="Home page, email and WhatsApp">
                <input type="checkbox" className="sr-only" checked={ways.length === ALL.length} disabled={own} onChange={() => setWays(ways.length === ALL.length ? ["home"] : ALL)} />
                All
              </label>
            </div>
            {own ? <Notice tone="bamboo">Each parent gets their own name and link, so this goes by email only.</Notice> : null}
            {has("email") ? (
              <Row label="Email to">
                <Pick radio on={a.email_parents !== "one"} toggle={() => setA((x) => ({ ...x, email_parents: "both" }))} label="Both parents" />
                <Pick radio on={a.email_parents === "one"} toggle={() => setA((x) => ({ ...x, email_parents: "one" }))} label="One a family" />
              </Row>
            ) : null}
            {has("whatsapp") ? (
              <Row label="WhatsApp to">
                <Pick radio on={a.whatsapp_parents !== "both"} toggle={() => setA((x) => ({ ...x, whatsapp_parents: "one" }))} label="One a family" />
                <Pick radio on={a.whatsapp_parents === "both"} toggle={() => setA((x) => ({ ...x, whatsapp_parents: "both" }))} label="Both parents" />
              </Row>
            ) : null}
            <dl className="m-0 flex flex-wrap gap-[var(--space-4)]" data-reach="">
              <Figure n={reach?.families} words="families" />
              {has("email") ? <Figure n={reach?.emails} words="emails" /> : null}
              {has("whatsapp") ? <Figure n={reach?.phones} words="WhatsApp" /> : null}
            </dl>
            {reach && has("whatsapp") ? (
              <Notice tone={waOver ? "terracotta" : "neem"}>
                {waOver
                  ? `${reach.phones} WhatsApp messages, but only ${reach.whatsapp_left} new chats are left in Meta's 24 hours. Send to fewer families, or wait.`
                  : `${reach.whatsapp_left} new WhatsApp chats left in Meta's 24 hours.`}
              </Notice>
            ) : null}
            {has("home") && narrowed ? <Notice tone="bamboo">On the Home page it shows to every family in the grades picked; campus, class, fees and daycare narrow email and WhatsApp only.</Notice> : null}
            {reach?.no_address && outside ? <Notice tone="bamboo">{reach.no_address} families have no email or phone: they see it on their Home page only.</Notice> : null}
          </fieldset>

          <details className="border-t border-[var(--line)] pt-[var(--space-2)]" data-preview="">
            <summary className="cursor-pointer text-[length:var(--text-title-small)] font-semibold">What parents see</summary>
            <div role="tablist" aria-label="Preview" className="my-[var(--space-2)] flex gap-[var(--space-1)]">
              {(["home", "email", "whatsapp"] as const)
                .filter((v) => has(v))
                .map((v) => (
                  <Button key={v} type="button" role="tab" aria-selected={view === v} variant={view === v ? "default" : "outline"} onClick={() => setView(v)}>
                    {v === "whatsapp" ? "WhatsApp" : v === "email" ? "Email" : "Home page"}
                  </Button>
                ))}
            </div>
            <Card role="tabpanel" aria-label={`${view} preview`} className="text-[length:var(--text-body)]">
              {view === "whatsapp" ? (
                <>
                  <p className="m-0 mb-[var(--space-2)] text-center text-[length:var(--text-label)] text-[var(--ink-muted)]">{number}</p>
                  <div className="rounded-[var(--radius-control)] bg-[var(--surface)] p-[var(--space-2)]">
                    {file ? <p className="m-0 mb-[var(--space-1)] text-[var(--ink-muted)]">📎 {file}</p> : <p className="m-0 mb-[var(--space-1)] font-semibold">{title || "Title"}</p>}
                    <WhatsAppWords text={(file ? `*${title || "Title"}*\n\n` : "") + (toWhatsApp(body) || "Your words")} />
                    <p className="m-0 mt-[var(--space-2)] text-[length:var(--text-label)] text-[var(--ink-muted)]">Cornerstone School</p>
                  </div>
                  {warn.length ? (
                    <ul className="m-0 mt-[var(--space-2)] pl-[var(--space-4)] text-[length:var(--text-label)] text-[var(--ink-muted)]">
                      {warn.map((w) => (
                        <li key={w}>{w}</li>
                      ))}
                    </ul>
                  ) : null}
                </>
              ) : view === "email" ? (
                <>
                  <p className="m-0 text-[length:var(--text-label)] text-[var(--ink-muted)]">From admin@cornerstoneschool.in{file ? ` · 📎 ${file}` : ""}</p>
                  <p className="m-0 mb-[var(--space-2)] text-[length:var(--text-lead)] font-semibold">{title || "Title"}</p>
                  <EmailWords md={body || "Your words"} />
                </>
              ) : (
                <>
                  <p className="m-0 font-semibold">{title || "Title"}</p>
                  <EmailWords md={body || "Your words"} />
                  {file ? <p className="m-0 mt-[var(--space-1)] text-[var(--link)]">📎 {file}</p> : null}
                </>
              )}
            </Card>
          </details>

          {said ? (
            <Notice tone={said.ok ? "neem" : "terracotta"} alert={!said.ok}>
              {said.said}
            </Notice>
          ) : null}
          <div className="flex flex-wrap items-center gap-[var(--space-2)] border-t border-[var(--line)] pt-[var(--space-3)]">
            {direct ? (
              <ActionButton kind="send" primary type="button" onClick={ask}>
                Publish
              </ActionButton>
            ) : (
              <ActionButton kind="send" primary type="button" onClick={ask} disabled={busy || Boolean(waOver)}>
                {busy ? "Saving…" : "Save, then test"}
              </ActionButton>
            )}
            {direct ? <Fact icon="parent">On their Home page at once</Fact> : <Fact icon="to-confirm">You test it, then a founder approves</Fact>}
          </div>
        </Card>
      </form>
      <Dialog open={publishing !== null} onClose={() => setPublishing(null)} title="Publish this notice?">
        <p>{publishing === 1 ? "1 family" : `${publishing ?? 0} families`} will see this on their Home page.</p>
        <div className="mt-[var(--space-3)] flex flex-wrap gap-[var(--space-2)]">
          <ActionButton kind="send" type="submit" form="notice-form">
            Yes, publish
          </ActionButton>
          <Button type="button" variant="outline" onClick={() => setPublishing(null)}>
            Not yet
          </Button>
        </div>
      </Dialog>
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid items-start gap-[var(--space-1)] sm:grid-cols-[5.5rem_1fr]">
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

function Figure({ n, words }: { n: number | undefined; words: string }) {
  return (
    <div className="grid">
      <dd className="m-0 text-[length:var(--text-figure)] font-semibold tabular-nums">{n === undefined ? "…" : n.toLocaleString("en-IN")}</dd>
      <dt className="text-[length:var(--text-label)] text-[var(--ink-muted)]">{words}</dt>
    </div>
  );
}
