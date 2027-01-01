// The words of a message to parents (ADR 0243): a little Markdown, as the engine reads it (packages/engine/engine/family/messages.py).
// **bold**, _italic_, "- " and "1. " lists, [words](https://…) links. Here: the preview of the email and of the WhatsApp message, and
// who a message is for as the database's door takes it.
import { Fragment, type ReactNode } from "react";

export type Audience = {
  grades?: string[];
  campuses?: string[];
  classes?: string[];
  fees?: "overdue" | "clear" | null;
  care?: string | null; // a month, "YYYY-MM": only families with a child on that month's daycare list (ADR 0301)
  care_waits?: boolean; // with `care`: only the families who have not yet confirmed that month's daycare or clubs
  email_parents?: "both" | "one";
  whatsapp_parents?: "both" | "one";
  on?: string; // the event's day, "YYYY-MM-DD" (ADR 0257): message_approve puts it on the Home notice
  until?: string; // the Home page's last day
};

/** Only the keys the door reads, each list cut to 60, empty ones dropped. */
export function audienceOf(a: Audience): Audience {
  const list = (x: unknown) => (Array.isArray(x) ? x.map(String).slice(0, 60) : []);
  const out: Audience = {};
  for (const k of ["grades", "campuses", "classes"] as const) if (list(a[k]).length) out[k] = list(a[k]);
  if (a.fees === "overdue" || a.fees === "clear") out.fees = a.fees;
  if (a.care) out.care = String(a.care).slice(0, 7); // kept even when it is no month: the database then finds nobody, never everybody
  if (a.care && a.care_waits === true) out.care_waits = true;
  out.email_parents = a.email_parents === "one" ? "one" : "both";
  out.whatsapp_parents = a.whatsapp_parents === "both" ? "both" : "one";
  for (const k of ["on", "until"] as const) if (typeof a[k] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(a[k])) out[k] = a[k];
  return out;
}

/** A notice's words may hold each parent's first name and own link (ADR 0300), filled in by the engine as the email goes. */
export const hasOwn = (md: string): boolean => /\{(parent|link)\}/.test(md);
/** Anything else in curly brackets, which would go out as typed: a slip for one of the two. */
export const strayOwn = (md: string): string | null => /\{(?!parent\}|link\})[^{}\n]*\}/.exec(md)?.[0] ?? null;
/** The words with a made-up parent's name and link, for a preview. */
const sample = (md: string): string => md.replaceAll("{parent}", "Priya").replaceAll("{link}", "https://console.cornerstoneschool.in/parent/family-name-…");

const TOKEN = /(\*\*[^*]+\*\*|(?<![\w*])_[^_]+_(?![\w*])|\[[^\]]+\]\(https:\/\/[^\s)]+\)|https:\/\/[^\s<]*[^\s<.,;:!?)*_])/g;

/** One line's marks as the email shows them. */
function inline(line: string): ReactNode[] {
  return line.split(TOKEN).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (/^_.+_$/.test(part)) return <em key={i}>{part.slice(1, -1)}</em>;
    const l = /^\[([^\]]+)\]\((https:\/\/[^\s)]+)\)$/.exec(part);
    if (l) return <a key={i} href={l[2]} target="_blank" rel="noreferrer">{l[1]}</a>;
    if (/^https:\/\//.test(part)) return <a key={i} href={part} target="_blank" rel="noreferrer">{part}</a>;
    return <Fragment key={i}>{part}</Fragment>;
  });
}

/** The words as the email shows them: paragraphs, line breaks, lists. */
export function EmailWords({ md }: { md: string }) {
  const blocks: ReactNode[] = [];
  let para: string[] = [];
  let items: string[] = [];
  let kind: "ul" | "ol" = "ul";
  const flush = () => {
    if (para.length) blocks.push(<p key={blocks.length}>{para.map((x, i) => <Fragment key={i}>{i ? <br /> : null}{inline(x)}</Fragment>)}</p>);
    if (items.length) {
      const Tag = kind;
      blocks.push(<Tag key={blocks.length} className={kind === "ul" ? "list-disc pl-[var(--space-4)]" : "list-decimal pl-[var(--space-4)]"}>{items.map((x, i) => <li key={i}>{inline(x)}</li>)}</Tag>);
    }
    para = [];
    items = [];
  };
  for (const line of sample(md).trim().split("\n")) {
    const b = /^\s*[-*] (.*)$/.exec(line);
    const n = /^\s*\d+[.)] (.*)$/.exec(line);
    if (b || n) {
      const k = b ? "ul" : "ol";
      if (para.length || (items.length && k !== kind)) flush();
      kind = k;
      items.push((b ?? n)![1]);
    } else if (!line.trim()) flush();
    else {
      if (items.length) flush();
      para.push(line);
    }
  }
  flush();
  return <div className="grid gap-[var(--space-2)] break-words [&>*]:min-w-0">{blocks}</div>;
}

/** The words as WhatsApp shows them: *bold*, _italic_, lists as typed, a link as its words then the address. */
export function toWhatsApp(md: string): string {
  return md.replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g, "$1: $2").replace(/\*\*(.+?)\*\*/g, "*$1*").trim();
}

/** WhatsApp's own marks drawn: *bold* and _italic_. */
export function WhatsAppWords({ text }: { text: string }) {
  return (
    <span className="whitespace-pre-line">
      {text.split(/(\*[^*\n]+\*|(?<![\w*])_[^_\n]+_(?![\w*]))/g).map((p, i) =>
        /^\*.+\*$/.test(p) ? <strong key={i}>{p.slice(1, -1)}</strong> : /^_.+_$/.test(p) ? <em key={i}>{p.slice(1, -1)}</em> : <Fragment key={i}>{p}</Fragment>,
      )}
    </span>
  );
}

/** What will not carry over to WhatsApp as written, in words; empty when nothing. */
export function whatsAppWarnings(md: string, hasFile: boolean): string[] {
  const out: string[] = [];
  if (/\[[^\]]+\]\(/.test(md)) out.push("Links show as the words, then the address.");
  if (/^#+ /m.test(md)) out.push("Headings show as plain lines.");
  if (hasFile) out.push("The file goes at the top of the WhatsApp message; the title moves into the words.");
  return out;
}
