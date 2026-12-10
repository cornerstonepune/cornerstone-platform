import { NotYours } from "@/components/not-yours";
import { requireRight } from "@/lib/rights";
import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { DataTable, type Folds } from "@/components/data-table";
import { TABLE_ROW_LIMIT } from "@/lib/ux-rules";
import { DetailPanel, parseOpen, type Opened } from "@/components/detail-panel";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import { GradeChip } from "@/components/grade-chip";
import { StatusChip } from "@/components/status-chip";
import { Tip } from "@/components/tip";
import { ActionButton, ActionLink, type ActionKind } from "@/components/ui/action";
import { requireStaff } from "@/lib/auth";
import { choices } from "@/lib/choices";
import { lastScans } from "@/lib/queries-scans";
import { topics } from "@/lib/queries-people";
import { scopeOf } from "@/lib/scope";
import { readerReport } from "@/lib/queries-read";
import { overdueSummary } from "@/lib/queries-across";
import { grades } from "@/lib/queries";
import { classWords } from "@/lib/needs-you";
import { chosenNames, fileLinks } from "@/lib/queries-assessment-extras";
import { assessmentList, KIND_WORDS, paperFilters, type PaperFilter } from "@/lib/queries-papers";
import { assessmentHref, openIdOf, paperHref, STAGE_WORDS, waitsFor } from "@/lib/assessment-ui";
import type { Action } from "@/lib/assessment-steps";
import { sigsFor } from "@/lib/assessment-steps";
import { dateWords, weekWords } from "@/lib/week";
import { deadline } from "@/lib/deadline";
import type { Column } from "@/lib/ux-rules";
import { NEEDS_YOU, topicNamesOf } from "@/lib/queries-by-topic";
import { assessmentKey, type Named } from "./assessment-key";
import { namedRows } from "./named";
import { countsOf } from "./step-counts";
import { ScansTable } from "./reading/scans-table";
import { ReaderPanel } from "./reading/reader-panel";
import { READER_VIEWS, type ReaderView } from "./reading/reader-table";
import { assessmentPanel } from "./assessment-panel";
import { ReadSaid } from "./upload/read-box";
import { MakeCard } from "./make-card";
import { Maker } from "./maker";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const UUID = /^[0-9a-f-]{36}$/;
const HERE = "/children/assessments";

// Assessments (ADR 0213, batch B2; Nimish 10 Dec 2026: "grade > topic > paper"): one table. The grade is the switch over it, each topic
// is a group inside it, and each paper a row that says how far it has come and the one thing to do next, as a typed action. A paper's name
// opens its own page; uploading and reading open it on the right (`open=assessment:<id>`: Copies · Upload · Check · Results), the list and
// its filters staying where they were. Ticked papers print together. The files read lately stay at `?view=reading`.
export default async function AssessmentsPage({ searchParams }: Props) {
  const me = await requireStaff();
  if (!(await requireRight("assessments"))) return <NotYours what="Assessments" right />;
  const q = await searchParams;
  if (q.make) return <Maker way={q.make} q={q} me={me} />;
  const reading = q.view === "reading";
  // Everything that does not wait on the list is asked at once, beside it (10 Dec 2026: asked one after another, the page
  // took 4 to 10 seconds).
  const namesP = deadline(topicNamesOf());
  // the topics taught in the person's classes: the Topic filter's choices
  const taughtP = deadline(topics(scopeOf(me))).then((ts) => ts.filter((t) => t.shown));
  // the "checks overdue" number, for the summary shown when no assessment is open
  const overdueP = !reading ? deadline(overdueSummary(me)) : Promise.resolve(null);
  // the files read lately: the Reading view's, and an open assessment's (whether one is being read now)
  const scansP = reading || q.open ? deadline(lastScans(me)) : Promise.resolve([] as Awaited<ReturnType<typeof lastScans>>);
  for (const p of [namesP, taughtP, overdueP, scansP]) p.catch(() => {}); // each awaited below; never an unhandled rejection meanwhile
  const taught = q.topic ? await taughtP : [];
  const f: PaperFilter & { status?: string } = {
    class: q.class || undefined,
    child: q.child && UUID.test(q.child) ? q.child : undefined,
    kind: q.kind && q.kind in KIND_WORDS ? q.kind : undefined,
    week: q.week || undefined,
    subject: q.subject || undefined,
    topic: taught.some((t) => t.code === q.topic) ? q.topic : undefined,
    q: q.q?.trim() || undefined,
    status: q.status && q.status in STAGE_WORDS ? q.status : undefined,
  };
  const { status, ...sql } = f;
  const [{ rows: all, more }, { options }, scans, g, { subjects }, taughtAll] = await deadline(
    Promise.all([
      reading ? Promise.resolve({ rows: [] as Awaited<ReturnType<typeof assessmentList>>["rows"], more: false, total: 0 }) : assessmentList(sql, me, status ? { limit: 300, offset: 0, sigs: sigsFor(status as never) } : undefined),
      paperFilters(me), scansP, grades(), choices(), taughtP,
    ]),
  );
  const reader = reading ? await deadline(readerReport()) : null;
  const readerView: ReaderView = READER_VIEWS.some(([v]) => v === q.reader) ? (q.reader as ReaderView) : "day";
  // newest first: by the day made, then the week given
  all.sort((a, b) => (b.day ?? "").localeCompare(a.day ?? "") || (b.week ?? "").localeCompare(a.week ?? ""));
  const keys = all.map((a) => ({ key: assessmentKey(a), qrs: a.qrs ?? [] }));
  const [chosen, files] = await deadline(Promise.all([chosenNames(keys.map((k) => k.key)), fileLinks(keys, me)]));
  const topicList = await namesP;
  const topicNames = new Map(topicList.map((t) => [t.code, t.name]));
  const topicOrd = new Map(topicList.map((t) => [t.code, t.ord]));
  const named: Named[] = namedRows(all, { g, topicName: (c) => topicNames.get(c) ?? c, chosen, files: files.byKey });
  // a replaced assessment (every copy replaced by a newer one) has no next step and no row here
  const every = named
    .map((a) => ({ a, key: assessmentKey(a), counts: countsOf(a), w: waitsFor(countsOf(a), a.waiting) }))
    .filter((r) => r.w.action.kind !== "none")
    .filter((r) => !status || r.w.action.kind === status);
  type Row = (typeof every)[number];
  const needsYou = (r: Row) => NEEDS_YOU.has(r.w.action.kind);

  // the grade switch: every grade that has an assessment, each with how many; the address's grade, if it has any
  const gradeCodes = [...new Set(every.flatMap((r) => (r.a.band ? [r.a.band] : [])))].sort((x, y) => g.ord(x) - g.ord(y));
  const grade = q.grade && gradeCodes.includes(q.grade) ? q.grade : undefined;
  const rows = grade ? every.filter((r) => r.a.band === grade) : every;

  // the address as it stands, with some parameters changed (undefined removes one): the panel's open, close and tab links keep the filters
  const at = (over: Record<string, string | undefined>) => {
    const kept: Record<string, string | undefined> = { ...q, said: undefined, read: undefined, why: undefined, pages: undefined, ...over };
    const p = new URLSearchParams(Object.entries(kept).filter((e): e is [string, string] => !!e[1]));
    return p.size ? `${HERE}?${p}` : HERE;
  };
  const openOf = (r: Row) => `assessment:${openIdOf(r.key)}`;
  const openAt = (r: Row, tab?: string) => at({ open: openOf(r), tab });
  // the one next action, typed (ADR 0213 P2): approving and printing are on the assessment's own page, checking on the first paper
  // waiting, the results on the class report; uploading and reading are tabs of its panel
  const KIND: Partial<Record<Action["kind"], ActionKind>> = { approve: "sign", print: "print", upload: "upload", check: "check", signoff: "sign" };
  const nextOf = (r: Row) => {
    const k = r.w.action.kind;
    const href =
      k === "approve" || k === "print" ? assessmentHref(r.key)
      : k === "check" ? (r.a.judgeRoll ? paperHref(r.key, r.a.judgeRoll) : `${assessmentHref(r.key)}?go=check`)
      : k === "signoff" ? `${assessmentHref(r.key)}?go=check`
      : k === "results" ? `${assessmentHref(r.key)}/report`
      : openAt(r, k === "upload" ? "upload" : "copies");
    return { href, label: r.w.action.label, kind: KIND[k] };
  };
  // a row's own words: the educator's name for it, else what it asks and what kind it is; its grade and topic are its group's,
  // its class and day are columns, so none of them is said twice
  const shortOf = (r: Row) =>
    chosen.get(r.key) ||
    [r.a.skills.join(", ") || r.a.title, r.a.levels.length === 1 ? r.a.levels[0] : null, r.a.roll ? `Sr. No. ${r.a.roll}` : null].filter(Boolean).join(" · ");
  const classOf = (r: Row) => (r.a.band && r.a.section ? classWords(g, r.a.band, r.a.section) : (r.a.section ?? (r.a.band ? g.name(r.a.band) : "")));
  const back = (a: Named) => a.by.scanned + a.by.checked + a.by["signed off"];
  const lineOf = (r: Row) => [classOf(r), r.a.day ? dateWords(r.a.day) : weekWords(r.a.week), `${back(r.a)} of ${r.a.copies} papers back`].filter(Boolean).join(" · ");

  // the panel: the assessment the address opens, else the page's three numbers
  const want = parseOpen(q.open);
  const chosenRow = want?.kind === "assessment" ? every.find((r) => openIdOf(r.key) === want.id) : undefined;
  const panelOpen: Opened | null = chosenRow
    ? await assessmentPanel(
        me,
        { key: chosenRow.key, openKey: openOf(chosenRow), title: chosenRow.a.name, line: lineOf(chosenRow), files: chosenRow.a.files, next: nextOf(chosenRow) },
        chosenRow.a,
        { closeHref: at({ open: undefined, tab: undefined }), here: at({ tab: undefined }), tab: q.tab, read: q.read, why: q.why, pages: q.pages, reading: scans.some((s) => s.status === "running") },
      )
    : null;
  const sum = (n: (r: Row) => number) => rows.reduce((s, r) => s + n(r), 0);
  const toCheck = sum((r) => r.a.by.scanned + r.a.by.checked);
  const toJudge = sum((r) => r.a.waiting);
  const notBack = sum((r) => (r.w.action.kind === "upload" ? r.a.by.printed - r.a.away : 0));
  const overdue = !reading && !chosenRow ? await overdueP : null;
  const late = overdue?.papers ?? 0;
  // where the answers-to-judge fact lands: the first paper (by roll) with answers waiting for a person, which the list carries
  const judging = rows.find((r) => r.w.action.kind === "check" && r.a.waiting > 0);
  const judgeHref = judging?.a.judgeRoll ? paperHref(judging.key, judging.a.judgeRoll) : `${HERE}?status=check`;

  // grade > topic: one group per grade and topic (an assessment on two topics is the group of both), in the curriculum's order;
  // a group with something waiting on the educator starts open; every group does when the list is short or a filter has narrowed it
  const topicKey = (r: Row) => r.a.topics.join("+");
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const k = `${r.a.band ?? ""}|${topicKey(r)}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const ordOf = (r: Row) => Math.min(...r.a.topics.map((t) => topicOrd.get(t) ?? 1e6), 1e6);
  const few = rows.length <= 30 || Object.values(sql).some(Boolean) || !!status;
  // a topic of more than ten papers folds its older ones apart, ten to a fold (ADR 0213: grouped, never paged): newest stay in view
  const folds: Folds<Row> = [...groups.entries()]
    .sort(([, a], [, b]) => g.ord(a[0].a.band ?? "") - g.ord(b[0].a.band ?? "") || ordOf(a[0]) - ordOf(b[0]))
    .flatMap(([k, rs]) => {
      const r0 = rs[0];
      const topic = r0.a.topics.map((c) => topicNames.get(c) ?? c).join(" · ") || "No topic yet";
      const waiting = rs.filter(needsYou).length;
      const n = (f: (r: Row) => number) => rs.reduce((s, r) => s + f(r), 0);
      const parts = Array.from({ length: Math.ceil(rs.length / TABLE_ROW_LIMIT) }, (_, i) => rs.slice(i * TABLE_ROW_LIMIT, (i + 1) * TABLE_ROW_LIMIT));
      return parts.map((part, i) => ({
        key: i ? `${k}|${i}` : k,
        open: few || part.some(needsYou) || part.some((r) => r.key === chosenRow?.key),
        rows: part,
        head: i ? (
          <span className="text-[var(--ink-muted)]" data-topic-older={topicKey(r0) || "none"}>
            {topic}, older: papers {i * TABLE_ROW_LIMIT + 1} to {i * TABLE_ROW_LIMIT + part.length} of {rs.length}
          </span>
        ) : (
          <span className="flex flex-wrap items-center gap-[var(--space-2)]" data-topic={topicKey(r0) || "none"}>
            {r0.a.band && !grade ? <GradeChip grade={r0.a.band} label={g.name(r0.a.band)} /> : null}
            <h3 className="m-0 text-[length:var(--text-body)] font-semibold">{topic}</h3>
            <span className="text-[var(--ink-muted)]">
              {rs.length} {rs.length === 1 ? "paper" : "papers"} · {n((r) => back(r.a))} of {n((r) => r.a.copies)} back · {n((r) => r.a.by["signed off"])} signed off
            </span>
            {waiting ? <StatusChip state="judge" words={`${waiting} for you`} compact /> : null}
          </span>
        ),
      }));
    });

  const columns: Column<Row>[] = [
    { key: "name", label: "Paper", keep: true, value: (r) => shortOf(r), cell: (r) => (
        <Link href={assessmentHref(r.key)} data-assessment-row="" title={r.a.name} className="block truncate">{shortOf(r)}</Link>
      ),
    },
    { key: "class", label: "Class", width: "5.5rem", value: (r) => r.a.section ?? (r.a.band ? g.name(r.a.band) : null) },
    { key: "day", label: "Day", width: "7.5rem", value: (r) => (r.a.day ? dateWords(r.a.day) : weekWords(r.a.week)) },
    { key: "kind", label: "Kind", width: "10rem", value: (r) => KIND_WORDS[r.a.kind] ?? r.a.kind },
    { key: "back", label: "Back", num: true, keep: true, width: "6rem", value: (r) => `${back(r.a)} of ${r.a.copies}` },
    { key: "checked", label: "Checked", num: true, keep: true, width: "6.5rem", value: (r) => r.a.by.checked + r.a.by["signed off"] },
    { key: "signed", label: "Signed off", num: true, keep: true, width: "7rem", value: (r) => r.a.by["signed off"] },
    { key: "waits", label: "Waits for", status: true, width: "11.5rem", value: (r) => r.w.words, cell: (r) => <StatusChip state={r.w.state} words={r.w.words} /> },
    {
      key: "next",
      label: "Next",
      keep: true,
      width: "12rem",
      value: (r) => r.w.action.label,
      cell: (r) => {
        const n = nextOf(r);
        return n.kind ? (
          <ActionLink kind={n.kind} small href={n.href} data-assessment-next="">{n.label}</ActionLink>
        ) : (
          <Link href={n.href} className="btn secondary" data-assessment-next="">{n.label}</Link>
        );
      },
    },
  ];
  // a tick prints its assessment's papers; a home assessment not yet approved has nothing that prints (the engine refuses a pack with one)
  const printable = (r: Row) => (r.w.action.kind === "approve" ? "" : r.a.qrs.join(","));

  return (
    <Screen
      stage="Teaching · grades 1 to 4"
      title="Assessments"
      purpose="Pick a grade, then a topic, then a paper. Each row says what to do next."
      next={{ href: "/children", label: "Children" }}
      details={reading ? { href: HERE, label: "Back to every paper" } : { href: `${HERE}?view=reading`, label: "Files read lately" }}
      action={
        <>
          <ActionLink kind="upload" href={`${HERE}/upload`}>Upload papers</ActionLink>
          <MakeCard />
        </>
      }
      panel={!reading ? (
        <DetailPanel
          open={panelOpen}
          summary={{
            title: "What waits",
            stats: [
              { id: "to-check", n: toCheck, line: toCheck === 1 ? "paper to check" : "papers to check", tone: toCheck ? "wait" : undefined, href: `${HERE}?status=check` },
              { id: "to-judge", n: toJudge, line: toJudge === 1 ? "answer to judge" : "answers to judge", tone: toJudge ? "act" : undefined, href: judgeHref },
              { id: "not-back", n: notBack, line: notBack === 1 ? "paper not back" : "papers not back", tone: notBack ? "wait" : undefined, href: `${HERE}?status=upload` },
              { id: "overdue", n: late, line: `${late === 1 ? "check" : "checks"} overdue (over ${overdue?.hours ?? 0} hours)`, tone: late ? "act" : undefined, href: "/across" },
            ],
          }}
        />
      ) : undefined}
    >
      {q.said ? <p role="status" className="mb-3 p-3">{q.said}</p> : null}
      {reading ? (
        <>
          {reader ? <ReaderPanel r={reader} view={readerView} page={Math.max(1, Math.floor(Number(q.rpage)) || 1)} keep={{ view: "reading" }} base={HERE} /> : null}
          {scans.length ? (
            <section aria-label="Read a scan" id="read-scan" className="mt-4" data-files-read>
              <h2 className="mb-2">Files read lately, and what each lacks ({scans.length})</h2>
              <ReadSaid read={q.read} why={q.why} pages={q.pages} />
              <ScansTable
                scans={scans}
                from={`${HERE}?view=reading`}
                belongs={(file) => {
                  // the assessments the file's printed codes belong to, else a plain word that it belongs to none
                  const mine = named.filter((a) => files.byKey.get(assessmentKey(a))?.includes(file));
                  return mine.length ? (
                    mine.map((a) => (
                      <Link key={assessmentKey(a)} href={assessmentHref(assessmentKey(a))} className="block">{a.name}</Link>
                    ))
                  ) : (
                    <span className="text-terracotta" data-unmatched="">{files.unmatched.includes(file) ? "Not matched to an assessment" : "No assessment of yours"}</span>
                  );
                }}
              />
            </section>
          ) : (
            <EmptyState>No file has been read yet. Put papers in on Upload papers (or an assessment&rsquo;s Upload tab) and they appear here.</EmptyState>
          )}
        </>
      ) : (
        <>
          <FilterBar
            action={HERE}
            segments={{
              name: "grade",
              label: "Grade",
              value: grade,
              all: { value: "", label: "Every grade", count: every.length },
              options: gradeCodes.map((c) => {
                const mine = every.filter((r) => r.a.band === c);
                return { value: c, label: g.name(c), count: mine.length, state: mine.some(needsYou) ? ("act" as const) : undefined };
              }),
            }}
            filters={[
              // Class, Subject and Week in the row; Topic, Kind and Stage behind "More filters" (page charter A4)
              { name: "class", label: "Class", value: f.class, all: "Every class", options: options.classes.map((c) => [c, c] as const) },
              { name: "subject", label: "Subject", value: f.subject, all: "Every subject", options: subjects.map((x) => [x.code, x.label] as const) },
              { name: "week", label: "Week", value: f.week, all: "Every week", options: options.weeks.map((w) => [w, weekWords(w)] as const) },
              { name: "topic", label: "Topic", value: f.topic, all: "Every topic", options: taughtAll.map((x) => [x.code, x.name] as const) },
              { name: "kind", label: "Kind", value: f.kind, all: "Any kind", options: Object.entries(KIND_WORDS) },
              { name: "status", label: "Stage", value: f.status, all: "Any stage", options: Object.entries(STAGE_WORDS) },
            ]}
            search={{ name: "q", value: f.q, placeholder: "Find a paper" }}
          />
          <p className="flex flex-wrap items-center gap-[var(--space-3)] text-[length:var(--text-secondary)] text-[var(--ink-muted)]" data-words>
            <span>Checked <Tip term="checked">Every answer on the paper has a mark, from the reader or from you.</Tip></span>
            <span>Signed off <Tip term="signed off">An educator has looked over the marks and put their name to them. Only then do the results count.</Tip></span>
          </p>
          {rows.length === 0 ? (
            <EmptyState>
              {every.length || Object.values(sql).some(Boolean) || status
                ? "Nothing matches these filters. Take a filter off to see more."
                : "No assessment here yet. Make one with “Make an assessment” above; it appears under its grade and topic."}
            </EmptyState>
          ) : (
            <DataTable
              label="Every assessment"
              columns={columns}
              rows={rows}
              folds={folds}
              rowKey={(r) => r.key}
              wide
              selected={(r) => r.key === chosenRow?.key}
              extras={{ attrs: (r) => ({ "data-assessment": r.key }) }}
              select={{
                form: "pick-papers",
                name: "qr",
                value: printable,
                label: (r) => r.a.name,
                noun: ["paper", "papers"],
                actions: (
                  <ActionButton kind="print" small formAction="/api/papers/print" formMethod="get" formTarget="_blank">
                    Print copies
                  </ActionButton>
                ),
              }}
            />
          )}
          {more ? <p className="note mt-2">The newest 300 assessments are shown; narrow the filters to see the rest.</p> : null}
        </>
      )}
    </Screen>
  );
}
