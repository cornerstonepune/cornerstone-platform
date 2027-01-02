import Link from "@/components/link";
import { CueRow } from "@/components/cue";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { FilterBar, type Segment } from "@/components/filter-bar";
import { GradeChip } from "@/components/grade-chip";
import { KindTile } from "@/components/kind-tile";
import { Section } from "@/components/section";
import { StatusChip } from "@/components/status-chip";
import { ActionAnchor, ActionButton, ActionLink } from "@/components/ui/action";
import type { Column } from "@/lib/ux-rules";
import { chipOf, classesOf, TAG_WORDS, TAGS, underTag, type Need, type Tag } from "./needs";
import { doneTask } from "./on-me-actions";

/** The classes a line names before it says how many. */
const CLASSES = 2;

/** A line's one next step: a parent's WhatsApp with the words written, a job ticked off here, or the page where it is done. */
function Next({ n }: { n: Need }) {
  const s = n.step;
  if (!s) return null;
  if ("done" in s)
    return (
      <form action={doneTask}>
        <input type="hidden" name="task" value={s.done} />
        <ActionButton kind="sign" icon="confirm" small data-done={s.done} aria-label={`Done, ${n.title}`}>Done</ActionButton>
      </form>
    );
  const label = `${s.say}, ${[n.title, ...(n.about ?? []).map((a) => a.words)].join(", ")}`;
  if (s.chat) return <ActionAnchor kind={s.kind} icon="whatsapp" small href={s.href} target="_blank" rel="noopener" aria-label={label}>{s.say}</ActionAnchor>;
  return <ActionLink kind={s.kind} small href={s.href} scroll={s.href === n.href && n.row ? false : undefined} aria-label={label} data-need-step="">{s.say}</ActionLink>;
}

const columns: Column<Need>[] = [
  {
    key: "what", label: "What", keep: true, line: true, value: (n) => n.title,
    cell: (n) => (
      <CueRow
        cue={n.cue}
        lead={n.tile ? <KindTile kind={n.tile} /> : undefined}
        title={
          <>
            {n.href ? <Link href={n.href} {...(n.row ? { scroll: false, "data-open-key": `wait:${n.key}`, "data-kcard": "" } : {})} {...n.attrs}>{n.title}</Link> : <span {...n.attrs}>{n.title}</span>}
            {n.urgent ? <StatusChip state="doNow" words="Urgent" compact /> : null}
          </>
        }
      />
    ),
  },
  {
    key: "about", label: "About", keep: true, value: (n) => [...classesOf(n).map((c) => c.label), ...(n.about ?? []).map((a) => a.words)].join(" "),
    cell: (n) => {
      const classes = classesOf(n);
      if (!classes.length && !n.about?.length) return null;
      return (
        <span className="b-need-about">
          {classes.length > CLASSES ? <span>{classes.length} classes</span> : classes.map((c) => <GradeChip key={c.label} grade={c.grade} label={c.label} />)}
          {(n.about ?? []).map((a) => (a.href ? <Link key={a.words} href={a.href}>{a.words}</Link> : <span key={a.words}>{a.words}</span>))}
        </span>
      );
    },
  },
  {
    key: "when", label: "When", keep: true, status: true, width: "9rem", value: (n) => n.when.words,
    cell: (n) => { const chip = chipOf(n.when); return chip ? <StatusChip state={chip} words={n.when.words} compact /> : <span className="b-muted">{n.when.words}</span>; },
  },
];

const NOTHING: Partial<Record<Tag, string>> = { asked: "Nothing you asked for is waiting.", done: "Nothing finished this week yet.", late: "Nothing is late." };

/** What needs the person (ADR 0339): one table, late first, cut by the tags over it. Each thing is one line, with its one next step. */
export function NeedsList({ needs, tag, rows, may, classes, cls, more, keep, unread, aside }: {
  /** Everything that needs them now: what the tags count. */ needs: readonly Need[];
  tag: Tag;
  /** What the chosen tag shows. */ rows: readonly Need[];
  /** The lists beside the work itself this person has (Asked by me, Done this week). */ may: readonly Tag[];
  /** The classes their work is about, and the one chosen. */ classes: readonly string[]; cls?: string;
  /** A filter only an older address carries (a kind of work, a subject): shown while it is on, so it can be taken off. */ more: { name: string; label: string; value: string; words: string }[];
  keep: Record<string, string | undefined>;
  /** What could not be read just now, in words. */ unread: readonly string[];
  aside?: React.ReactNode;
}) {
  return (
    <div data-my-tasks="" data-tag={tag}>
      <Section id="needs" title="What needs you" count={needs.length || undefined} label="What needs you" aside={aside}>
        <FilterBar
          action="/my-day"
          unboxed
          keep={keep}
          segments={{
            name: "tag", label: "Show", value: tag === "all" ? "" : tag, all: { value: "", label: TAG_WORDS.all, count: needs.length },
            options: TAGS.flatMap((t): Segment[] => {
              if (t === "all") return [];
              if (t === "asked" || t === "done") return may.includes(t) || t === tag ? [{ value: t, label: TAG_WORDS[t], count: t === tag ? rows.length : undefined }] : [];
              const n = underTag(needs, t).length;
              return n || t === tag ? [{ value: t, label: TAG_WORDS[t], count: n, state: t === "late" ? "act" : undefined }] : [];
            }),
          }}
          filters={[
            ...(classes.length > 1 || cls ? [{ name: "class", label: "Class", value: cls, all: "Every class", options: classes.map((c) => [c, c] as const) }] : []),
            ...more.map((m) => ({ name: m.name, label: m.label, value: m.value, all: "Everything", options: [[m.value, m.words] as const] })),
          ]}
        />
        {unread.length ? <p className="b-muted" role="status" data-unread="">{`Could not be read just now: ${unread.join(", ")}.`}</p> : null}
        {rows.length ? (
          <DataTable label="What needs you" columns={columns} rows={rows} rowKey={(n) => n.key} limit={rows.length} tone={() => undefined} tableClass="b-cuelist b-needs" actions={(n) => <Next n={n} />} actionsWidth="11rem" wide extras={{ attrs: (n) => ({ "data-need": n.key, "data-need-tag": n.tag, "data-rank": String(n.when.rank) }) }} />
        ) : unread.length ? null : (
          <EmptyState>{NOTHING[tag] ?? "Nothing needs you now."}</EmptyState>
        )}
      </Section>
    </div>
  );
}
