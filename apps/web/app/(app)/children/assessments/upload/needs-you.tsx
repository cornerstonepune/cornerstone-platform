import Link from "@/components/link";
import { Card } from "@/components/cards";
import { DataTable } from "@/components/data-table";
import type { Column } from "@/lib/ux-rules";
import type { Offer, Waiting } from "@/lib/queries-upload";
import { placePage } from "./actions";

// Needs you (ADR 0184, SO-upload-papers): every page no code was read on, newest file first, one row each (P6: one table, not a card per
// page). A row's Place opens that one page above the table, with its picture and the three ways a person places it: the code printed on it,
// the child's copy (grouped by assessment, a copy short of a page named first), or "not a paper page". The page only sends what a person
// said; the engine places the page and says in words why it will not.
const keyOf = (w: Waiting) => `${w.run}:${w.page}`;
// a file's name on one line: a long one is cut in the middle, whole in its tip
const shortFile = (f: string) => (f.length > 36 ? `${f.slice(0, 22)}…${f.slice(-12)}` : f);

export function NeedsYou({ waiting, offers, from, place, page = 1, at }: { waiting: Waiting[]; offers: Offer[]; from: string; place?: string; page?: number; at: (place?: string, page?: number) => string }) {
  const short = offers.flatMap((o) => o.copies.filter((c) => c.short).map((c) => c.who));
  const w = waiting.find((x) => keyOf(x) === place);
  const columns: Column<Waiting>[] = [
    { key: "page", label: "Page", num: true, keep: true, width: "5rem", value: (x) => x.page },
    { key: "file", label: "File", value: (x) => x.file, cell: (x) => <span className="whitespace-nowrap" title={x.file}>{shortFile(x.file)}</span> },
    { key: "state", label: "Now", width: "9rem", value: (x) => (x.running ? "being read" : "no code read"), cell: (x) => <span className="whitespace-nowrap text-ink-soft">{x.running ? "being read" : "no code read"}</span> },
    {
      key: "go",
      label: "",
      keep: true,
      width: "9rem",
      value: (x) => keyOf(x),
      cell: (x) =>
        x.running ? null : (
          <div>
            <Link href={at(keyOf(x))} className="btn secondary whitespace-nowrap" aria-current={keyOf(x) === place ? "true" : undefined}>
              Place page
            </Link>
          </div>
        ),
    },
  ];
  return (
    <section aria-label="Needs you" className="grid min-w-0 gap-[var(--space-2)]">
      <h2>Needs you ({waiting.length})</h2>
      {waiting.length === 0 ? (
        <p className="text-ink-soft">Nothing needs you: every page found its child.</p>
      ) : (
        <>
          {w && !w.running ? (
            <Card compact className="flex flex-wrap items-start gap-[var(--space-3)]" data-placing={keyOf(w)}>
              <a href={`/api/scan-run/${w.run}/${w.page}`} target="_blank" rel="noreferrer" aria-label={`See page ${w.page}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- a scan the engine draws, never a static asset */}
                <img src={`/api/scan-run/${w.run}/${w.page}`} alt={`Page ${w.page} of ${w.file}`} width={120} className="border border-line" />
              </a>
              <div className="min-w-0 flex-1">
                <p>
                  <strong>Page {w.page}</strong> of <span className="break-all">{w.file}</span> · <Link href={at()}>Close</Link>
                </p>
                <form action={placePage} aria-label={`Place page ${w.page} of ${w.file}`} className="mt-[var(--space-1)] flex flex-wrap items-end gap-[var(--space-2)]">
                  <input type="hidden" name="run" value={w.run} />
                  <input type="hidden" name="page" value={w.page} />
                  <input type="hidden" name="from" value={from} />
                  <label className="grid gap-[var(--space-0)] text-[length:var(--text-label)]">
                    Code printed on page {w.page}
                    <input name="code" size={10} maxLength={20} placeholder="CS 3DB381" autoComplete="off" className="input" />
                  </label>
                  <button type="submit" name="how" value="code" className="btn secondary">
                    Use this code
                  </button>
                  <label className="grid gap-[var(--space-0)] text-[length:var(--text-label)]">
                    Assessment and child
                    <select name="copy" defaultValue="" className="select">
                      <option value="">Choose…</option>
                      {offers.map((o) => (
                        <optgroup key={o.assessment} label={o.assessment}>
                          {o.copies.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.who}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                  <button type="submit" name="how" value="copy" className="btn secondary">
                    Place it
                  </button>
                  <button type="submit" name="how" value="skip" className="btn secondary">
                    Not a paper page
                  </button>
                </form>
              </div>
            </Card>
          ) : null}
          <DataTable label="Pages that need you" columns={columns} rows={waiting} rowKey={keyOf} extras={{ attrs: (x) => ({ "data-waiting": keyOf(x) }) }} more={{ page, href: (p: number) => at(place, p) }} />
        </>
      )}
      {waiting.length && short.length ? <p className="text-[length:var(--text-label)] text-ink-soft">A page short, listed first: {short.join("; ")}.</p> : null}
    </section>
  );
}
