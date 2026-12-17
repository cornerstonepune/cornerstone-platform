import { NotYours } from "@/components/not-yours";
import { requireRight } from "@/lib/rights";
import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { DetailPanel, parseOpen, type Opened } from "@/components/detail-panel";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import { ActionButton, ActionLink, type ActionKind } from "@/components/ui/action";
import { requireStaff } from "@/lib/auth";
import { choices } from "@/lib/choices";
import { lastScans } from "@/lib/queries-scans";
import { gradesOf, scopeOf } from "@/lib/scope";
import { readerReport } from "@/lib/queries-read";
import { overdueSummary } from "@/lib/queries-across";
import { grades } from "@/lib/queries";
import { classWords } from "@/lib/needs-you";
import { chosenNames, fileLinks, notesToSign } from "@/lib/queries-assessment-extras";
import { LevelTags } from "@/components/level-tag";
import { StatusChip } from "@/components/status-chip";
import { assessmentList, KIND_WORDS, paperFilters, type PaperFilter } from "@/lib/queries-papers";
import { assessmentHref, openIdOf, paperHref, waitsFor } from "@/lib/assessment-ui";
import type { Action } from "@/lib/assessment-steps";
import { dateWords, weekWords } from "@/lib/week";
import { deadline } from "@/lib/deadline";
import type { Column } from "@/lib/ux-rules";
import { topicNamesOf } from "@/lib/queries-by-topic";
import { pick, SHOW, STAGE_OF, type Show } from "./show";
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

// Assessments (ADR 0213, batch B2; Nimish 10 Dec 2026: "grade > topic > paper", then on live: "this isnt even a table", "never ending
// tables ... multiple tables stacked"): ONE flat table of papers, no group rows. The grade is the switch over it (the educator's own grade
// first, never every grade at once), the stage and the topic are filter tags with counts, and the table opens on what needs the educator,
// most urgent first. Each row is a paper: how far it has come in the columns and the one thing to do next, as a typed action. A paper's name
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
  // the grades of the person's own classes: the grade the page opens on
  const ownP = deadline(gradesOf(scopeOf(me)));
  // the "checks overdue" number, for the summary shown when no assessment is open
  const overdueP = !reading ? deadline(overdueSummary(me)) : Promise.resolve(null);
  // the files read lately: the Reading view's, and an open assessment's (whether one is being read now)
  const scansP = reading || q.open ? deadline(lastScans(me)) : Promise.resolve([] as Awaited<ReturnType<typeof lastScans>>);
  for (const p of [namesP, ownP, overdueP, scansP]) p.catch(() => {}); // each awaited below; never an unhandled rejection meanwhile
  const f: PaperFilter = {
    class: q.class || undefined,
    child: q.child && UUID.test(q.child) ? q.child : undefined,
    kind: q.kind && q.kind in KIND_WORDS ? q.kind : undefined,
    week: q.week || undefined,
    subject: q.subject || undefined,
    q: q.q?.trim() || undefined,
  };
  const sql = f;
  const [{ rows: all, more }, { options }, scans, g, { subjects }, own] = await deadline(
    Promise.all([
      reading ? Promise.resolve({ rows: [] as Awaited<ReturnType<typeof assessmentList>>["rows"], more: false, total: 0 }) : assessmentList(sql, me),
      paperFilters(me), scansP, grades(), choices(), ownP,
    ]),
  );
  const reader = reading ? await deadline(readerReport()) : null;
  const readerView: ReaderView = READER_VIEWS.some(([v]) => v === q.reader) ? (q.reader as ReaderView) : "day";
  // newest first: by the day made, then the week given
  all.sort((a, b) => (b.day ?? "").localeCompare(a.day ?? "") || (b.week ?? "").localeCompare(a.week ?? ""));
  const keys = all.map((a) => ({ key: assessmentKey(a), qrs: a.qrs ?? [] }));
  const [chosen, files, notes] = await deadline(Promise.all([chosenNames(keys.map((k) => k.key)), fileLinks(keys, me), notesToSign(keys.map((k) => k.key))]));
  const topicList = await namesP;
  const topicNames = new Map(topicList.map((t) => [t.code, t.name]));
  const topicOrd = new Map(topicList.map((t) => [t.code, t.ord]));
  const named: Named[] = namedRows(all, { g, topicName: (c) => topicNames.get(c) ?? c, chosen, files: files.byKey });
  // a replaced assessment (every copy replaced by a newer one) has no next step and no row here
  const every = named
    .map((a) => ({ a, key: assessmentKey(a), counts: countsOf(a), w: waitsFor(countsOf(a), a.waiting) }))
    .filter((r) => r.w.action.kind !== "none");
  type Row = (typeof every)[number];

  const topicKey = (r: Row) => r.a.topics.join("+") || "none";
  const topicOf = (k: string) => (k === "none" ? "No topic yet" : k.split("+").map((c) => topicNames.get(c) ?? c).join(" · "));
  // grade, stage, topic: what the address chose, else the page's own start (the educator's grade, what needs them)
  const v = pick(every, {
    grade: q.grade, show: q.status, topic: q.topic, every: q.rows === "all",
    gradeOf: (r) => r.a.band ?? "", topicOf: topicKey, kindOf: (r) => r.w.action.kind,
    own, gradeOrd: (c) => g.ord(c), topicOrd: (k) => Math.min(...k.split("+").map((c) => topicOrd.get(c) ?? 1e6)),
  });
  const { grade, show, topic, shown: rows, hidden } = v;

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
    // Publish ends with the parent notes (Nimish, 17 Dec 2026: "it should lie there against every assessment"): once the results are in, a
    // paper whose children's notes wait to be signed says how many, and opens them for this paper alone
    const toSign = notes.get(r.key) ?? 0;
    if (k === "results" && toSign > 0)
      return { href: `${HERE}/parent-notes?${new URLSearchParams({ assessment: r.key, state: "sign" })}`, label: `Sign ${toSign} ${toSign === 1 ? "note" : "notes"}`, kind: "sign" as ActionKind };
    const href =
      k === "approve" || k === "print" ? assessmentHref(r.key)
      : k === "check" ? (r.a.judgeRoll ? paperHref(r.key, r.a.judgeRoll) : `${assessmentHref(r.key)}?go=check`)
      : k === "signoff" ? `${assessmentHref(r.key)}?go=check`
      : k === "results" ? `${assessmentHref(r.key)}/report`
      : openAt(r, k === "upload" ? "upload" : "copies");
    return { href, label: r.w.action.label, kind: KIND[k] };
  };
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
  const overdue = !reading && !chosenRow ? await overdueP : null;
  const late = overdue?.papers ?? 0;
  // one class in the grade: its name is the grade's, so the Class column says nothing and is left out
  const oneClass = new Set(rows.map((r) => r.a.section ?? "")).size <= 1;
  // a paper's words: the educator's name for it, else what it asks (its topic too while every topic is shown) and its level; its grade,
  // class, day and kind are columns, so none of them is said twice
  // the skills and levels a paper was made on: a class paper's key carries them (`areas:[{name, level}]`)
  const areasOf = (r: Row): { name: string; level: string }[] => {
    const i = r.key.indexOf("areas:");
    if (i < 0) return [];
    try {
      const a = JSON.parse(r.key.slice(i + 6));
      return Array.isArray(a) ? a.filter((x) => x && typeof x.name === "string") : [];
    } catch {
      return [];
    }
  };
  const SHORT_NAME = 26;
  const fullOf = (r: Row) => {
    const areas = areasOf(r);
    return areas.length ? `${r.a.name}: ${areas.map((x) => `${x.name} (${x.level})`).join(", ")}` : r.a.name;
  };
  // the type, as the paper prints it at its top (ADR 0247, 0249): what the educator chose when making it
  const TYPE_WORDS: Record<string, string> = { practice: "Class practice", assessment: "Class assessment", evaluation: "Evaluation", focus: "Home assessment", custom: "Chosen paper", earlier: "Earlier paper" };
  // a paper reads as its topic (Nimish, 17 Dec 2026: "what topic is it"): the educator's own name for it, else its topic, else (an earlier paper,
  // made before topics) its own title, without the school's and the grade's names, which every paper here shares
  const topicCell = (r: Row) => {
    const own = chosen.get(r.key);
    if (own) return own;
    if (r.a.topics.length) return topicOf(topicKey(r));
    return r.a.title.split(/\s*[·—]\s*/).filter((x) => !/^(Cornerstone( School)?|Grade [\d–-]+)$/i.test(x.trim())).join(" · ") || r.a.title;
  };
  const skillsOf = (r: Row) => {
    const areas = areasOf(r);
    const sk = areas.length ? areas.map((x) => x.name) : r.a.skills;
    const lead = [...sk].sort((x, y) => x.length - y.length)[0] ?? "";
    return sk.length === 0 ? "" : sk.length === 1 ? sk[0] : lead.length <= SHORT_NAME ? `${lead} + ${sk.length - 1} more` : `${sk.length} skills`;
  };
  const levelsOf = (r: Row) => { const areas = areasOf(r); return areas.length ? areas.map((x) => x.level) : r.a.levels; };
  // how far the paper has come, in one cell (Nimish, 17 Dec 2026): made and approved papers say their copies; from the children on, how many are
  // back, then how many checked and signed off, each said only once it has begun
  const progressOf = (r: Row) => {
    const k = r.w.action.kind;
    if (k === "approve") return `Made · ${r.a.copies} ${r.a.copies === 1 ? "copy" : "copies"}`;
    if (k === "print") return `Approved · ${r.a.copies} ${r.a.copies === 1 ? "copy" : "copies"}`;
    const checked = r.a.by.checked + r.a.by["signed off"];
    const signed = r.a.by["signed off"];
    const parts = [`${back(r.a)} of ${r.a.copies} back`];
    if (back(r.a) > 0) parts.push(signed && signed === back(r.a) ? "signed off" : signed ? `${checked} checked · ${signed} signed off` : `${checked} checked`);
    return parts.join(" · ");
  };
  const stageOf = (r: Row) => STAGE_OF[r.w.action.kind] ?? "make";

  const columns: Column<Row>[] = [
    { key: "name", label: "Topic", keep: true, value: (r) => topicCell(r), cell: (r) => (
        <Link href={assessmentHref(r.key)} data-assessment-row="" title={fullOf(r)} className="whitespace-nowrap font-semibold">{topicCell(r)}</Link>
      ),
    },
    { key: "skills", label: "Skills", value: (r) => skillsOf(r) || null, cell: (r) => <span className="whitespace-nowrap text-[var(--ink-muted)]">{skillsOf(r)}</span> },
    { key: "levels", label: "Levels", value: (r) => [...new Set(levelsOf(r))].join(", ") || null, cell: (r) => <LevelTags levels={levelsOf(r)} /> },
    { key: "kind", label: "Type", value: (r) => TYPE_WORDS[r.a.kind] ?? KIND_WORDS[r.a.kind] ?? r.a.kind, cell: (r) => <span className="whitespace-nowrap">{TYPE_WORDS[r.a.kind] ?? KIND_WORDS[r.a.kind] ?? r.a.kind}</span> },
    ...(oneClass ? [] : [{ key: "class", label: "Class", value: (r: Row) => r.a.section ?? (r.a.band ? g.name(r.a.band) : null), cell: (r: Row) => <span className="whitespace-nowrap">{r.a.section ?? (r.a.band ? g.name(r.a.band) : null)}</span> }]),
    { key: "day", label: "Day", width: "7.5rem", value: (r) => (r.a.day ? dateWords(r.a.day) : weekWords(r.a.week)), cell: (r) => <span className="whitespace-nowrap">{r.a.day ? dateWords(r.a.day) : weekWords(r.a.week)}</span> },
    // the stage chip only while every stage is shown: under a stage tag every row says the same
    ...(show === "all" ? [{ key: "stage", label: "Stage", value: (r: Row) => SHOW[stageOf(r)], cell: (r: Row) => <StatusChip state={r.w.state} words={SHOW[stageOf(r)]} compact /> }] : []),
    { key: "progress", label: "Progress", keep: true, value: (r) => progressOf(r), tip: "Back: the answered papers uploaded. Checked: every answer has a mark. Signed off: an educator has put their name to the marks; only then do the results count.", cell: (r) => <span className="whitespace-nowrap" data-progress="">{progressOf(r)}</span> },
    {
      key: "next",
      label: "Next",
      keep: true,
      width: "12rem",
      value: (r) => nextOf(r).label,
      cell: (r) => {
        const n = nextOf(r);
        return n.kind ? (
          <ActionLink kind={n.kind} small href={n.href} title={r.w.words} data-assessment-next="" data-stage={r.w.action.kind}>{n.label}</ActionLink>
        ) : (
          <Link href={n.href} title={r.w.words} className="btn secondary whitespace-nowrap" data-assessment-next="" data-stage={r.w.action.kind}>{r.w.action.kind === "reading" ? r.w.words : n.label}</Link>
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
      purpose="Every paper goes Make, Upload, Check, Publish. Each row says its one next step."
      next={{ href: "/children", label: "Children" }}
      details={reading ? { href: HERE, label: "Back to every paper" } : undefined}
      action={
        <>
          <MakeCard />
          <ActionLink kind="upload" href={`${HERE}/upload`}>Upload papers</ActionLink>
        </>
      }
      panel={!reading && panelOpen ? <DetailPanel open={panelOpen} summary={{ title: "", stats: [] }} /> : undefined}
    >
      {q.said ? <p role="status" className="mb-3 p-3">{q.said}</p> : null}
      {reading ? (
        <>
          {reader ? <ReaderPanel r={reader} view={readerView} page={Math.max(1, Math.floor(Number(q.rpage)) || 1)} keep={{ view: "reading" }} base={HERE} /> : null}
          {scans.length ? (
            <section aria-label="Read a scan" id="read-scan" className="mt-4" data-files-read>
              <h2 className="mb-2">Scans read lately, and what each still needs ({scans.length})</h2>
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
                    <span className="text-terracotta" data-unmatched="">{files.unmatched.includes(file) ? "Not matched to an assessment" : "Another educator\u2019s assessment"}</span>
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
            wrap
            segments={[
              {
                name: "grade",
                label: "Grade",
                value: grade,
                options: v.grades.map((c) => ({ value: c, label: g.name(c) || "No grade", count: v.gradeCounts.get(c), state: v.needsIn(c) ? ("act" as const) : undefined })),
              },
              {
                name: "status",
                label: "Stage",
                value: show,
                // the four stages in the order a paper goes, every one always offered: a 0 says that stage is clear
                options: (Object.keys(SHOW) as Show[]).map((k) => ({
                  value: k, label: SHOW[k], count: v.showCounts.get(k), state: (k === "check" || k === "publish") && v.showCounts.get(k) ? ("act" as const) : undefined,
                })),
              },
              // the topic tags only while there is a choice: two topics with papers at this stage, or one chosen
              ...(topic || v.topics.filter((t) => (v.topicCounts.get(t) ?? 0) > 0).length > 1
                ? [{
                    name: "topic",
                    label: "Topic",
                    value: topic,
                    all: { value: "", label: "Every topic", count: [...v.topicCounts.values()].reduce((x, y) => x + y, 0) },
                    options: v.topics.filter((t) => t === topic || (v.topicCounts.get(t) ?? 0) > 0).map((t) => ({ value: t, label: topicOf(t), count: v.topicCounts.get(t) })),
                  }]
                : []),
            ]}
            filters={[
              { name: "class", label: "Class", value: f.class, all: "Every class", options: options.classes.map((c) => [c, c] as const) },
              { name: "subject", label: "Subject", value: f.subject, all: "Every subject", options: subjects.map((x) => [x.code, x.label] as const) },
              { name: "week", label: "Week", value: f.week, all: "Every week", options: options.weeks.map((w) => [w, weekWords(w)] as const) },
            ]}
            search={{ name: "q", value: f.q, placeholder: "Find a paper" }}
          />
          {rows.length === 0 ? (
            <EmptyState>
              {every.length === 0 && !Object.values(sql).some(Boolean)
                ? "No assessment here yet. Make one with “Make an assessment” above."
                : show !== "all"
                  ? `No paper of ${g.name(grade) || "this grade"} is at ${SHOW[show]}. Pick another stage above.`
                  : "Nothing matches. Pick another stage or topic above."}
            </EmptyState>
          ) : (
            <DataTable
              label="Every assessment"
              columns={columns}
              rows={rows}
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
          {hidden ? <p className="mt-[var(--space-2)] text-[length:var(--text-secondary)] text-[var(--ink-muted)]" data-hidden-rows={hidden}>{rows.length} of {v.total} shown, what needs doing first. Pick a topic or a week, or <Link href={at({ rows: "all" })}>show all {v.total}</Link>.</p> : null}
          {late ? <p className="mt-[var(--space-2)] text-[length:var(--text-secondary)]" data-overdue={late}><Link href="/across">{late} {late === 1 ? "check is" : "checks are"} overdue (over {overdue?.hours ?? 0} hours), across every grade →</Link></p> : null}
          {more ? <p className="note mt-2">The newest 300 assessments are shown; narrow the filters to see the rest.</p> : null}
        </>
      )}
    </Screen>
  );
}
