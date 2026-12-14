import type { ReactNode } from "react";
import { DataTable } from "@/components/data-table";
import { StatusChip, type State } from "@/components/status-chip";
import { ActionLink } from "@/components/ui/action";
import type { Scan } from "@/lib/queries-scans";
import type { Column } from "@/lib/ux-rules";
import { givePage, orderPages, readAgain } from "../upload/actions";

// what waits on a teacher: the waiting state's colour (work to do, not an alarm)
const NEEDS = "text-[color:var(--state-wait)]";

/** What a file's run came to: still being read, stopped, waiting on a person (a page with no code, a page or a copy it
 *  lacks, an answer to check) or read whole. */
const stateOf = (s: Scan): State =>
  s.status === "running" ? "waiting" : s.status === "error" ? "unreadable" : s.noCode.length || s.unplaced.length || s.lines.length || s.waiting ? "toCheck" : "done";

// The files read last (goals/n8-upload-on-marking.yaml, goals/uxn6-upload-papers.yaml): one table, a file a row, what it
// held and came to in columns, its state as a chip, "Read again" at the end; under a row, what a person must act on: the
// pages given to a child, the pages with no code (goals/ux9a-no-guessed-pages.yaml) and what the file lacks, by class and
// roll number, never a name (goals/l11-a-scan-is-read-whole.yaml).
export function ScansTable({ scans, from, belongs }: { scans: Scan[]; from: string; belongs?: (file: string) => ReactNode }) {
  const columns: Column<Scan>[] = [
    { key: "file", label: "File", value: (s) => s.file, cell: (s) => <strong className="break-all">{s.file}</strong> },
    ...(belongs ? [{ key: "belongs", label: "Belongs to", value: (s: Scan) => s.file, cell: (s: Scan) => belongs(s.file) }] : []),
    { key: "when", label: "Read on", width: "10rem", value: (s) => s.when },
    { key: "pages", label: "Pages", num: true, width: "5rem", value: (s) => s.pages, cell: (s) => (s.pages === null ? null : `${s.pages} ${s.pages === 1 ? "page" : "pages"}`) },
    { key: "copies", label: "Copies read", num: true, width: "6.5rem", value: (s) => s.read },
    { key: "answers", label: "Answers", num: true, width: "6rem", value: (s) => s.answers },
    { key: "engine", label: "Settled by the engine", num: true, width: "7rem", value: (s) => s.engine },
    { key: "person", label: "Checked by a person", num: true, width: "7rem", value: (s) => s.person },
    { key: "waiting", label: "Waiting", num: true, width: "5.5rem", value: (s) => s.waiting },
    { key: "state", label: "Status", status: true, width: "10rem", value: (s) => stateOf(s), cell: (s) => <StatusChip state={stateOf(s)} words={s.status === "running" ? "reading now" : s.status === "error" ? "reading stopped" : undefined} /> },
    {
      key: "again",
      label: "",
      width: "8rem",
      keep: true,
      value: (s) => s.id,
      cell: (s) =>
        s.status !== "running" ? (
          <form action={readAgain} aria-label={`Read ${s.file} again`}>
            <input type="hidden" name="run" value={s.id} />
            <input type="hidden" name="from" value={from} />
            <button type="submit" className="btn secondary">
              Read again
            </button>
          </form>
        ) : null,
    },
  ];
  return (
    <DataTable
      label="Scans read last"
      columns={columns}
      rows={scans}
      rowKey={(s) => s.id}
      more={{ page: 1, href: () => from }}
      extras={{ expand: (s) => <Detail s={s} from={from} /> }}
    />
  );
}

/** What waits on a person in one file, and its other readings, or nothing (the row under it is then not drawn). */
function Detail({ s, from }: { s: Scan; from: string }) {
  const attempts = s.attempts.length ? <Attempts scan={s} /> : null;
  if (s.status === "error")
    return (
      <div className="grid gap-1 text-[length:var(--text-label)]">
        <p className="text-terracotta">The reading stopped: {s.error ?? ""}</p>
        {/* a person's word on whose a page is stays on the file's run, whether or not its reading went through */}
        {s.given.length ? <p>{s.given.map((g) => `Page ${g.page} given to ${g.who}`).join("; ")}.</p> : null}
        {attempts}
      </div>
    );
  if (!s.given.length && !s.noCode.length && !s.unplaced.length && !s.lines.length) return attempts;
  return (
    <div className="grid gap-1 text-[length:var(--text-label)]">
      {attempts}
      {s.given.length ? (
        <p>
          {s.given.map((g) => `Page ${g.page} given to ${g.who}`).join("; ")}
          {s.status === "running" ? ": reading it now." : "."}
        </p>
      ) : null}
      {s.noCode.length ? <WaitingPages scan={s} from={from} /> : null}
      {s.unplaced.length ? <PageOrder scan={s} from={from} /> : null}
      {s.lines.length ? (
        <ul aria-label={`What ${s.file} lacks`} className="grid gap-1">
          {s.lines.map((l, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2">
              <span className={l.fix ? NEEDS : "text-ink-soft"}>
                <strong>{l.who}</strong>: {l.said}.
              </span>
              {l.fix === "upload" ? (
                <ActionLink kind="upload" small href="/children/assessments/upload">
                  Upload the missing {/\bpages\b/.test(l.said) ? "pages" : "page"}
                </ActionLink>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** A file read more than once is one line (Nimish, 2026-10-26: five "reading stopped" lines for one file): its other
 *  readings, newest first, folded under it, each when and how it ended. */
function Attempts({ scan: s }: { scan: Scan }) {
  const said = (a: Scan["attempts"][number]) => (a.status === "running" ? "reading now" : a.status === "ok" ? "read" : `stopped: ${a.error ?? ""}`);
  return (
    <details>
      <summary className="cursor-pointer">
        Read {s.attempts.length + 1} times; the {s.attempts.length === 1 ? "other reading" : `other ${s.attempts.length} readings`}
      </summary>
      <ul aria-label={`Other readings of ${s.file}`} className="ml-5 list-disc">
        {s.attempts.map((a, i) => (
          <li key={i}>
            {a.when}: {said(a)}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** The pages of a file on which no code could be read (goals/ux9a-no-guessed-pages.yaml). Nimish, 2026-10-22: "yes, stop
 *  guessing." Such a page is read as no child's until a person says whose it is: each is shown small, with a button for
 *  each child whose own paper is in the file, a copy short of a page first, the rest folded. One tap, and the file is
 *  read again with the page as that child's. */
function WaitingPages({ scan: s, from }: { scan: Scan; from: string }) {
  const short = s.owners.filter((o) => o.short);
  const rest = s.owners.filter((o) => !o.short);
  return (
    <ul aria-label={`Pages of ${s.file} waiting for their child`} className="mt-1 grid gap-2">
      {s.noCode.map((n) => (
        <li key={n} className="flex flex-wrap items-start gap-3">
          <a href={`/api/scan-run/${s.id}/${n}`} target="_blank" rel="noreferrer" aria-label={`See page ${n}`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a scan the engine draws, never a static asset */}
            <img src={`/api/scan-run/${s.id}/${n}`} alt={`Page ${n} of ${s.file}`} width={96} className="border border-line" />
          </a>
          <div className="min-w-0 flex-1">
            <p className={NEEDS}>
              <strong>Page {n}</strong>: the printed code on this page could not be read, so it is not marked yet.
              {s.owners.length
                ? s.status === "running"
                  ? " The file is being read now."
                  : " Whose page is it? Tap the child."
                : " No child\u2019s paper was found in this file: photograph the page again with the code in view."}
            </p>
            {s.owners.length && s.status !== "running" ? (
              <form action={givePage} aria-label={`Whose is page ${n}?`} className="mt-1 flex flex-wrap items-center gap-2">
                <input type="hidden" name="run" value={s.id} />
                <input type="hidden" name="page" value={n} />
                <input type="hidden" name="from" value={from} />
                {(short.length ? short : rest).map((o) => (
                  <button key={o.id} type="submit" name="child" value={o.id} className="btn secondary">
                    {o.who}
                    {o.short ? " (a page short)" : ""}
                  </button>
                ))}
                {short.length && rest.length ? (
                  <details>
                    <summary className="cursor-pointer text-[length:var(--text-label)]">Another child in this file</summary>
                    <div className="mt-1 flex flex-wrap gap-2">
                      {rest.map((o) => (
                        <button key={o.id} type="submit" name="child" value={o.id} className="btn secondary">
                          {o.who}
                        </button>
                      ))}
                    </div>
                  </details>
                ) : null}
              </form>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** A child's paper found by its code whose photos the engine could not put in page order (ADR 0226): each photo is shown
 *  small with a page number to pick, the order they were scanned in already chosen, and one button reads the paper with the
 *  pages as said. A photo that is no page of the paper is said so, and read by nobody. */
function PageOrder({ scan: s, from }: { scan: Scan; from: string }) {
  return (
    <ul aria-label={`Papers of ${s.file} waiting for their page order`} className="mt-1 grid gap-3">
      {s.unplaced.map((u) => (
        <li key={u.code}>
          <p className={NEEDS}>
            <strong>{u.who}</strong>: this child&rsquo;s paper is here, but we could not tell which page is which, so it is not marked yet.
            {s.status === "running" ? " The file is being read now." : ` Pick the page number for each photo (the paper has ${u.of} ${u.of === 1 ? "page" : "pages"}).`}
          </p>
          {s.status !== "running" ? (
            <form action={orderPages} aria-label={`Page order for ${u.who}`} className="mt-1 flex flex-wrap items-end gap-3">
              <input type="hidden" name="run" value={s.id} />
              <input type="hidden" name="code" value={u.code} />
              <input type="hidden" name="from" value={from} />
              {u.pages.map((n, i) => (
                <label key={n} className="grid gap-1 text-[length:var(--text-label)]">
                  <a href={`/api/scan-run/${s.id}/${n}`} target="_blank" rel="noreferrer" aria-label={`See photo ${n}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- a scan the engine draws, never a static asset */}
                    <img src={`/api/scan-run/${s.id}/${n}`} alt={`Photo ${n} of ${s.file}`} width={96} className="border border-line" />
                  </a>
                  <select name={`p${n}`} defaultValue={i < u.of ? i + 1 : 0} aria-label={`Photo ${n} is`} className="select">
                    {Array.from({ length: u.of }, (_, k) => (
                      <option key={k + 1} value={k + 1}>
                        Page {k + 1}
                      </option>
                    ))}
                    <option value={0}>Not this paper</option>
                  </select>
                </label>
              ))}
              <button type="submit" className="btn secondary">
                Save and mark this paper
              </button>
            </form>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
